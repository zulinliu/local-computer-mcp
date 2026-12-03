import { mkdtemp, mkdir, symlink, rm, writeFile, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config/loader.js";
import { resolveAccessPath } from "../src/fs/pathGuard.js";

describe("path guard", () => {
  it("resolves nested non-existent paths to the correct remainder", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-paths-"));
    const workspace = path.join(directory, "workspace");
    await mkdir(workspace, { recursive: true });
    await writeFile(path.join(directory, "config.jsonc"), JSON.stringify({
      roots: [{ name: "work", path: workspace, mode: "rw" }]
    }));
    const config = await loadConfig(path.join(directory, "config.jsonc"));
    const resolved = await resolveAccessPath(config, path.join(workspace, "a", "b", "c", "file.txt"));
    const resolvedWorkspace = await realpath(workspace);
    expect(resolved.exists).toBe(false);
    expect(resolved.realPath).toBe(path.join(resolvedWorkspace, "a", "b", "c", "file.txt"));
  });

  it("supports Unicode and spaces", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-paths-"));
    const root = path.join(directory, "项目 空间", "deeply nested space");
    await mkdir(root, { recursive: true });
    await writeFile(path.join(directory, "config.jsonc"), JSON.stringify({
      roots: [{ name: "work", path: root, mode: "rw" }]
    }));
    const config = await loadConfig(path.join(directory, "config.jsonc"));
    const target = path.join(root, "中文 文件.txt");
    const access = await resolveAccessPath(config, target, { mode: "rw" });
    expect(access.exists).toBe(false);
    expect(access.realPath).toBe(path.join(await realpath(root), "中文 文件.txt"));
    await rm(directory, { recursive: true, force: true });
  });

  it("rejects a symlink target outside root", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-links-"));
    const root = path.join(directory, "root");
    const outside = path.join(directory, "outside");
    await mkdir(root, { recursive: true });
    await mkdir(outside, { recursive: true });
    const secret = path.join(outside, "secret.txt");
    await writeFile(secret, "outside", "utf8");
    const link = path.join(root, "escape.txt");
    await symlink(secret, link);
    await writeFile(path.join(directory, "config.jsonc"), JSON.stringify({
      roots: [{ name: "work", path: root, mode: "rw" }]
    }));
    const config = await loadConfig(path.join(directory, "config.jsonc"));
    await expect(resolveAccessPath(config, link)).rejects.toThrow(/outside allowed root|outside root/);
    await rm(directory, { recursive: true, force: true });
  });

  it("resolves root://name and root://name/path references and blocks traversal", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-rootref-"));
    try {
      const workspace = path.join(directory, "workspace");
      await mkdir(workspace, { recursive: true });
      await writeFile(path.join(directory, "config.jsonc"), JSON.stringify({
        roots: [{ name: "work", path: workspace, mode: "rw" }]
      }));
      const config = await loadConfig(path.join(directory, "config.jsonc"));
      const resolvedRoot = await realpath(workspace);
      const rootOnly = await resolveAccessPath(config, "root://work");
      expect(rootOnly.realPath).toBe(resolvedRoot);
      const nested = await resolveAccessPath(config, "root://work/sub/file.txt");
      expect(nested.realPath).toBe(path.join(resolvedRoot, "sub", "file.txt"));
      const colonForm = await resolveAccessPath(config, "work:/sub/file.txt");
      expect(colonForm.realPath).toBe(path.join(resolvedRoot, "sub", "file.txt"));
      await expect(resolveAccessPath(config, "root://work/../../escape.txt")).rejects.toThrow(/outside allowed root/);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
