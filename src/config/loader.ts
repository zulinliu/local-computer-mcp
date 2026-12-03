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

export async function loadConfig(configPathInput?: string, options?: { createDirs?: boolean }): Promise<AppConfig> {
  const configPath = path.resolve(expandHome(configPathInput || defaultConfigPath()));
  const raw = readRawConfig(configPath);
  const fileConfig = configSchema.parse(raw);
  const configDir = path.dirname(configPath);
  const oauthConfig = resolveOAuthConfig(fileConfig, configDir);
  if (fileConfig.auth.tokenFile && fileConfig.auth.mode === "none") {
    throw new AppError("CONFIG_INVALID", "auth.tokenFile cannot be used with auth.mode none");
  }
  const fileConfigWithTokens = await loadSubjectTokens(fileConfig, configDir);
  const stateDir = path.join(configDir, "state");
  const logDir = path.join(configDir, "logs");
  if (options?.createDirs !== false) {
    mkdirSync(stateDir, { recursive: true });
    mkdirSync(logDir, { recursive: true });
    mkdirSync(path.join(stateDir, "shell"), { recursive: true });
    mkdirSync(path.join(stateDir, "search"), { recursive: true });
  }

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
  if (oauthConfig) {
    const configuredRootNames = new Set(fileConfig.roots.map((root) => root.name));
    const missingRoots = (oauthConfig.defaultRoots ?? []).filter((name) => !configuredRootNames.has(name));
    if (missingRoots.length > 0) {
      throw new AppError("CONFIG_INVALID", `auth.oauth.defaultRoots contains unknown roots: ${missingRoots.join(", ")}`);
    }
  }

  return {
    ...fileConfigWithTokens,
    auth: {
      ...fileConfigWithTokens.auth,
      oauth: oauthConfig
    },
    configPath,
    configDir,
    stateDir,
    logDir,
    roots
  };
}

function resolveOAuthConfig(config: FileConfig, configDir: string): FileConfig["auth"]["oauth"] {
  const oauth = config.auth.oauth;
  if (!oauth) {
    if (config.auth.mode === "oauth") {
      throw new AppError("CONFIG_INVALID", "auth.oauth is required when auth.mode is oauth");
    }
    return undefined;
  }
  if (!oauth.issuerUrl.startsWith("https://")) {
    throw new AppError("CONFIG_INVALID", "auth.oauth.issuerUrl must use https://");
  }
  try {
    const issuer = new URL(oauth.issuerUrl);
    if (issuer.username || issuer.password || issuer.search || issuer.hash) {
      throw new Error("issuer URL cannot contain credentials, query, or fragment");
    }
  } catch (error) {
    throw new AppError("CONFIG_INVALID", "auth.oauth.issuerUrl is not a valid issuer URL", error);
  }
  for (const [fieldName, storeFile] of [
    ["clientStoreFile", oauth.clientStoreFile],
    ["tokenStoreFile", oauth.tokenStoreFile]
  ] as const) {
    const resolvedFile = path.isAbsolute(storeFile)
      ? path.resolve(storeFile)
      : path.resolve(configDir, storeFile);
    const parent = path.dirname(resolvedFile);
    if (!existsSync(parent)) {
      throw new AppError("CONFIG_INVALID", `auth.oauth.${fieldName} parent directory does not exist: ${parent}`);
    }
  }
  return {
    ...oauth,
    clientStoreFile: path.isAbsolute(oauth.clientStoreFile)
      ? path.resolve(oauth.clientStoreFile)
      : path.resolve(configDir, oauth.clientStoreFile),
    tokenStoreFile: path.isAbsolute(oauth.tokenStoreFile)
      ? path.resolve(oauth.tokenStoreFile)
      : path.resolve(configDir, oauth.tokenStoreFile)
  };
}

async function loadSubjectTokens(config: FileConfig, configDir: string): Promise<FileConfig> {
  if (!config.auth.tokenFile) return config;
  const tokenPath = path.isAbsolute(config.auth.tokenFile)
    ? config.auth.tokenFile
    : path.resolve(configDir, config.auth.tokenFile);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(tokenPath, "utf8"));
  } catch (error) {
    throw new AppError("CONFIG_INVALID", `Cannot read auth.tokenFile: ${tokenPath}`, error);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new AppError("CONFIG_INVALID", "auth.tokenFile must contain a JSON object of subjectId to token");
  }
  const tokens = raw as Record<string, unknown>;
  const subjects = config.auth.subjects.map((subject) => {
    const token = tokens[subject.id];
    if (typeof token !== "string" || token.length < 16) {
      throw new AppError("CONFIG_INVALID", `auth.tokenFile has no valid token for subject ${subject.id}`);
    }
    return { ...subject, token };
  });
  const unused = Object.keys(tokens).filter((id) => !subjects.some((subject) => subject.id === id));
  if (unused.length > 0) {
    throw new AppError("CONFIG_INVALID", `auth.tokenFile contains unknown subjects: ${unused.join(", ")}`);
  }
  return { ...config, auth: { ...config.auth, subjects } };
}
