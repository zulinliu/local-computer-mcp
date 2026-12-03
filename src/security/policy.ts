import path from "node:path";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { AppError } from "../utils/errors.js";
import { containsPath, expandHome, pathKey, splitRootReference } from "../utils/fsPaths.js";
import { assertSafeShellEnv } from "../shell/envGuard.js";
import type { AppConfig } from "../config/loader.js";
import type { ResolvedRoot, Subject, ToolScope } from "../types.js";

const toolScopes: Record<string, ToolScope> = {
  fs_list: "fs:read",
  fs_tree: "fs:read",
  fs_stat: "fs:read",
  fs_read_text: "fs:read",
  fs_read_media: "fs:read",
  fs_write_file: "fs:write",
  fs_create_directory: "fs:write",
  fs_delete: "fs:write",
  fs_edit_blocks: "fs:write",
  fs_copy: "fs:write",
  fs_move: "fs:write",
  search_start: "search:run",
  search_more: "search:run",
  search_stop: "search:run",
  shell_start: "shell:run",
  shell_read: "shell:run",
  shell_write: "shell:run",
  shell_kill: "shell:run",
  shell_list: "shell:run",
  system_info: "diagnostics:read",
  process_list: "process:list",
  process_kill: "process:kill"
};

interface RateState {
  windowStart: number;
  count: number;
}

export class SecurityPolicy {
  private readonly rateState = new Map<string, RateState>();

  constructor(private readonly config: AppConfig) {}

  assertToolAllowed(subject: Subject, tool: string, args: unknown): void {
    const requiredScope = toolScopes[tool];
    if (!requiredScope) throw new AppError("TOOL_NOT_ALLOWED", `Unknown protected tool: ${tool}`);
    if (!subject.scopes.includes(requiredScope)) {
      throw new AppError("TOOL_SCOPE_DENIED", `Subject lacks required scope ${requiredScope}`);
    }
    this.assertRateLimit(subject, tool);
    if (tool.startsWith("fs_")) this.assertSubjectRoots(subject, args);
    if (tool === "search_start") this.assertSubjectPath(subject, (args as { path?: string }).path);
    if (tool === "shell_start") this.assertShellStart(subject, args);
    if (tool === "shell_start") this.assertCommandPolicy(args);
    if (tool === "shell_start") this.assertCommandApproval(subject, args);
  }

  private assertRateLimit(subject: Subject, tool: string): void {
    const settings = this.config.security.rateLimit;
    const maxRequests = settings.toolOverrides[tool] ?? settings.maxRequests;
    const window = Math.floor(Date.now() / settings.windowMs) * settings.windowMs;
    const key = `${subject.id}\0${tool}`;
    const current = this.rateState.get(key);
    if (!current || current.windowStart !== window) {
      this.rateState.set(key, { windowStart: window, count: 1 });
      return;
    }
    if (current.count >= maxRequests) {
      throw new AppError("RATE_LIMIT_EXCEEDED", `Rate limit exceeded for ${tool}`);
    }
    current.count += 1;
  }

  private assertShellStart(subject: Subject, args: unknown): void {
    const input = args as { cwd?: string; env?: Record<string, string> };
    if (typeof input.cwd !== "string") throw new AppError("PATH_INVALID", "shell cwd is required");
    this.assertSubjectPath(subject, input.cwd);
    assertSafeShellEnv(input.env, { rejectNewlines: this.config.sandbox.enabled });
  }

  private assertCommandPolicy(args: unknown): void {
    const input = args as { command?: string; argv?: string[]; cwd?: string; env?: Record<string, string> };
    if (input.argv) {
      if (input.command !== undefined) throw new AppError("PATH_INVALID", "Use either argv or command, not both");
      this.assertPolicyText(input.argv.join(" "));
      return;
    }
    if (typeof input.command === "string") this.assertPolicyText(input.command);
  }

