import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { AppError } from "../utils/errors.js";
import { isWindows, resolveExecutable } from "../utils/fsPaths.js";
import { resolveAccessPath } from "../fs/pathGuard.js";
import type { AppConfig } from "../config/loader.js";

export type SearchStatus = "running" | "completed" | "timeout" | "error" | "stopped";

export interface SearchSession {
  id: string;
  ownerId: string;
  status: SearchStatus;
  resultPath: string;
  resultBytes: number;
  totalResults: number;
  exitCode: number | null;
  startedAt: number;
  endedAt?: number;
  warnings: string[];
}

export interface SearchInput {
  ownerId: string;
  path: string;
  type: "files" | "content";
  pattern: string;
  isRegex?: boolean;
  ignoreCase?: boolean;
  includeGlobs?: string[];
  excludeGlobs?: string[];
  respectGitignore?: boolean;
  includeHidden?: boolean;
  maxResults?: number;
  timeoutMs?: number;
}

interface InternalSearchSession extends SearchSession {
  child?: ReturnType<typeof spawn>;
  timer?: NodeJS.Timeout;
}

export interface ResolvedRipgrep {
  path: string;
  source: string;
}

export async function resolveRipgrep(config: AppConfig): Promise<ResolvedRipgrep> {
  if (config.search.ripgrepPath) {
    const candidate = path.resolve(config.search.ripgrepPath);
    if (!existsSync(candidate)) {
      throw new AppError("RIPGREP_NOT_FOUND", `Configured ripgrep does not exist: ${candidate}`);
    }
    return { path: candidate, source: "config" };
  }
  const fromPath = resolveExecutable(isWindows() ? "rg.exe" : "rg");
  if (fromPath) return { path: fromPath, source: "PATH" };
  try {
    const vscodeRipgrep = await import("@vscode/ripgrep");
    if (vscodeRipgrep.rgPath && existsSync(vscodeRipgrep.rgPath)) {
      return { path: vscodeRipgrep.rgPath, source: "@vscode/ripgrep" };
    }
  } catch {
    // Optional package is not installed or its binary is unavailable.
  }
  throw new AppError("RIPGREP_NOT_FOUND", "ripgrep was not found; install rg or set search.ripgrepPath");
}

export class SearchManager {
  private readonly sessions = new Map<string, InternalSearchSession>();
  private readonly activeByOwner = new Map<string, number>();
  private activeTotal = 0;

  constructor(private readonly config: AppConfig) {}

  async start(input: SearchInput): Promise<SearchSession> {
    const ownedActive = this.activeByOwner.get(input.ownerId) ?? 0;
    if (ownedActive >= this.config.security.maxActiveSearchSessionsPerSubject) {
      throw new AppError(
        "SEARCH_SESSION_LIMIT",
        `Active search session limit reached for subject: ${this.config.security.maxActiveSearchSessionsPerSubject}`
      );
    }
    if (this.activeTotal >= this.config.search.maxActiveSessions) {
      throw new AppError("SEARCH_SESSION_LIMIT", `Active search session limit reached: ${this.config.search.maxActiveSessions}`);
    }
    this.activeByOwner.set(input.ownerId, ownedActive + 1);
    this.activeTotal += 1;
    try {
      return await this.startSession(input);
    } catch (error) {
      const owned = this.activeByOwner.get(input.ownerId) ?? 0;
      if (owned <= 1) this.activeByOwner.delete(input.ownerId);
      else this.activeByOwner.set(input.ownerId, owned - 1);
      this.activeTotal -= 1;
      throw error;
    }
  }

