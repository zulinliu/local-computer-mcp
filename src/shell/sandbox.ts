import path from "node:path";
import { AppError } from "../utils/errors.js";
import { isWindows, resolveExecutable } from "../utils/fsPaths.js";
import { assertSafeShellEnv } from "./envGuard.js";
import type { AppConfig } from "../config/loader.js";
import type { SandboxMount, SandboxSpec, ShellSpawnSpec } from "../types.js";

export function formatSandboxEnvFile(env: Record<string, string>): string {
  assertSafeShellEnv(env);
  const lines: string[] = [];
  for (const [key, value] of Object.entries(env)) {
    if (/[\r\n]/.test(value)) {
      throw new AppError("COMMAND_POLICY_DENIED", `Sandbox environment variable cannot contain newlines: ${key}`);
    }
    lines.push(`${key}=${value}`);
  }
  return `${lines.join("\n")}\n`;
}

export function buildSandboxSpec(
  config: AppConfig,
  spec: ShellSpawnSpec,
  mounts: SandboxMount[],
  cwd: string,
  sessionId: string,
  env?: Record<string, string>,
  envFilePath?: string
): SandboxSpec {
  const settings = config.sandbox;
  if (!settings.enabled || settings.provider === "none") {
    throw new AppError("CONFIG_INVALID", "Sandbox is not enabled");
  }
  if (!settings.image) throw new AppError("CONFIG_INVALID", "sandbox.image is required when enabled");
  assertSafeShellEnv(env);
  const args = [
    "run",
    "--rm",
    "--pull=never",
    "--init",
    "--interactive",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges",
    "--name",
    `local-computer-mcp-${sessionId}`,
    "--workdir",
    cwd,
    ...(settings.network === "none" ? ["--network", "none"] : []),
    ...(settings.memory ? ["--memory", settings.memory] : []),
    ...["--cpus", String(settings.cpus)],
    ...["--pids-limit", String(settings.pidsLimit)]
  ];
  if (!isWindows() && typeof process.getuid === "function" && typeof process.getgid === "function") {
    args.push("--user", `${process.getuid()}:${process.getgid()}`);
  }
  for (const mount of mounts) {
    const target = path.resolve(mount.containerPath);
    args.push(
      "--volume",
      `${path.resolve(mount.hostPath)}:${target}${mount.readOnly ? ":ro" : ""}`
    );
  }
  if (envFilePath) {
    args.push("--env-file", envFilePath);
  } else {
    for (const [key, value] of Object.entries(env ?? {})) {
      args.push("--env", `${key}=${value}`);
    }
  }
  args.push(...settings.extraArgs);
  args.push(settings.image);
  args.push(spec.selection.executable);
  args.push(...spec.args);
  const resolvedProvider = resolveExecutable(settings.provider) ?? settings.provider;
  return {
    provider: settings.provider,
    executable: resolvedProvider,
    args,
    containerName: `local-computer-mcp-${sessionId}`
  };
}
