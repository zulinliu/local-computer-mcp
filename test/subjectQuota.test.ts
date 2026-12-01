import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config/loader.js";
import { ShellManager } from "../src/shell/shellManager.js";

describe("subject quotas", () => {
  it("limits active shell sessions per subject", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-quota-"));
    const workspace = path.join(directory, "workspace");
    await mkdir(workspace);
    const configPath = path.join(directory, "config.jsonc");
    await writeFile(configPath, JSON.stringify({
      roots: [{ name: "work", path: workspace, mode: "rw" }],
      security: { maxActiveShellSessionsPerSubject: 1 }
    }));
    const config = await loadConfig(configPath);
    const manager = new ShellManager(config);
    const first = await manager.start({
      ownerId: "subject",
      cwd: workspace,
      argv: [process.execPath, "-e", "setTimeout(() => {}, 5000)"],
      background: true
    });
    await expect(manager.start({
      ownerId: "subject",
      cwd: workspace,
      argv: [process.execPath, "-e", "setTimeout(() => {}, 5000)"],
      background: true
    })).rejects.toThrow(/Active shell session limit reached for subject/);
    await manager.killSession(first.id, "SIGKILL", "subject");
  });
});
