import { existsSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config/loader.js";
import { parseConfig } from "../src/config/schema.js";

describe("config", () => {
  it("applies defaults and validates roots", () => {
    const config = parseConfig({
      roots: [{ name: "work", path: "/tmp/work", mode: "rw" }]
    });
    expect(config.server.name).toBe("local-computer-mcp");
    expect(config.shell.callWaitTimeoutMs).toBe(50_000);
    expect(config.search.defaultMaxResults).toBe(500);
    expect(config.process.allowExternalKill).toBe(false);
  });

  it("rejects duplicate or bad root names", () => {
    expect(() => parseConfig({
      roots: [
        { name: "work", path: "/tmp/a" },
        { name: "work", path: "/tmp/b" }
      ]
    })).toThrow(/Duplicate root name/);
    expect(() => parseConfig({ roots: [{ name: "-bad", path: "/tmp/a" }] })).toThrow();
  });

  it("loads and resolves a temporary config", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-config-"));
    const rootPath = path.join(directory, "workspace");
    await mkdir(rootPath, { recursive: true });
    const configPath = path.join(directory, "config.jsonc");
    await writeFile(configPath, `{
      // JSONC is allowed
      "roots": [{ "name": "work", "path": "./workspace", "mode": "rw" }]
    }`, "utf8");
    const config = await loadConfig(configPath);
    expect(config.roots[0]!.realPath).toBe(await realpath(rootPath));
    await rm(directory, { recursive: true, force: true });
  });

  it("config validate CLI runs full security/root checks without creating state dirs", { timeout: 15_000 }, async () => {
    const execFileAsync = promisify(execFile);
    const cliPath = path.resolve(import.meta.dirname, "..", "dist", "cli.js");
    const directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-cfgval-"));
    try {
      const workspace = path.join(directory, "workspace");
      await mkdir(workspace, { recursive: true });

      const validPath = path.join(directory, "valid.jsonc");
      await writeFile(validPath, JSON.stringify({ roots: [{ name: "work", path: workspace, mode: "rw" }] }), "utf8");
      const { stdout } = await execFileAsync(process.execPath, [cliPath, "config", "validate", "--config", validPath]);
      expect(JSON.parse(stdout).ok).toBe(true);
      expect(existsSync(path.join(directory, "state"))).toBe(false);

      const invalidOAuth = path.join(directory, "invalid-oauth.jsonc");
      await writeFile(invalidOAuth, JSON.stringify({
        roots: [{ name: "work", path: workspace, mode: "rw" }],
        auth: { mode: "oauth" }
      }), "utf8");
      await expect(execFileAsync(process.execPath, [cliPath, "config", "validate", "--config", invalidOAuth])).rejects.toThrow();

      const invalidBearer = path.join(directory, "invalid-bearer.jsonc");
      await writeFile(invalidBearer, JSON.stringify({
        roots: [{ name: "work", path: workspace, mode: "rw" }],
        auth: { mode: "bearer", subjects: [{ id: "no-token" }] }
      }), "utf8");
      await expect(execFileAsync(process.execPath, [cliPath, "config", "validate", "--config", invalidBearer])).rejects.toThrow();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
