import { readFileSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { mkdirSync, existsSync, promises as fs } from "node:fs";
import { parse as parseJsonc } from "jsonc-parser";
import { configSchema, type FileConfig } from "./schema.js";
import { expandHome, realPath } from "../utils/fsPaths.js";
import { AppError } from "../utils/errors.js";
import type { ResolvedRoot } from "../types.js";

export interface AppConfig extends FileConfig {
  configPath: string;
  configDir: string;
  stateDir: string;
  logDir: string;
  roots: ResolvedRoot[];
}

export function defaultConfigPath(): string {
  if (process.platform === "win32") {
    const appData = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
    return path.join(appData, "local-computer-mcp", "config.jsonc");
  }
  const xdg = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
  return path.join(xdg, "local-computer-mcp", "config.jsonc");
}

export function readRawConfig(configPath: string): unknown {
  if (!existsSync(configPath)) {
    throw new AppError("CONFIG_INVALID", `Config file does not exist: ${configPath}`);
  }
  const text = readFileSync(configPath, "utf8");
  const errors: import("jsonc-parser").ParseError[] = [];
  const value = parseJsonc(text, errors, { allowTrailingComma: true });
  if (errors.length > 0 || value === undefined) {
    throw new AppError("CONFIG_INVALID", `Config is not valid JSONC: ${configPath}`);
  }
  return value;
}

export async function loadConfig(configPathInput?: string): Promise<AppConfig> {
  const configPath = path.resolve(expandHome(configPathInput || defaultConfigPath()));
  const raw = readRawConfig(configPath);
  const fileConfig = configSchema.parse(raw);
  const configDir = path.dirname(configPath);
  const stateDir = path.join(configDir, "state");
  const logDir = path.join(configDir, "logs");
  mkdirSync(stateDir, { recursive: true });
  mkdirSync(logDir, { recursive: true });
  mkdirSync(path.join(stateDir, "shell"), { recursive: true });
  mkdirSync(path.join(stateDir, "search"), { recursive: true });

  const seenNames = new Set<string>();
  const roots: ResolvedRoot[] = [];
  for (const root of fileConfig.roots) {
    if (seenNames.has(root.name)) {
      throw new AppError("CONFIG_INVALID", `Duplicate root name: ${root.name}`);
    }
    seenNames.add(root.name);
    const expanded = expandHome(root.path);
    const requestedPath = path.isAbsolute(expanded)
      ? path.resolve(expanded)
      : path.resolve(configDir, expanded);
    if (!path.isAbsolute(requestedPath)) {
      throw new AppError("CONFIG_INVALID", `Root must be absolute after resolution: ${root.name}`);
    }
    let realPathValue: string;
    try {
      realPathValue = await fs.realpath(requestedPath);
    } catch (error) {
      throw new AppError(
        "PATH_NOT_FOUND",
        `Root path does not exist or is unreadable: ${requestedPath}`,
        error
      );
    }
    roots.push({
      name: root.name,
      requestedPath,
      path: requestedPath,
      realPath: await realPath(realPathValue),
      mode: root.mode
    });
  }

  return {
    ...fileConfig,
    configPath,
    configDir,
    stateDir,
    logDir,
    roots
  };
}
