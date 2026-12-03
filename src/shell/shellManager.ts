import { spawn, type ChildProcess } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { AppError, errorMessage } from "../utils/errors.js";
import { resolveAccessPath } from "../fs/pathGuard.js";
import { resolveShell } from "./shellResolver.js";
import { buildArgvSpawnSpec, buildShellSpawnSpec } from "./shellSpawn.js";
import type { AppConfig } from "../config/loader.js";
import { buildSandboxSpec, formatSandboxEnvFile } from "./sandbox.js";
import { assertSafeShellEnv } from "./envGuard.js";
import type { SandboxMount, SandboxSpec, ShellSelection, ShellSpawnSpec } from "../types.js";

export interface ShellSession {
  id: string;
  ownerId: string;
  status: "running" | "completed" | "timeout" | "killed" | "error";
  command: string;
  argv?: string[];
  cwd: string;
  rootName: string;
  shell: ShellSelection;
  pid: number | null;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  startedAt: number;
  endedAt?: number;
  spoolPath: string;
  spoolBytes: number;
  warnings: string[];
}

interface InternalShellSession extends ShellSession {
  child?: ChildProcess;
  hardTimer?: NodeJS.Timeout;
  writeChain: Promise<void>;
  sandbox?: SandboxSpec;
  finalized?: boolean;
}

export interface ShellStartInput {
  ownerId: string;
  cwd: string;
  command?: string;
  argv?: string[];
  shell?: {
    family?: ShellSelection["family"];
    executable?: string;
    login?: boolean;
    profile?: boolean;
  };
  background?: boolean;
  callWaitTimeoutMs?: number;
  hardTimeoutMs?: number;
  env?: Record<string, string>;
  sandboxMounts?: SandboxMount[];
}

interface SpawnEvent {
  seq: number;
  stream: "stdout" | "stderr" | "system";
  text: string;
  bytes: number;
}