  private assertPolicyText(command: string): void {
    const settings = this.config.security.commandPolicy;
    if (command.length > settings.maxPatternLength) {
      throw new AppError("COMMAND_POLICY_DENIED", "Command exceeds commandPolicy.maxPatternLength");
    }
    for (const pattern of settings.denyPatterns) {
      if (new RegExp(pattern).test(command)) {
        throw new AppError("COMMAND_POLICY_DENIED", "Command is denied by commandPolicy");
      }
    }
    if (settings.allowPatterns.length > 0 && !settings.allowPatterns.some((pattern) => new RegExp(pattern).test(command))) {
      throw new AppError("COMMAND_POLICY_DENIED", "Command is not allowed by commandPolicy");
    }
  }

  private assertCommandApproval(subject: Subject, args: unknown): void {
    const settings = this.config.security.commandApproval;
    if (!settings.enabled) return;
    const input = args as {
      command?: string;
      argv?: string[];
      cwd?: string;
      env?: Record<string, string>;
    };
    if (input.argv) {
      if (input.command !== undefined) return;
      this.requireApproval(subject, { argv: input.argv, cwd: input.cwd, env: input.env });
      return;
    }
    if (typeof input.command === "string") {
      this.requireApproval(subject, { command: input.command, cwd: input.cwd, env: input.env });
    }
  }

  private requireApproval(
    subject: Subject,
    invocation: { command?: string; argv?: string[]; cwd?: string; env?: Record<string, string> }
  ): void {
    const settings = this.config.security.commandApproval;
    const normalizedEnv = Object.entries(invocation.env ?? {}).sort(([left], [right]) => left.localeCompare(right));
    const digest = createHash("sha256")
      .update(JSON.stringify({ ...invocation, env: Object.fromEntries(normalizedEnv) }), "utf8")
      .digest("hex");
    const approvalPath = path.isAbsolute(settings.approvalFile)
      ? settings.approvalFile
      : path.resolve(this.config.configDir, settings.approvalFile);
    if (!existsSync(approvalPath)) {
      throw new AppError("APPROVAL_REQUIRED", "Shell command approval is required", { commandDigest: digest });
    }
    let entries: unknown;
    try {
      entries = JSON.parse(readFileSync(approvalPath, "utf8"));
    } catch (error) {
      throw new AppError("CONFIG_INVALID", "commandApproval approvalFile is not valid JSON", error);
    }
    if (!Array.isArray(entries)) {
      throw new AppError("CONFIG_INVALID", "commandApproval approvalFile must contain an array");
    }
    const now = Date.now();
    const approved = entries.some((entry) => {
      const record = entry as { subjectId?: unknown; commandDigest?: unknown; approvedAt?: unknown };
      if (record.subjectId !== subject.id || record.commandDigest !== digest) return false;
      const approvedAt = typeof record.approvedAt === "string" ? Date.parse(record.approvedAt) : NaN;
      if (!Number.isFinite(approvedAt) || approvedAt > now || now - approvedAt > settings.maxAgeMs) return false;
      return true;
    });
    if (!approved) {
      throw new AppError("APPROVAL_REQUIRED", "Shell command approval is required", { commandDigest: digest });
    }
  }

  private assertSubjectRoots(subject: Subject, args: unknown): void {
    const input = args as Record<string, unknown>;
    const names = ["path", "source", "target"];
    for (const name of names) {
      const value = input[name];
      if (typeof value === "string") this.assertSubjectPath(subject, value);
    }
  }

  private assertSubjectPath(subject: Subject, input: string | undefined): void {
    if (input === undefined) return;
    const reference = splitRootReference(expandHome(input));
    const allowedRoots = this.selectAllowedRoots(subject);
    if (reference.rootName) {
      const root = allowedRoots.find((item) => item.name === reference.rootName);
      if (!root) throw new AppError("PATH_OUTSIDE_ROOT", `Subject cannot access root ${reference.rootName}`);
      return;
    }
    if (!path.isAbsolute(reference.rest)) {
      throw new AppError("PATH_INVALID", "Relative paths are not allowed; use an absolute path or root://name/path");
    }
    const candidate = pathKey(path.resolve(reference.rest));
    const root = allowedRoots.find((item) =>
      containsPath(pathKey(item.realPath), candidate) || containsPath(pathKey(item.requestedPath), candidate)
    );
    if (!root) throw new AppError("PATH_OUTSIDE_ROOT", "Subject path is outside allowed roots");
  }

