import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config/loader.js";
import { ShellManager } from "../src/shell/shellManager.js";

describe("shell process termination and lifecycle", () => {
  it("escalates an ignored SIGTERM to SIGKILL on POSIX", { timeout: 15_000 }, async () => {
    if (process.platform === "win32") return;
    const directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-shell-"));
    try {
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
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("accepts a sandbox race where the container exits before kill without leaking processes", { timeout: 15_000 }, async () => {
    if (process.platform === "win32") return;
    const directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-shell-"));
    let spawnedPid: number | null = null;
    try {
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
      spawnedPid = session.pid;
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
    } finally {
      if (spawnedPid) {
        try { process.kill(-spawnedPid, "SIGKILL"); } catch {}
        try { process.kill(spawnedPid, "SIGKILL"); } catch {}
      }
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("paginates spool output cleanly across outputCallLimitBytes boundaries", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-shell-page-"));
    try {
      const workspace = path.join(directory, "workspace");
      await mkdir(workspace, { recursive: true });
      await writeFile(path.join(directory, "config.jsonc"), JSON.stringify({
        roots: [{ name: "work", path: workspace, mode: "rw" }],
        shell: { outputCallLimitBytes: 256 }
      }));
      const config = await loadConfig(path.join(directory, "config.jsonc"));
      const manager = new ShellManager(config);
      const session = await manager.start({
        ownerId: "tester",
        cwd: workspace,
        argv: [process.execPath, "-e", "let i = 0; const t = setInterval(() => { console.log('line-' + i + '-' + 'x'.repeat(80)); if (++i >= 12) clearInterval(t); }, 15);"]
      });
      let cursor = 0;
      let combined = "";
      let pages = 0;
      while (true) {
        const page = await manager.read(session.id, "tester", cursor, 1000);
        combined += page.events.map((event) => event.text).join("");
        pages += 1;
        if (!page.nextCursor) break;
        cursor = Number(page.nextCursor);
      }
      expect(pages).toBeGreaterThan(1);
      expect(combined).toContain("line-0-");
      expect(combined).toContain("line-11-");
      await expect(manager.read(session.id, "tester", 5, 10)).rejects.toThrow(/record boundary/i);
    } finally {
      await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it("releases quota on spawn error and enforces hardTimeoutMs for background sessions", { timeout: 10_000 }, async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-shell-err-"));
    try {
      const workspace = path.join(directory, "workspace");
      await mkdir(workspace, { recursive: true });
      await writeFile(path.join(directory, "config.jsonc"), JSON.stringify({
        roots: [{ name: "work", path: workspace, mode: "rw" }],
        security: { maxActiveShellSessionsPerSubject: 1 }
      }));
      const config = await loadConfig(path.join(directory, "config.jsonc"));
      const manager = new ShellManager(config);
      const startedAt = Date.now();
      const missing = await manager.start({
        ownerId: "tester",
        cwd: workspace,
        argv: [path.join(workspace, "does-not-exist-executable")]
      });
      expect(Date.now() - startedAt).toBeLessThan(5_000);
      await expect.poll(() => manager.get(missing.id, "tester").status).toBe("error");

      const bg = await manager.start({
        ownerId: "tester",
        cwd: workspace,
        argv: [process.execPath, "-e", "setTimeout(() => {}, 30000)"],
        background: true,
        hardTimeoutMs: 300
      });
      await expect.poll(() => manager.get(bg.id, "tester").status, { timeout: 5_000 }).toBe("timeout");
      await expect.poll(() => manager.get(bg.id, "tester").endedAt, { timeout: 5_000 }).toBeTypeOf("number");
    } finally {
      await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });
});
