import { execFile } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { AppError } from "../utils/errors.js";
import { isExecutableFile, isWindows, resolveExecutable } from "../utils/fsPaths.js";
import type { ShellSelection } from "../types.js";

const execFileAsync = promisify(execFile);

export type StableShellFamily = ShellSelection["family"];

export function classifyShell(executable: string): StableShellFamily {
  const name = path.basename(executable).toLowerCase();
  if (name === "pwsh" || name === "pwsh.exe") return "pwsh";
  if (name === "powershell" || name === "powershell.exe") return "powershell";
  if (name === "cmd" || name === "cmd.exe") return "cmd";
  if (name.startsWith("zsh")) return "zsh";
  if (name.startsWith("bash")) return "bash";
  return "posix";
}

const NON_COMMAND_SHELLS = new Set([
  "nologin",
  "false",
  "true",
  "sync",
  "git-shell",
  "screen",
  "tmux",
  "rbash"
]);

export function isCommandShell(executable: string): boolean {
  return !NON_COMMAND_SHELLS.has(path.basename(executable).toLowerCase());
}

export function isStableFamily(family: string): family is StableShellFamily {
  return ["bash", "zsh", "posix", "pwsh", "powershell", "cmd"].includes(family);
}

function resolveFamilyCandidates(family: StableShellFamily): string[] {
  if (isWindows()) {
    if (family === "pwsh") return ["pwsh.exe", "pwsh"];
    if (family === "powershell") return ["powershell.exe", "powershell"];
    if (family === "cmd") return [process.env.ComSpec || "cmd.exe", "cmd.exe"];
    if (family === "bash") return ["bash.exe", "bash"];
    return [];
  }
  if (family === "zsh") return ["/bin/zsh", "/usr/bin/zsh", "/usr/local/bin/zsh", "/opt/homebrew/bin/zsh", process.env.SHELL || ""];
  if (family === "bash") return ["/bin/bash", "/usr/bin/bash", "/usr/local/bin/bash", "/opt/homebrew/bin/bash", process.env.SHELL || ""];
  if (family === "posix") return ["/bin/sh", "/usr/bin/sh", "/bin/dash", "/usr/bin/dash", "/bin/ksh", "/usr/bin/ksh"];
  if (family === "pwsh") return ["pwsh", "/usr/local/bin/pwsh", "/opt/homebrew/bin/pwsh"];
  return [];
}

export function resolveShellExecutable(executable: string): { path: string; family: StableShellFamily } {
  const resolved = executable.includes("/") || executable.includes("\\") || isWindows()
    ? isExecutableFile(executable) ? executable : resolveExecutable(executable)
    : resolveExecutable(executable);
  if (!resolved) throw new AppError("SHELL_NOT_FOUND", `Shell executable not found: ${executable}`);
  if (!isCommandShell(resolved)) {
    throw new AppError("SHELL_UNSUPPORTED", `Executable is not a command shell: ${resolved}`);
  }
  return { path: resolved, family: classifyShell(resolved) };
}

function parseLinuxAccountShell(): string | null {
  try {
    const username = os.userInfo().username;
    const line = readFileSync("/etc/passwd", "utf8")
      .split(/\r?\n/)
      .find((entry) => entry.startsWith(`${username}:`));
    if (!line) return null;
    return line.split(":").at(-1) ?? null;
  } catch {
    return null;
  }
}

async function parseMacAccountShell(): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync("dscl", [".", "-read", `/Users/${os.userInfo().username}`, "UserShell"]);
    const match = /^UserShell:\s*(.+)$/m.exec(stdout);
    return match?.[1]?.trim() ?? null;
  } catch {
    return null;
  }
}

async function accountDefaultShell(): Promise<{ path: string | null; source: string }> {
    if (process.env.SHELL && isExecutableFile(process.env.SHELL) && isCommandShell(process.env.SHELL)) {
    return { path: process.env.SHELL, source: "SHELL" };
  }
  if (process.platform === "darwin") {
    const shell = await parseMacAccountShell();
    return { path: shell, source: "macOS-account" };
  }
  if (process.platform === "linux") {
    const shell = parseLinuxAccountShell();
    return { path: shell, source: "passwd" };
  }
  return { path: null, source: "none" };
}

function resolveFamilyExecutable(family: StableShellFamily): string | null {
  return resolveFamilyCandidates(family)
    .map((candidate) => candidate ? resolveExecutable(candidate) : null)
    .find((resolved): resolved is string => Boolean(resolved) &&
      classifyShell(resolved!) === family &&
      isCommandShell(resolved!)) ?? null;
}

