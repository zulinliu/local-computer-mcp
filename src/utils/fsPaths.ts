import { homedir } from "node:os";
import path from "node:path";
import { promises as fs, statSync } from "node:fs";
import { AppError } from "./errors.js";

export function isWindows(): boolean {
  return process.platform === "win32";
}

export function expandHome(input: string): string {
  if (input === "~") return homedir();
  if (input === "~\\" || input === "~/") return homedir();
  if (input.startsWith("~/") || input.startsWith("~\\")) {
    return path.join(homedir(), input.slice(2));
  }
  return input;
}

export async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.stat(target);
    return true;
  } catch {
    return false;
  }
}

export async function realPath(target: string): Promise<string> {
  try {
    return await fs.realpath(target);
  } catch {
    return target;
  }
}

export function pathKey(input: string): string {
  return isWindows() ? path.normalize(input).toLowerCase() : path.normalize(input);
}

export function containsPath(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

export function splitRootReference(input: string): { rootName: string | null; rest: string } {
  const rootSchemeMatch = /^root:\/\/([A-Za-z0-9][A-Za-z0-9._-]*)(?:\/(.*))?$/.exec(input);
  if (rootSchemeMatch) {
    return {
      rootName: rootSchemeMatch[1] ?? null,
      rest: rootSchemeMatch[2] ?? ""
    };
  }
  const withoutScheme = input.replace(/^local-computer:\/\//, "");
  if (input.startsWith("local-computer://")) {
    const schemePathMatch = /^([A-Za-z0-9][A-Za-z0-9._-]*)(?::)?(?:\/(.*))?$/.exec(withoutScheme);
    if (schemePathMatch) {
      return {
        rootName: schemePathMatch[1] ?? null,
        rest: schemePathMatch[2] ?? ""
      };
    }
  }
  if (isWindows() && /^[A-Za-z]:[\\/]/.test(withoutScheme)) return { rootName: null, rest: withoutScheme };
  const match = /^([A-Za-z0-9][A-Za-z0-9._-]*):(?:\/([^/].*)?)?$/.exec(withoutScheme);
  if (match) {
    return {
      rootName: match[1] ?? null,
      rest: match[2] ?? ""
    };
  }
  return { rootName: null, rest: withoutScheme };
}

export function validatePathCharacters(input: string): void {
  if (input.includes("\0")) {
    throw new AppError("PATH_INVALID", "Path contains NUL");
  }
  if (!isWindows()) return;

  const colonMatches = input.match(/:/g) ?? [];
  const drivePattern = /^[A-Za-z]:/;
  const driveColonCount = drivePattern.test(input) ? 1 : 0;
  if (colonMatches.length > driveColonCount) {
    throw new AppError("PATH_INVALID", "NTFS alternate data stream paths are not supported");
  }

  const components = input.split(/[\\/]+/).filter(Boolean);
  for (const component of components) {
    if (component === "." || component === "..") continue;
    if (/\.$/.test(component) || / $/.test(component)) {
      throw new AppError("PATH_INVALID", `Windows path component ends with dot or space: ${component}`);
    }
    if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\..+)?$/i.test(component)) {
      throw new AppError("PATH_INVALID", `Windows reserved device name: ${component}`);
    }
  }
}

export function isExecutableFile(target: string): boolean {
  try {
    const stats = statSync(target);
    return stats.isFile() && (isWindows() || (stats.mode & 0o111) !== 0);
  } catch {
    return false;
  }
}

export function resolveExecutable(executable: string): string | null {
  if (path.isAbsolute(executable) || executable.includes("/") || executable.includes("\\")) {
    return isExecutableFile(executable) ? executable : null;
  }
  const pathValue = process.env.PATH ?? "";
  const extensions = isWindows() && !path.extname(executable)
    ? [".exe", ".cmd", ".bat", ""]
    : [""];
  for (const directory of pathValue.split(path.delimiter)) {
    if (!directory.trim()) continue;
    for (const extension of extensions) {
      const candidate = path.join(directory, executable + extension);
      if (isExecutableFile(candidate)) return candidate;
    }
  }
  return null;
}