  private selectAllowedRoots(subject: Subject): ResolvedRoot[] {
    if (!subject.roots) return this.config.roots;
    const names = new Set(subject.roots);
    return this.config.roots.filter((root) => names.has(root.name));
  }
}

export function validateSecurityConfig(config: AppConfig): void {
  const ids = new Set<string>();
  const tokens = new Set<string>();
  const rootNames = new Set(config.roots.map((root) => root.name));
  for (const subject of config.auth.subjects) {
    if (ids.has(subject.id)) throw new AppError("CONFIG_INVALID", `Duplicate auth subject id: ${subject.id}`);
    ids.add(subject.id);
    if (subject.token) {
      if (tokens.has(subject.token)) throw new AppError("CONFIG_INVALID", "Duplicate auth subject token");
      tokens.add(subject.token);
    }
    for (const rootName of subject.roots ?? []) {
      if (!rootNames.has(rootName)) {
        throw new AppError("CONFIG_INVALID", `Subject ${subject.id} references unknown root: ${rootName}`);
      }
    }
  }
  if (config.auth.mode === "bearer" && config.auth.subjects.every((subject) => !subject.token)) {
    throw new AppError("CONFIG_INVALID", "bearer auth requires at least one subject token");
  }
  if (config.auth.mode === "cloudflare-access" && config.auth.subjects.length === 0) {
    throw new AppError("CONFIG_INVALID", "cloudflare-access auth requires configured subjects");
  }
  if (config.auth.mode === "cloudflare-access") {
    const access = config.auth.cloudflareAccess;
    const issuerValue = access.issuer || (access.teamDomain
      ? `https://${access.teamDomain.replace(/^https?:\/\//, "").replace(/\/$/, "")}`
      : "");
    try {
      const issuerUrl = new URL(issuerValue.endsWith("/") ? issuerValue : `${issuerValue}/`);
      if (!["https:", "http:"].includes(issuerUrl.protocol)) throw new Error("issuer protocol must be http or https");
    } catch (error) {
      throw new AppError("CONFIG_INVALID", "Cloudflare Access requires a valid issuer or teamDomain", error);
    }
    if (!access.audience) {
      throw new AppError("CONFIG_INVALID", "cloudflare-access auth requires audience");
    }
    try {
      const jwksUrl = new URL(access.jwksUri || `${issuerValue.endsWith("/") ? issuerValue : `${issuerValue}/`}cdn-cgi/access/certs`);
      if (!["https:", "http:"].includes(jwksUrl.protocol)) throw new Error("jwks protocol must be http or https");
    } catch (error) {
      throw new AppError("CONFIG_INVALID", "Cloudflare Access jwksUri is invalid", error);
    }
  }
  for (const pattern of [...config.security.commandPolicy.allowPatterns, ...config.security.commandPolicy.denyPatterns]) {
    try {
      new RegExp(pattern);
    } catch (error) {
      throw new AppError("CONFIG_INVALID", "Invalid commandPolicy regular expression", error);
    }
  }
  if (config.security.commandApproval.enabled) {
    const approvalPath = path.isAbsolute(config.security.commandApproval.approvalFile)
      ? config.security.commandApproval.approvalFile
      : path.resolve(config.configDir, config.security.commandApproval.approvalFile);
    if (existsSync(approvalPath)) {
      let entries: unknown;
      try {
        entries = JSON.parse(readFileSync(approvalPath, "utf8"));
      } catch (error) {
        throw new AppError("CONFIG_INVALID", "commandApproval approvalFile is not valid JSON", error);
      }
      if (!Array.isArray(entries)) {
        throw new AppError("CONFIG_INVALID", "commandApproval approvalFile must contain an array");
      }
    }
  }
  if (config.sandbox.enabled) {
    if (config.sandbox.provider === "none") throw new AppError("CONFIG_INVALID", "sandbox.provider is required when enabled");
    if (!config.sandbox.image) throw new AppError("CONFIG_INVALID", "sandbox.image is required when enabled");
  }
}

export function visibleRoots(config: AppConfig, subject: Subject): ResolvedRoot[] {
  if (!subject.roots) return config.roots;
  const names = new Set(subject.roots);
  return config.roots.filter((root) => names.has(root.name));
}