async function shellVersion(executable: string, family: StableShellFamily): Promise<string | undefined> {
  try {
    if (family === "zsh" || family === "bash") {
      const { stdout } = await execFileAsync(executable, ["--version"], { timeout: 2000 });
      return stdout.split(/\r?\n/)[0];
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export interface ShellResolution {
  selection: ShellSelection;
  accountShell: { path: string | null; family?: StableShellFamily; source: string };
  available: ShellSelection[];
}

export async function resolveShell(
  configExecutable: string,
  configFamily: StableShellFamily | undefined,
  requested?: {
    family?: StableShellFamily;
    executable?: string;
    login?: boolean;
    profile?: boolean;
  }
): Promise<ShellResolution> {
  const account = await accountDefaultShell();
  const accountFamily = account.path ? classifyShell(account.path) : undefined;
  const accountShell = {
    path: account.path,
    family: accountFamily,
    source: account.source
  };

  let selected: ShellSelection | null = null;
  let source = "";

  if (requested?.executable) {
    const resolved = resolveShellExecutable(requested.executable);
    if (requested.family && resolved.family !== requested.family) {
      throw new AppError("SHELL_UNSUPPORTED", `Executable is ${resolved.family}, not requested ${requested.family}`);
    }
    selected = { family: requested.family ?? resolved.family, executable: resolved.path, source: "per-call" };
    source = "per-call";
  } else if (requested?.family) {
    const candidate = resolveFamilyExecutable(requested.family);
    if (!candidate) throw new AppError("SHELL_NOT_FOUND", `Requested shell family is unavailable: ${requested.family}`);
    const resolved = resolveExecutable(candidate)!;
    selected = { family: requested.family, executable: resolved, source: "per-call-family" };
    source = "per-call-family";
  } else if (configExecutable) {
    try {
      const resolved = resolveShellExecutable(configExecutable);
      selected = { family: configFamily ?? resolved.family, executable: resolved.path, source: "config" };
      source = "config";
    } catch {
      // An invalid configured shell falls through to platform discovery.
    }
  } else if (configFamily) {
    const candidate = resolveFamilyExecutable(configFamily);
    if (!candidate) throw new AppError("SHELL_NOT_FOUND", `Configured shell family is unavailable: ${configFamily}`);
    selected = { family: configFamily, executable: resolveExecutable(candidate)!, source: "config-family" };
    source = "config-family";
  } else if (accountFamily && isStableFamily(accountFamily) && account.path && isCommandShell(account.path)) {
    selected = {
      family: accountFamily,
      executable: resolveShellExecutable(account.path).path,
      source: account.source
    };
    source = account.source;
  }

  if (!selected) {
    const fallbacks: StableShellFamily[] = isWindows()
      ? ["pwsh", "powershell", "cmd"]
      : process.platform === "darwin"
        ? ["zsh", "bash", "posix"]
        : ["bash", "zsh", "posix"];
    for (const family of fallbacks) {
      const candidate = resolveFamilyExecutable(family);
      if (candidate) {
        const resolved = resolveExecutable(candidate)!;
        selected = { family, executable: resolved, source: `platform-${process.platform}` };
        source = selected.source;
        break;
      }
    }
  }

  if (!selected) {
    throw new AppError("SHELL_NOT_FOUND", "No stable shell executable was found");
  }

  const available: ShellSelection[] = [];
  const seen = new Set<string>();
  const pushShell = async (executable: string | null | undefined, sourceName: string): Promise<void> => {
    if (!executable) return;
    const resolved = resolveExecutable(executable);
    if (!resolved || seen.has(resolved.toLowerCase())) return;
    if (!isCommandShell(resolved)) return;
    seen.add(resolved.toLowerCase());
    const family = classifyShell(resolved);
    if (!isStableFamily(family)) return;
    available.push({
      family,
      executable: resolved,
      source: sourceName,
      version: await shellVersion(resolved, family)
    });
  };
  await pushShell(selected.executable, "selected");
  await pushShell(account.path, account.source);
  if (!isWindows() && existsSync("/etc/shells")) {
    for (const line of readFileSync("/etc/shells", "utf8").split(/\r?\n/)) {
      await pushShell(line.trim(), "/etc/shells");
    }
  }
  if (isWindows()) {
    await pushShell("pwsh.exe", "PATH");
    await pushShell("powershell.exe", "PATH");
    await pushShell(process.env.ComSpec, "ComSpec");
  }

  const selectedVersion = await shellVersion(selected.executable, selected.family);
  if (selectedVersion) selected.version = selectedVersion;

  return {
    selection: { ...selected, version: selectedVersion },
    accountShell,
    available
  };
}
