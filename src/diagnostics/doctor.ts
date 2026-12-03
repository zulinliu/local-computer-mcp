import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { AppError, errorMessage } from "../utils/errors.js";
import { resolveExecutable, isWindows } from "../utils/fsPaths.js";
import { resolveRipgrep } from "../search/searchManager.js";
import { resolveShell } from "../shell/shellResolver.js";
import { validateSecurityConfig } from "../security/policy.js";
import { spoolAndAuditStatus } from "./fsStatus.js";
import type { AppConfig } from "../config/loader.js";

export interface DoctorReport {
  ok: boolean;
  configPath: string;
  checks: Array<{ name: string; ok: boolean; value?: unknown; error?: string }>;
}

export async function runDoctor(config: AppConfig): Promise<DoctorReport> {
  const checks: DoctorReport["checks"] = [];
  checks.push({
    name: "platform",
    ok: true,
    value: { platform: process.platform, arch: process.arch, release: os.release() }
  });

  if (config.sandbox.enabled) {
    const sandboxExecutable = resolveExecutable(config.sandbox.provider);
    checks.push({
      name: "sandbox",
      ok: sandboxExecutable !== null,
      value: sandboxExecutable ? { provider: config.sandbox.provider, path: sandboxExecutable, image: config.sandbox.image } : null,
      error: sandboxExecutable ? undefined : `${config.sandbox.provider} is enabled but was not found on PATH`
    });
  }
  checks.push({ name: "node", ok: Number(process.versions.node.split(".")[0]) >= 22, value: process.version });

  for (const root of config.roots) {
    try {
      const info = await fs.stat(root.realPath);
      const writable = await fs.access(root.realPath, fs.constants.W_OK).then(() => true).catch(() => false);
      checks.push({
        name: `root:${root.name}`,
        ok: info.isDirectory(),
        value: {
          path: root.realPath,
          mode: root.mode,
          isDirectory: info.isDirectory(),
          writable
        }
      });
    } catch (error) {
      checks.push({ name: `root:${root.name}`, ok: false, error: errorMessage(error) });
    }
  }

  try {
    const ripgrep = await resolveRipgrep(config);
    checks.push({ name: "ripgrep", ok: true, value: ripgrep });
  } catch (error) {
    checks.push({ name: "ripgrep", ok: false, error: errorMessage(error) });
  }

  try {
    const shell = await resolveShell(config.shell.defaultExecutable, config.shell.defaultFamily);
    checks.push({ name: "shell", ok: true, value: shell });
  } catch (error) {
    checks.push({ name: "shell", ok: false, error: errorMessage(error) });
  }

  const cloudflared = resolveExecutable(isWindows() ? "cloudflared.exe" : "cloudflared");
  checks.push({
    name: "cloudflared",
    ok: cloudflared !== null,
    value: cloudflared ? { path: cloudflared } : "not found; only required for tunnel --quick"
  });

  let authOk = true;
  let authError: string | undefined;
  try {
    validateSecurityConfig(config);
  } catch (error) {
    authOk = false;
    authError = errorMessage(error);
  }
  checks.push({
    name: "auth",
    ok: authOk,
    value: {
      mode: config.auth.mode,
      subjects: config.auth.subjects.length,
      tokenFile: config.auth.tokenFile || null,
      remoteReady: config.auth.mode !== "none"
    },
    error: authError
  });

  if (config.auth.mode === "oauth" && config.auth.oauth) {
    try {
      const issuer = new URL(config.auth.oauth.issuerUrl);
      const metadataUrl = new URL("/.well-known/oauth-authorization-server", issuer);
      const response = await fetch(metadataUrl, { signal: AbortSignal.timeout(5000) });
      const metadata = response.ok ? await response.json() as Record<string, unknown> : null;
      const valid = Boolean(
        metadata &&
        typeof metadata.authorization_endpoint === "string" &&
        typeof metadata.token_endpoint === "string" &&
        (!config.auth.oauth.allowDynamicRegistration || typeof metadata.registration_endpoint === "string")
      );
      checks.push({
        name: "oauth",
        ok: response.ok && valid,
        value: { metadataUrl, status: response.status },
        error: response.ok && !valid ? "OAuth metadata is missing required endpoints" : undefined
      });
    } catch (error) {
      checks.push({
        name: "oauth",
        ok: false,
        value: config.auth.oauth.issuerUrl,
        error: errorMessage(error)
      });
    }
  }

  const storage = await spoolAndAuditStatus(config);
  checks.push({ name: "storage", ok: storage.ok, value: storage });

  return {
    ok: checks.every((check) => check.ok || check.name === "cloudflared"),
    configPath: config.configPath,
    checks
  };
}