  private async startSession(input: SearchInput): Promise<SearchSession> {
    const ripgrep = await resolveRipgrep(this.config);
    const access = await resolveAccessPath(this.config, input.path, { mustExist: true });
    const info = await fs.stat(access.realPath);
    if (!info.isDirectory() && !info.isFile()) {
      throw new AppError("PATH_INVALID", `Search path must be a file or directory: ${access.realPath}`);
    }

    const id = randomUUID();
    const resultPath = path.join(this.config.stateDir, "search", `${id}.jsonl`);
    await fs.writeFile(resultPath, "", { mode: 0o600 });
    const args = ["--json", "--no-messages"];
    if (input.type === "files") args.push("--files");
    if (input.type === "content") {
      if (!input.isRegex) args.push("--fixed-strings");
      if (input.ignoreCase) args.push("--ignore-case");
      args.push(input.pattern);
    }
    if (!input.respectGitignore) args.push("--no-ignore");
    if (input.includeHidden) args.push("--hidden");
    for (const glob of input.includeGlobs ?? []) args.push("--glob", glob);
    for (const glob of input.excludeGlobs ?? []) args.push("--glob", `!${glob}`);
    args.push("--max-count", "1000");
    args.push(access.realPath);

    const session: InternalSearchSession = {
      id,
      ownerId: input.ownerId,
      status: "running",
      resultPath,
      resultBytes: 0,
      totalResults: 0,
      exitCode: null,
      startedAt: Date.now(),
      warnings: []
    };
    this.sessions.set(id, session);

    const timeoutMs = Math.min(input.timeoutMs ?? this.config.search.timeoutMs, this.config.search.maxTimeoutMs);
    session.timer = setTimeout(() => {
      session.status = "timeout";
      session.warnings.push("Search stopped at timeout");
      session.child?.kill("SIGTERM");
    }, timeoutMs);

    const child = spawn(ripgrep.path, args, {
      cwd: access.root.realPath,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    });
    session.child = child;
    let remainder = "";
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      remainder += chunk;
      const lines = remainder.split(/\r?\n/);
      remainder = lines.pop() ?? "";
      void this.consumeLines(session, lines).catch(() => {
        session.warnings.push("Some ripgrep output could not be parsed");
      });
    });
    child.stderr?.on("data", (chunk: Buffer | string) => {
      const text = chunk.toString("utf8").trim();
      if (text) session.warnings.push(text.slice(0, 1000));
    });
    child.on("error", (error) => {
      session.status = "error";
      session.warnings.push(error.message);
    });
    child.on("close", (code) => {
      if (session.timer) clearTimeout(session.timer);
      if (session.status === "running") session.status = "completed";
      session.exitCode = code;
      session.endedAt = Date.now();
      const owned = this.activeByOwner.get(session.ownerId) ?? 0;
      if (owned <= 1) this.activeByOwner.delete(session.ownerId);
      else this.activeByOwner.set(session.ownerId, owned - 1);
      this.activeTotal -= 1;
      void this.consumeLines(session, remainder ? [remainder] : []).catch(() => {});
    });

    return this.publicSession(session);
  }

  private async consumeLines(session: InternalSearchSession, lines: string[]): Promise<void> {
    const output: string[] = [];
    for (const line of lines) {
      if (!line.trim()) continue;
      let event: unknown;
      try {
        event = JSON.parse(line);
      } catch {
        continue;
      }
      const record = event as { type?: string; data?: unknown };
      if (record.type !== "match") continue;
      if (session.totalResults >= this.config.search.maxResultsPerPage * 10) {
        session.warnings.push("Stopped recording results at internal result cap");
        session.child?.kill("SIGTERM");
        break;
      }
      output.push(JSON.stringify(record));
      session.totalResults += 1;
    }
    if (output.length === 0) return;
    const text = `${output.join("\n")}\n`;
    const bytes = Buffer.byteLength(text);
    if (session.resultBytes + bytes > this.config.search.resultRetentionBytes) {
      session.status = "error";
      session.warnings.push("Search result retention cap reached");
      session.child?.kill("SIGTERM");
      return;
    }
    await fs.appendFile(session.resultPath, text, { mode: 0o600 });
    session.resultBytes += bytes;
  }

  get(sessionId: string, ownerId: string): SearchSession {
    const session = this.sessions.get(sessionId);
    if (!session) throw new AppError("SEARCH_SESSION_NOT_FOUND", `Search session not found: ${sessionId}`);
    if (session.ownerId !== ownerId) throw new AppError("SEARCH_SESSION_NOT_FOUND", `Search session not found: ${sessionId}`);
    return this.publicSession(session);
  }

  async read(sessionId: string, ownerId: string, cursor = 0, maxResults = 500): Promise<{ session: SearchSession; results: unknown[]; nextCursor: string | null }> {
    const session = this.get(sessionId, ownerId);
    const offset = Math.max(0, cursor);
    const limit = Math.min(maxResults, this.config.search.maxResultsPerPage);
    const handle = await fs.open(session.resultPath, "r");
    try {
      const buffer = Buffer.alloc(Math.min(session.resultBytes - offset, 5 * 1024 * 1024));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset);
      const text = buffer.subarray(0, bytesRead).toString("utf8");
      const lines = text.split(/\r?\n/).filter(Boolean);
      const results = lines.slice(0, limit).map((line) => JSON.parse(line) as unknown);
      const consumed = lines.slice(0, limit).reduce((sum, line) => sum + Buffer.byteLength(line + "\n"), 0);
      const nextOffset = offset + consumed;
      return {
        session,
        results,
        nextCursor: nextOffset < session.resultBytes ? String(nextOffset) : null
      };
    } finally {
      await handle.close();
    }
  }

  stop(sessionId: string, ownerId: string): SearchSession {
    const session = this.sessions.get(sessionId);
    if (!session || session.ownerId !== ownerId) throw new AppError("SEARCH_SESSION_NOT_FOUND", `Search session not found: ${sessionId}`);
    if (session.status === "running") {
      session.status = "stopped";
      session.child?.kill("SIGTERM");
    }
    return this.publicSession(session);
  }

  private publicSession(session: InternalSearchSession): SearchSession {
    const { child: _child, timer: _timer, ...rest } = session;
    void _child;
    void _timer;
    return { ...rest, warnings: [...rest.warnings].slice(-50) };
  }
}
