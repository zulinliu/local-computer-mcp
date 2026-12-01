import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config/loader.js";
import { ShellManager } from "../src/shell/shellManager.js";

describe("shell process termination", () => {
  it("escalates an ignored SIGTERM to SIGKILL on POSIX", { timeout: 15_000 }, async () => {
    if (process.platform === "win32") return;
    const directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-shell-"));
    const workspace = path.join(directory, "workspace");
    await mkdir(workspace, { recursive: true });
    await writeFile(path.join(directory, "config.jsonc"), JSON.stringify({
      roots: [{ name: "work", path: workspace, mode: "rw" }]
    }));
    const config = await loadConfig(path.join(directory, "config.jsonc"));
    const manager = new ShellManager(config);
    const session = await manager.start({
      ownerId: "tester",
      cwd: workspace,
      command: "trap '' TERM; while :; do sleep 1; done",
      background: true
    });
    const started = Date.now();
    await manager.killSession(session.id, "SIGTERM", "tester");
    const duration = Date.now() - started;
    expect(duration).toBeLessThan(config.shell.killGraceMs + 2000);
    expect(manager.get(session.id, "tester").status).not.toBe("running");
  });

  it("accepts a sandbox race where the container exits before kill", { timeout: 15_000 }, async () => {
    if (process.platform === "win32") return;
    const directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-shell-"));
    const workspace = path.join(directory, "workspace");
    await mkdir(workspace, { recursive: true });
    await writeFile(path.join(directory, "config.jsonc"), JSON.stringify({
      roots: [{ name: "work", path: workspace, mode: "rw" }]
    }));
    const config = await loadConfig(path.join(directory, "config.jsonc"));
    const manager = new ShellManager(config);
    const session = await manager.start({
      ownerId: "tester",
      cwd: workspace,
      command: "while :; do sleep 1; done",
      background: true
    });
    const internal = (manager as unknown as {
      internal: (sessionId: string, ownerId: string) => {
        sandbox?: unknown;
        child?: import("node:child_process").ChildProcess;
      };
    }).internal(session.id, "tester");
    internal.sandbox = { provider: "docker", executable: "docker", args: [], containerName: "test-container" };
    (manager as unknown as { runHelper: () => Promise<string> }).runHelper = async () => {
      internal.child?.emit("close", 0, null);
      throw new Error("Error response from daemon: No such container: test-container");
    };

    const result = await manager.killSession(session.id, "SIGTERM", "tester");
    expect(result.status).toBe("completed");
  });
});
