import { promises as fs } from "node:fs";
import path from "node:path";
import { AppError } from "../utils/errors.js";
import { containsPath, expandHome, isWindows, pathKey, splitRootReference, validatePathCharacters } from "../utils/fsPaths.js";
import type { AppConfig } from "../config/loader.js";
import type { ResolvedRoot, RootMode } from "../types.js";

export interface ResolvedAccessPath {
  root: ResolvedRoot;
  requestedPath: string;
  path: string;
  realPath: string;
  exists: boolean;
}

function selectRootForPath(config: AppConfig, candidate: string): ResolvedRoot | null {
  let selected: ResolvedRoot | null = null;
  for (const root of config.roots) {
    const lexicalMatch =
      containsPath(root.requestedPath, candidate) || containsPath(root.realPath, candidate);
    if (!lexicalMatch) continue;
    if (!selected) {
      selected = root;
      continue;
    }
    if (selected.mode === "rw" && root.mode === "ro") selected = root;
  }
  return selected;
}

function requireRoot(config: AppConfig, rootName: string): ResolvedRoot {
  const root = config.roots.find((item) => item.name === rootName);
  if (!root) {
    throw new AppError("ROOT_NOT_FOUND", `Allowed root does not exist: ${rootName}`);
  }
  return root;
}

async function nearestExistingParent(target: string): Promise<{ parent: string; remainder: string }> {
  let parent = target;
  const suffixes: string[] = [];
  while (true) {
    try {
      await fs.stat(parent);
      return { parent, remainder: suffixes.join("") };
    } catch (error) {
      const filesystemError = error as NodeJS.ErrnoException;
      if (filesystemError.code && !["ENOENT", "ENOTDIR", "EACCES", "EPERM"].includes(filesystemError.code)) {
        throw error;
      }
      const name = path.basename(parent);
      suffixes.unshift(path.sep + name);
      const next = path.dirname(parent);
      if (next === parent) {
        throw new AppError("PATH_NOT_FOUND", `No existing parent found for: ${target}`);
      }
      parent = next;
    }
  }
}

function requireMode(root: ResolvedRoot, mode: RootMode): void {
  if (mode === "rw" && root.mode !== "rw") {
    throw new AppError("ROOT_READ_ONLY", `Root is read-only: ${root.name}`);
  }
}

export async function resolveAccessPath(
  config: AppConfig,
  input: string,
  options: { mode?: RootMode; mustExist?: boolean } = {}
): Promise<ResolvedAccessPath> {
  const mode = options.mode ?? "ro";
  if (!input.trim()) {
    throw new AppError("PATH_INVALID", "Path is empty");
  }

  const expanded = expandHome(input);
  if (expanded.includes("\0")) {
    throw new AppError("PATH_INVALID", "Path contains NUL");
  }
  const reference = splitRootReference(expanded);
  validatePathCharacters(reference.rootName ? reference.rest : expanded);
  let root: ResolvedRoot | null;
  let requestedPath: string;

  if (reference.rootName) {
    root = requireRoot(config, reference.rootName);
    requestedPath = path.resolve(root.realPath, reference.rest.replace(/^\/+/, ""));
  } else if (path.isAbsolute(expanded)) {
    requestedPath = path.resolve(expanded);
    root = selectRootForPath(config, requestedPath);
  } else {
    throw new AppError("PATH_INVALID", "Relative paths are not allowed; use an absolute path or root://name/path");
  }

  if (!root) {
    throw new AppError("PATH_OUTSIDE_ROOT", `Path is outside allowed roots: ${requestedPath}`);
  }
  if (!containsPath(root.realPath, requestedPath) && !containsPath(root.requestedPath, requestedPath)) {
    throw new AppError("PATH_OUTSIDE_ROOT", `Path is outside allowed root ${root.name}: ${requestedPath}`);
  }

  let exists = true;
  let realPath: string;
  try {
    const info = await fs.lstat(requestedPath);
    if (isWindows() && info.isSymbolicLink()) {
      realPath = await fs.realpath(requestedPath);
      if (!containsPath(root.realPath, realPath)) {
        throw new AppError("SYMLINK_ESCAPE", `Symlink target is outside root ${root.name}: ${realPath}`);
      }
    } else {
      realPath = await fs.realpath(requestedPath);
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    const filesystemError = error as NodeJS.ErrnoException;
    if (filesystemError.code !== "ENOENT") {
      throw new AppError("OPERATION_FAILED", `Cannot inspect path: ${requestedPath}`, error);
    }
    exists = false;
    const nearest = await nearestExistingParent(requestedPath);
    const nearestReal = await fs.realpath(nearest.parent);
    if (!containsPath(root.realPath, nearestReal)) {
      throw new AppError("SYMLINK_ESCAPE", `Parent symlink target is outside root ${root.name}: ${nearestReal}`);
    }
    realPath = path.join(nearestReal, nearest.remainder);
  }

  if (!exists && options.mustExist) {
    throw new AppError("PATH_NOT_FOUND", `Path does not exist: ${requestedPath}`);
  }
  if (exists && !containsPath(root.realPath, realPath)) {
    throw new AppError("SYMLINK_ESCAPE", `Resolved path is outside root ${root.name}: ${realPath}`);
  }
  requireMode(root, mode);

  return {
    root,
    requestedPath,
    path: exists ? requestedPath : realPath,
    realPath,
    exists
  };
}

export async function requireRegularFile(target: string): Promise<void> {
  const info = await fs.lstat(target);
  if (!info.isFile()) {
    throw new AppError("PATH_NOT_REGULAR_FILE", `Path is not a regular file: ${target}`);
  }
}

export function windowsSafeResolvedPath(target: string): void {
  if (!isWindows()) return;
  validatePathCharacters(target);
}
