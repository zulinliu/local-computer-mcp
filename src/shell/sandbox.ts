import path from "node:path";
import { AppError } from "../utils/errors.js";
import { isWindows } from "../utils/fsPaths.js";
import type { AppConfig } from "../config/loader.js";
import type { SandboxMount, SandboxSpec, ShellSpawnSpec } from "../types.js";

export function buildSandboxSpec(
  config: AppConfig,
  spec: ShellSpawnSpec,
  mounts: SandboxMount[],
  cwd: string,
  sessionId: string,
  env?: Record<string, string>
): SandboxSpec {
  const settings = config.sandbox;
  if (!settings.enabled || settings.provider === "none") {
    throw new AppError("CONFIG_INVALID", "Sandbox is not enabled");
  }
  if (!settings.image) throw new AppError("CONFIG_INVALID", "sandbox.image is required when enabled");
  const args = [
    "run",
    "--rm",
    "--pull=never",
    "--init",
    "--interactive",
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
  for (const [key, value] of Object.entries(env ?? {})) {
    args.push("--env", `${key}=${value}`);
  }
  args.push(...settings.extraArgs);
  args.push(settings.image);
  args.push(spec.selection.executable);
  args.push(...spec.args);
  return {
    provider: settings.provider,
    executable: settings.provider,
    args,
    containerName: `local-computer-mcp-${sessionId}`
  };
}