function whitelistEnvironment(config: AppConfig, additions: Record<string, string> = {}): NodeJS.ProcessEnv {
  if (process.platform === "win32") {
    const keys = [
      "SystemRoot", "SystemDrive", "ComSpec", "PATHEXT", "PATH", "TEMP", "TMP", "USERPROFILE",
      "APPDATA", "LOCALAPPDATA", "ProgramData", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432",
      "ALLUSERSPROFILE", "COMPUTERNAME", "USERNAME", "USERDOMAIN", "HOMEDRIVE", "HOMEPATH",
      "PROCESSOR_ARCHITECTURE", "NUMBER_OF_PROCESSORS"
    ];
    const env: Record<string, string> = {};
    for (const key of keys) {
      const match = Object.keys(process.env).find((candidate) => candidate.toLowerCase() === key.toLowerCase());
      const value = match ? process.env[match] : undefined;
      if (value !== undefined) env[key] = value;
    }
    Object.assign(env, additions);
    return env;
  }

  const keys = ["PATH", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "TZ", "TERM", "TMPDIR"];
  const env: Record<string, string> = {};
  for (const key of keys) {
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  Object.assign(env, additions);
  return env;
}

export class ShellManager {
  private readonly active = new Map<string, InternalShellSession>();
  private readonly completed = new Map<string, InternalShellSession>();
  private readonly activeByOwner = new Map<string, number>();
  private activeTotal = 0;

  constructor(private readonly config: AppConfig) {}

  async start(input: ShellStartInput): Promise<ShellSession> {
    const ownedActive = this.activeByOwner.get(input.ownerId) ?? 0;
    if (ownedActive >= this.config.security.maxActiveShellSessionsPerSubject) {
      throw new AppError(
        "SHELL_SESSION_LIMIT",
        `Active shell session limit reached for subject: ${this.config.security.maxActiveShellSessionsPerSubject}`
      );
    }
    if (this.activeTotal >= this.config.shell.maxActiveSessions) {
      throw new AppError("SHELL_SESSION_LIMIT", `Active shell session limit reached: ${this.config.shell.maxActiveSessions}`);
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

  private async startSession(input: ShellStartInput): Promise<ShellSession> {
    assertSafeShellEnv(input.env);
    const access = await resolveAccessPath(this.config, input.cwd, { mode: "rw", mustExist: true });
    const info = await fs.stat(access.realPath);
    if (!info.isDirectory()) throw new AppError("PATH_INVALID", `Shell cwd is not a directory: ${access.realPath}`);

    let spec: ShellSpawnSpec;
    let displayCommand: string;
    if (input.argv) {
      if (input.command !== undefined) throw new AppError("PATH_INVALID", "Use either argv or command, not both");
      if (input.argv.length === 0) throw new AppError("PATH_INVALID", "argv cannot be empty");
      spec = buildArgvSpawnSpec(input.argv[0]!, input.argv.slice(1));
      displayCommand = input.argv.map((item) => JSON.stringify(item)).join(" ");
    } else if (typeof input.command === "string") {
      const selection = (await resolveShell(
        this.config.shell.defaultExecutable,
        this.config.shell.defaultFamily,
        input.shell
      )).selection;
      spec = buildShellSpawnSpec(selection, input.command);
      displayCommand = input.command;
    } else {
      throw new AppError("PATH_INVALID", "Either argv or command is required");
    }

    await this.assertGlobalSpoolCapacity(0);
    const id = randomUUID();
    const spoolPath = path.join(this.config.stateDir, "shell", `${id}.jsonl`);
    await fs.writeFile(spoolPath, "", { mode: 0o600 });
    const session: InternalShellSession = {
      id,
      ownerId: input.ownerId,
      status: "running",
      command: displayCommand,
      argv: input.argv ?? undefined,
      cwd: access.realPath,
      rootName: access.root.name,
      shell: spec.selection,
      pid: null,
      exitCode: null,
      signal: null,
      startedAt: Date.now(),
      spoolPath,
      spoolBytes: 0,
      warnings: [],
      writeChain: Promise.resolve()
    };
    this.active.set(id, session);

    let sandboxEnvFile: string | undefined;
    const cleanupSandboxEnvFile = (): void => {
      if (!sandboxEnvFile) return;
      const target = sandboxEnvFile;
      sandboxEnvFile = undefined;
      void fs.unlink(target).catch(() => {});
    };
    let sandboxSpec: SandboxSpec | undefined;
    let child: ChildProcess;
    try {
      if (this.config.sandbox.enabled && input.env && Object.keys(input.env).length > 0) {
        sandboxEnvFile = path.join(this.config.stateDir, "shell", `${id}.env`);
        await fs.writeFile(sandboxEnvFile, formatSandboxEnvFile(input.env), { mode: 0o600 });
      }
      sandboxSpec = this.config.sandbox.enabled
        ? buildSandboxSpec(
            this.config,
            spec,
            input.sandboxMounts ?? [],
            access.realPath,
            id,
            input.env,
            sandboxEnvFile
          )
        : undefined;
      const spawnExecutable = sandboxSpec?.executable ?? spec.selection.executable;
      const spawnArgs = sandboxSpec?.args ?? spec.args;
      const spawnEnv = sandboxSpec
        ? whitelistEnvironment(this.config)
        : whitelistEnvironment(this.config, input.env);
      child = spawn(spawnExecutable, spawnArgs, {
        cwd: access.realPath,
        env: spawnEnv,
        stdio: ["pipe", "pipe", "pipe"],
        detached: process.platform !== "win32",
        windowsHide: true,
        windowsVerbatimArguments: spec.windowsVerbatimArguments
      });
    } catch (error) {
      cleanupSandboxEnvFile();
      this.active.delete(id);
      throw error;
    }
    session.child = child;
    session.sandbox = sandboxSpec;
    session.pid = child.pid ?? null;

    let resolveDone!: () => void;
    const donePromise = new Promise<void>((resolve) => { resolveDone = resolve; });
    const finalizeSession = async (code: number | null, signal: NodeJS.Signals | null, fallbackStatus: ShellSession["status"]): Promise<void> => {
      if (session.finalized) return;
      session.finalized = true;
      cleanupSandboxEnvFile();
      if (session.hardTimer) clearTimeout(session.hardTimer);
      if (this.active.delete(id)) {
        this.activeTotal -= 1;
        const owned = this.activeByOwner.get(session.ownerId) ?? 0;
        if (owned <= 1) this.activeByOwner.delete(session.ownerId);
        else this.activeByOwner.set(session.ownerId, owned - 1);
      }
      if (session.status === "running") session.status = fallbackStatus;
      session.exitCode = code;
      session.signal = signal;
      session.endedAt = Date.now();
      const completedSession: InternalShellSession = {
        ...session,
        child: undefined,
        hardTimer: undefined,
        writeChain: Promise.resolve()
      };
      this.completed.set(id, completedSession);
      await session.writeChain;
      completedSession.spoolBytes = session.spoolBytes;
      completedSession.warnings = [...session.warnings];
      while (this.completed.size > this.config.shell.maxCompletedHistory) {
        const oldest = this.completed.keys().next().value;
        if (!oldest) break;
        this.completed.delete(oldest);
      }
      resolveDone();
    };

    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (text: string) => void this.appendOutput(session, "stdout", text));
    child.stderr?.on("data", (text: string) => void this.appendOutput(session, "stderr", text));
    child.on("error", (error) => {
      session.status = "error";
      session.warnings.push(error.message);
      void this.appendOutput(session, "system", `${error.message}\n`).finally(() => {
        void finalizeSession(null, null, "error");
      });
    });
    child.on("close", (code, signal) => {
      void finalizeSession(code, signal, "completed");
    });

    const hardTimeoutMs = Math.min(input.hardTimeoutMs ?? this.config.shell.hardTimeoutMs, this.config.shell.maxHardTimeoutMs);
    if (hardTimeoutMs > 0) {
      session.hardTimer = setTimeout(() => {
        session.status = "timeout";
        session.warnings.push("Process reached hardTimeoutMs and was terminated");
        void this.killSession(id, "SIGTERM");
      }, hardTimeoutMs);
      session.hardTimer.unref?.();
    }

    if (!input.background) {
      const waitMs = Math.min(input.callWaitTimeoutMs ?? this.config.shell.callWaitTimeoutMs, 50_000);
      await Promise.race([
        donePromise,
        new Promise<void>((resolve) => setTimeout(resolve, waitMs))
      ]);
    }
    return this.publicSession(session);
  }

  get(sessionId: string, ownerId: string): ShellSession {
    return this.publicSession(this.internal(sessionId, ownerId));
  }

  list(ownerId: string): ShellSession[] {
    return [...this.active.values(), ...this.completed.values()]
      .filter((session) => session.ownerId === ownerId)
      .map((session) => this.publicSession(session));
  }

  async write(sessionId: string, ownerId: string, input: string): Promise<ShellSession> {
    const session = this.internal(sessionId, ownerId);
    if (!session.child?.stdin || session.child.stdin.destroyed) {
      throw new AppError("SHELL_SESSION_NOT_FOUND", `Shell stdin is closed: ${sessionId}`);
    }
    const payload = input.endsWith("\n") ? input : `${input}\n`;
    session.writeChain = session.writeChain.then(() =>
      new Promise<void>((resolve, reject) => {
        session.child?.stdin?.write(payload, (error) => error ? reject(error) : resolve());
      })
    ).catch((error) => {
      session.warnings.push(`stdin write failed: ${String(error)}`);
    });
    await session.writeChain;
    return this.publicSession(session);
  }

  async killSession(sessionId: string, signal: NodeJS.Signals = "SIGTERM", ownerId?: string): Promise<ShellSession> {
    const session = this.internal(sessionId, ownerId);
    if (session.finalized || !session.child || session.pid === null) return this.publicSession(session);
    try {
      if (session.sandbox) {
        await this.runHelper(
          session.sandbox.executable,
          ["kill", "--signal", String(signal), session.sandbox.containerName]
        );
        if (signal === "SIGTERM") {
          const exited = await new Promise<boolean>((resolve) => {
            if (session.finalized) {
              resolve(true);
              return;
            }
            const timer = setTimeout(() => resolve(false), this.config.shell.killGraceMs);
            session.child?.once("close", () => {
              clearTimeout(timer);
              resolve(true);
            });
          });
          if (!exited && !session.finalized) {
            await this.runHelper(
              session.sandbox.executable,
              ["kill", "--signal", "SIGKILL", session.sandbox.containerName]
            );
          }
        }
      } else if (process.platform === "win32") {
        await this.runHelper("taskkill", ["/PID", String(session.pid), "/T", "/F"]);
      } else {
        process.kill(-session.pid, signal);
        if (signal === "SIGTERM") {
          const exited = await new Promise<boolean>((resolve) => {
            if (session.finalized) {
              resolve(true);
              return;
            }
            const timer = setTimeout(() => resolve(false), this.config.shell.killGraceMs);
            session.child?.once("close", () => {
              clearTimeout(timer);
              resolve(true);
            });
          });
          if (!exited && !session.finalized) {
            process.kill(-session.pid, "SIGKILL");
          }
        }
      }
      await new Promise<void>((resolve) => {
        if (session.finalized) {
          resolve();
          return;
        }
        const timer = setTimeout(resolve, 2000);
        session.child?.once("close", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    } catch (error) {
      if (session.sandbox && /not running|No such container/i.test(errorMessage(error))) {
        await new Promise<void>((resolve) => {
          if (session.finalized) {
            resolve();
            return;
          }
          const timer = setTimeout(() => resolve(), this.config.shell.killGraceMs);
          session.child?.once("close", () => {
            clearTimeout(timer);
            resolve();
          });
        });
        if (!session.finalized) {
          throw new AppError("PROCESS_KILL_FAILED", `Failed to terminate shell session ${sessionId}`, error);
        }
        return this.publicSession(session);
      }
      if (!session.finalized) {
        throw new AppError("PROCESS_KILL_FAILED", `Failed to terminate shell session ${sessionId}`, error);
      }
    }
    return this.publicSession(session);
  }

  async killExternal(pid: number, signal: NodeJS.Signals = "SIGTERM", ownerId?: string): Promise<void> {
    if (!this.config.process.allowExternalKill) {
      throw new AppError("EXTERNAL_KILL_DISABLED", "process.allowExternalKill is false");
    }
    if (!Number.isSafeInteger(pid) || pid <= 1) {
      throw new AppError("PROCESS_NOT_FOUND", "Invalid external PID");
    }
    const owned = [...this.active.values(), ...this.completed.values()]
      .find((session) => session.pid === pid && (ownerId === undefined || session.ownerId === ownerId));
    if (owned) return void (await this.killSession(owned.id, signal));
    try {
      if (process.platform === "win32") await this.runHelper("taskkill", ["/PID", String(pid), "/T", "/F"]);
      else process.kill(pid, signal);
    } catch (error) {
      throw new AppError("PROCESS_KILL_FAILED", `Failed to kill PID ${pid}`, error);
    }
  }

  async read(
    sessionId: string,
    ownerId: string,
    cursor = 0,
    maxLines = this.config.shell.readDefaultLines
  ): Promise<{ session: ShellSession; events: SpawnEvent[]; nextCursor: string | null; truncated: boolean }> {
    const session = this.internal(sessionId, ownerId);
    if (!Number.isSafeInteger(cursor) || cursor < 0) {
      throw new AppError("PATH_INVALID", "cursor must be a non-negative integer byte offset");
    }
    const offset = cursor;
    const remaining = session.spoolBytes - offset;
    if (remaining <= 0) {
      return { session: this.publicSession(session), events: [], nextCursor: null, truncated: false };
    }
    const handle = await fs.open(session.spoolPath, "r");
    try {
      if (offset > 0) {
        const prev = Buffer.alloc(1);
        const { bytesRead: prevRead } = await handle.read(prev, 0, 1, offset - 1);
        if (prevRead !== 1 || prev[0] !== 0x0a) {
          throw new AppError("PATH_INVALID", "cursor must align with a record boundary returned by nextCursor");
        }
      }
      const maxChunkCap = Math.min(remaining, Math.max(this.config.shell.outputCallLimitBytes, 8 * 1024 * 1024));
      let chunkSize = Math.min(remaining, Math.max(1, this.config.shell.outputCallLimitBytes));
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
      const selected = rawLines.filter(Boolean).slice(0, maxLines);
      const events = selected.map((line) => {
        try {
          return JSON.parse(line) as SpawnEvent;
        } catch {
          throw new AppError("PATH_INVALID", "cursor does not align with a valid record boundary; use nextCursor from the previous response");
        }
      });
      const consumed = selected.reduce((sum, line) => sum + Buffer.byteLength(`${line}\n`, "utf8"), 0);
      const nextCursor = offset + consumed;
      return {
        session: this.publicSession(session),
        events,
        nextCursor: nextCursor < session.spoolBytes ? String(nextCursor) : null,
        truncated: nextCursor < session.spoolBytes
      };
    } finally {
      await handle.close();
    }
  }

  async spoolUsage(): Promise<{ bytes: number; limit: number }> {
    let bytes = 0;
    const directory = path.join(this.config.stateDir, "shell");
    for (const name of await fs.readdir(directory)) {
      if (!name.endsWith(".jsonl")) continue;
      bytes += (await fs.stat(path.join(directory, name))).size;
    }
    return { bytes, limit: this.config.shell.globalSpoolBytes };
  }

  private internal(sessionId: string, ownerId?: string): InternalShellSession {
    const session = this.active.get(sessionId) ?? this.completed.get(sessionId);
    if (!session) throw new AppError("SHELL_SESSION_NOT_FOUND", `Shell session not found: ${sessionId}`);
    if (ownerId !== undefined && session.ownerId !== ownerId) {
      throw new AppError("SHELL_SESSION_NOT_FOUND", `Shell session not found: ${sessionId}`);
    }
    return session;
  }

  private async appendOutput(session: InternalShellSession, stream: SpawnEvent["stream"], text: string): Promise<void> {
    if (!text) return;
    const bytes = Buffer.byteLength(text);
    const remaining = this.config.shell.outputRetentionBytes - session.spoolBytes;
    if (remaining <= 0) {
      session.warnings.push("outputRetentionBytes reached");
      return;
    }
    const truncatedText = bytes > remaining ? text.slice(0, Math.max(0, remaining)) : text;
    const event: SpawnEvent = {
      seq: session.spoolBytes,
      stream,
      text: truncatedText,
      bytes: Buffer.byteLength(truncatedText)
    };
    const line = `${JSON.stringify(event)}\n`;
    session.writeChain = session.writeChain
      .then(async () => {
        await fs.appendFile(session.spoolPath, line, { mode: 0o600 });
        session.spoolBytes += Buffer.byteLength(line);
      })
      .catch((error) => {
        session.warnings.push(`spool write failed: ${String(error)}`);
      });
    await session.writeChain;
  }

  private async assertGlobalSpoolCapacity(additionalBytes: number): Promise<void> {
    const usage = await this.spoolUsage();
    if (usage.bytes + additionalBytes >= usage.limit) {
      throw new AppError("OPERATION_FAILED", "Global shell spool limit reached; clean old state or increase globalSpoolBytes");
    }
  }

  private async runHelper(command: string, args: string[]): Promise<string> {
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const { stdout } = await promisify(execFile)(command, args, { windowsHide: true });
    return stdout;
  }

  private publicSession(session: InternalShellSession): ShellSession {
    const { child: _child, hardTimer: _hardTimer, writeChain: _writeChain, sandbox: _sandbox, finalized: _finalized, ...rest } = session;
    void _child;
    void _hardTimer;
    void _writeChain;
    void _sandbox;
    void _finalized;
    return { ...rest, warnings: [...rest.warnings].slice(-50) };
  }
}
