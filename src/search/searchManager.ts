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
  type: "files" | "content";
  maxResults: number;
  child?: ReturnType<typeof spawn>;
  timer?: NodeJS.Timeout;
  writeChain: Promise<void>;
  finalized?: boolean;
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

function validateGlob(glob: string): string {
  if (!glob || /[\0\r\n]/.test(glob)) {
    throw new AppError("PATH_INVALID", "Search glob must be a non-empty single-line string without NUL bytes");
  }
  return glob;
}

export function buildRipgrepArgs(
  input: Pick<
    SearchInput,
    "type" | "pattern" | "isRegex" | "ignoreCase" | "includeGlobs" | "excludeGlobs" | "respectGitignore" | "includeHidden"
  >,
  targetPath: string
): string[] {
  const args = input.type === "files" ? ["--no-messages", "--files"] : ["--json", "--no-messages"];
  if (input.type === "content") {
    if (!input.isRegex) args.push("--fixed-strings");
    if (input.ignoreCase) args.push("--ignore-case");
  }
  if (!input.respectGitignore) args.push("--no-ignore");
  if (input.includeHidden) args.push("--hidden");
  for (const glob of input.includeGlobs ?? []) {
    args.push(`--glob=${validateGlob(glob)}`);
  }
  for (const glob of input.excludeGlobs ?? []) {
    args.push(`--glob=!${validateGlob(glob)}`);
  }
  if (input.type === "content") {
    args.push("--max-count", "1000", "--", input.pattern, targetPath);
  } else {
    args.push("--", targetPath);
  }
  return args;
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
    const args = buildRipgrepArgs(input, access.realPath);

    const hardResultCap = this.config.search.maxResultsPerPage * 10;
    const maxResults = Math.min(input.maxResults ?? hardResultCap, hardResultCap);
    const session: InternalSearchSession = {
      id,
      ownerId: input.ownerId,
      type: input.type,
      maxResults,
      status: "running",
      resultPath,
      resultBytes: 0,
      totalResults: 0,
      exitCode: null,
      startedAt: Date.now(),
      warnings: [],
      writeChain: Promise.resolve()
    };
    this.sessions.set(id, session);

    const finalizeSession = (code: number | null, fallbackStatus: SearchStatus): void => {
      if (session.finalized) return;
      session.finalized = true;
      if (session.timer) clearTimeout(session.timer);
      if (session.status === "running") session.status = fallbackStatus;
      session.exitCode = code;
      session.endedAt = Date.now();
      const owned = this.activeByOwner.get(session.ownerId) ?? 0;
      if (owned <= 1) this.activeByOwner.delete(session.ownerId);
      else this.activeByOwner.set(session.ownerId, owned - 1);
      this.activeTotal -= 1;
    };

    const timeoutMs = Math.min(input.timeoutMs ?? this.config.search.timeoutMs, this.config.search.maxTimeoutMs);
    session.timer = setTimeout(() => {
      session.status = "timeout";
      session.warnings.push("Search stopped at timeout");
      session.child?.kill("SIGTERM");
    }, timeoutMs);
    session.timer.unref?.();

    const child = spawn(ripgrep.path, args, {
      cwd: access.root.realPath,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    });
    session.child = child;
    let remainder = "";
    const enqueueLines = (lines: string[]): void => {
      if (lines.length === 0) return;
      session.writeChain = session.writeChain
        .then(() => this.consumeLines(session, lines))
        .catch(() => {
          session.warnings.push("Some ripgrep output could not be parsed");
        });
    };
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      remainder += chunk;
      const lines = remainder.split(/\r?\n/);
      remainder = lines.pop() ?? "";
      enqueueLines(lines);
    });
    child.stderr?.on("data", (chunk: Buffer | string) => {
      const text = chunk.toString("utf8").trim();
      if (text) session.warnings.push(text.slice(0, 1000));
    });
    child.on("error", (error) => {
      session.status = "error";
      session.warnings.push(error.message);
      finalizeSession(null, "error");
    });
    child.on("close", (code) => {
      if (remainder) {
        enqueueLines([remainder]);
        remainder = "";
      }
      void session.writeChain.finally(() => {
        finalizeSession(code, "completed");
      });
    });

    return this.publicSession(session);
  }

  private async consumeLines(session: InternalSearchSession, lines: string[]): Promise<void> {
    const output: string[] = [];
    for (const line of lines) {
      if (!line.trim()) continue;
      let serialized: string;
      if (session.type === "files") {
        serialized = JSON.stringify({ type: "file", data: { path: { text: line } } });
      } else {
        let event: unknown;
        try {
          event = JSON.parse(line);
        } catch {
          continue;
        }
        const record = event as { type?: string; data?: unknown };
        if (record.type !== "match") continue;
        serialized = JSON.stringify(record);
      }
      if (session.totalResults >= session.maxResults) {
        session.warnings.push("Stopped recording results at maxResults cap");
        session.child?.kill("SIGTERM");
        break;
      }
      output.push(serialized);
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
    if (!Number.isSafeInteger(cursor) || cursor < 0) {
      throw new AppError("PATH_INVALID", "cursor must be a non-negative integer byte offset");
    }
    const offset = cursor;
    const remaining = session.resultBytes - offset;
    if (remaining <= 0) {
      return { session, results: [], nextCursor: null };
    }
    const limit = Math.min(maxResults, this.config.search.maxResultsPerPage);
    const handle = await fs.open(session.resultPath, "r");
    try {
      if (offset > 0) {
        const prev = Buffer.alloc(1);
        const { bytesRead: prevRead } = await handle.read(prev, 0, 1, offset - 1);
        if (prevRead !== 1 || prev[0] !== 0x0a) {
          throw new AppError("PATH_INVALID", "cursor must align with a record boundary returned by nextCursor");
        }
      }
      const maxChunkCap = Math.min(remaining, 8 * 1024 * 1024);
      let chunkSize = Math.min(remaining, 1024 * 1024);
      let slice = Buffer.alloc(0);
      let lastNewline = -1;
      while (true) {
        const buffer = Buffer.alloc(chunkSize);
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset);
        slice = buffer.subarray(0, bytesRead);
        lastNewline = slice.lastIndexOf(0x0a);
        if (lastNewline >= 0 || chunkSize >= maxChunkCap || bytesRead < chunkSize) break;
        chunkSize = Math.min(maxChunkCap, chunkSize * 2);
      }
      const completeBytes = lastNewline >= 0 ? slice.subarray(0, lastNewline + 1) : slice;
      const rawLines = completeBytes.toString("utf8").split("\n");
      if (rawLines.at(-1) === "") rawLines.pop();
      const selected = rawLines.filter(Boolean).slice(0, limit);
      const results = selected.map((line) => {
        try {
          return JSON.parse(line) as unknown;
        } catch {
          throw new AppError("PATH_INVALID", "cursor does not align with a valid record boundary; use nextCursor from the previous response");
        }
      });
      const consumed = selected.reduce((sum, line) => sum + Buffer.byteLength(`${line}\n`, "utf8"), 0);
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
    const { child: _child, timer: _timer, writeChain: _writeChain, finalized: _finalized, type: _type, maxResults: _maxResults, ...rest } = session;
    void _child;
    void _timer;
    void _writeChain;
    void _finalized;
    void _type;
    void _maxResults;
    return { ...rest, warnings: [...rest.warnings].slice(-50) };
  }
}
