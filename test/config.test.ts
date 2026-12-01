import { mkdtemp, mkdir, realpath, writeFile } from "node:fs/promises";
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
  });
});
