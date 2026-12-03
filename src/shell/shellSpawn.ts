import path from "node:path";
import type { ShellSelection, ShellSpawnSpec } from "../types.js";
import { AppError } from "../utils/errors.js";
import { isWindows, resolveExecutable } from "../utils/fsPaths.js";

export function buildShellSpawnSpec(selection: ShellSelection, command: string): ShellSpawnSpec {
  const name = path.basename(selection.executable).toLowerCase();
  if (name.startsWith("bash")) {
    return { selection, args: ["--noprofile", "--norc", "-c", command] };
  }
  if (name.startsWith("zsh")) {
    return { selection, args: ["-f", "-c", command] };
  }
  if (selection.family === "posix") {
    return { selection, args: ["-c", command] };
  }
  if (selection.family === "pwsh" || selection.family === "powershell") {
    const encoding = `[Console]::OutputEncoding=[System.Text.Encoding]::UTF8;`;
    return { selection, args: ["-NoProfile", "-NonInteractive", "-Command", `${encoding} ${command}`] };
  }
  if (selection.family === "cmd") {
    return { selection, args: ["/d", "/s", "/c", `chcp 65001>nul & ${command}`], windowsVerbatimArguments: true };
  }
  throw new AppError("SHELL_UNSUPPORTED", `Unsupported stable shell family: ${selection.family}`);
}

export function quoteWindowsCmdArgument(value: string): string {
  if (/[\0\r\n]/.test(value)) {
    throw new AppError("COMMAND_POLICY_DENIED", "Windows batch arguments cannot contain NUL or newline characters");
  }
  let crtQuoted: string;
  if (value === "") {
    crtQuoted = '""';
  } else if (!/[\s"&|<>^()%!]/.test(value)) {
    return value;
  } else {
    let escaped = "";
    let backslashes = 0;
    for (const character of value) {
      if (character === "\\") {
        backslashes += 1;
        escaped += character;
      } else if (character === '"') {
        escaped += "\\".repeat(backslashes + 1) + '"';
        backslashes = 0;
      } else {
        escaped += character;
        backslashes = 0;
      }
    }
    escaped += "\\".repeat(backslashes);
    crtQuoted = `"${escaped}"`;
  }
  return crtQuoted.replace(/([()!^"<>&|%])/g, "^$1");
}

export function buildArgvSpawnSpec(executable: string, args: string[]): ShellSpawnSpec {
  const resolved = executable.includes("/") || executable.includes("\\")
    ? executable
    : resolveExecutable(executable);
  if (!resolved) throw new AppError("SHELL_NOT_FOUND", `Executable not found on PATH: ${executable}`);
  const extension = path.extname(resolved).toLowerCase();
  if (isWindows() && (extension === ".cmd" || extension === ".bat")) {
    const commandLine = [resolved, ...args].map(quoteWindowsCmdArgument).join(" ");
    return {
      selection: { family: "cmd", executable: process.env.ComSpec || "cmd.exe", source: "argv-windows-script" },
      args: ["/d", "/s", "/c", commandLine],
      windowsVerbatimArguments: true
    };
  }
  return {
    selection: {
      family: selectionFamilyForExecutable(resolved),
      executable: resolved,
      source: "argv-direct"
    },
    args
  };
}

function selectionFamilyForExecutable(executable: string): ShellSelection["family"] {
  const name = path.basename(executable).toLowerCase();
  if (name === "pwsh" || name === "pwsh.exe") return "pwsh";
  if (name === "powershell" || name === "powershell.exe") return "powershell";
  if (name === "cmd" || name === "cmd.exe") return "cmd";
  return "posix";
}
