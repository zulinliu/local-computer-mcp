import { spawn, type ChildProcess } from "node:child_process";
import { AppError } from "../utils/errors.js";
import { resolveExecutable, isWindows } from "../utils/fsPaths.js";

export interface QuickTunnelProcess {
  url: string | null;
  child: ChildProcess;
}

export function requireCloudflared(): string {
  const resolved = resolveExecutable(isWindows() ? "cloudflared.exe" : "cloudflared");
  if (!resolved) {
    throw new AppError("CLOUDFLARED_NOT_FOUND", "cloudflared was not found on PATH; install it or add it to PATH");
  }
  return resolved;
}

export async function startQuickTunnel(port: number): Promise<QuickTunnelProcess> {
  const executable = requireCloudflared();
  const child = spawn(executable, ["tunnel", "--url", `http://127.0.0.1:${port}`], {
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true
  });
  let output = "";
  const collect = (chunk: Buffer | string): void => {
    output += chunk.toString("utf8");
    process.stderr.write(chunk.toString("utf8"));
  };
  child.stdout?.on("data", collect);
  child.stderr?.on("data", collect);

  const url = await new Promise<string | null>((resolve) => {
    const timer = setTimeout(() => resolve(null), 20_000);
    const scan = (): void => {
      const match = /https:\/\/[A-Za-z0-9.-]+\.trycloudflare\.com/i.exec(output);
      if (match?.[0]) {
        clearTimeout(timer);
        resolve(match[0]);
      }
    };
    child.stdout?.on("data", scan);
    child.stderr?.on("data", scan);
    child.on("error", () => {
      clearTimeout(timer);
      resolve(null);
    });
    child.on("close", () => {
      clearTimeout(timer);
      resolve(null);
    });
  });

  if (!url) {
    child.kill("SIGTERM");
    throw new AppError("OPERATION_FAILED", "Could not obtain a trycloudflare.com URL from cloudflared");
  }
  return { url, child };
}
