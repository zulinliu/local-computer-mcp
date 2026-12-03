import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config/loader.js";
import { buildRipgrepArgs, SearchManager, resolveRipgrep } from "../src/search/searchManager.js";

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

describe("ripgrep argument injection hardening", () => {
  it("separates patterns and paths with -- and binds globs with --glob=", () => {
    const contentArgs = buildRipgrepArgs({
      type: "content",
      pattern: "--pre=/bin/sh",
      isRegex: false,
      ignoreCase: false,
      includeGlobs: ["-f/etc/passwd"],
      excludeGlobs: ["--pre=evil"],
      respectGitignore: true,
      includeHidden: false
    }, "/tmp/work");
    const separatorIndex = contentArgs.indexOf("--");
    expect(separatorIndex).toBeGreaterThan(0);
    expect(contentArgs.slice(separatorIndex)).toEqual(["--", "--pre=/bin/sh", "/tmp/work"]);
    expect(contentArgs).toContain("--glob=-f/etc/passwd");
    expect(contentArgs).toContain("--glob=!--pre=evil");

    const fileArgs = buildRipgrepArgs({
      type: "files",
      pattern: "",
      respectGitignore: true,
      includeHidden: false
    }, "/tmp/work");
    expect(fileArgs.slice(-2)).toEqual(["--", "/tmp/work"]);

    expect(() => buildRipgrepArgs({
      type: "content",
      pattern: "hello",
      includeGlobs: ["bad\0glob"]
    }, "/tmp/work")).toThrow(/single-line string without NUL/);
  });

  it("treats option-like patterns literally without executing --pre commands", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-rg-sec-"));
    tempDirs.push(directory);
    const workspace = path.join(directory, "workspace");
    await mkdir(workspace, { recursive: true });
    const sentinel = path.join(directory, "pwned.txt");
    await writeFile(path.join(workspace, "sample.txt"), "literal --pre=/bin/sh marker\n", "utf8");
    const configPath = path.join(directory, "config.jsonc");
    await writeFile(configPath, JSON.stringify({
      roots: [{ name: "work", path: workspace, mode: "rw" }]
    }));
    const config = await loadConfig(configPath);
    await resolveRipgrep(config);
    const manager = new SearchManager(config);

    const session = await manager.start({
      ownerId: "tester",
      path: workspace,
      type: "content",
      pattern: "--pre=/bin/sh",
      isRegex: false,
      respectGitignore: false
    });
    await expect.poll(() => manager.get(session.id, "tester").status).toBe("completed");
    const page = await manager.read(session.id, "tester");
    expect(existsSync(sentinel)).toBe(false);
    expect(page.results.length).toBeGreaterThanOrEqual(1);
  });

  it("returns files for type=files and respects maxResults and pagination", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-rg-files-"));
    tempDirs.push(directory);
    const workspace = path.join(directory, "workspace");
    await mkdir(workspace, { recursive: true });
    for (let i = 0; i < 5; i += 1) {
      await writeFile(path.join(workspace, `file-${i}.txt`), `content ${i}\n`, "utf8");
    }
    const configPath = path.join(directory, "config.jsonc");
    await writeFile(configPath, JSON.stringify({
      roots: [{ name: "work", path: workspace, mode: "rw" }]
    }));
    const config = await loadConfig(configPath);
    await resolveRipgrep(config);
    const manager = new SearchManager(config);

    const session = await manager.start({
      ownerId: "tester",
      path: workspace,
      type: "files",
      pattern: "",
      maxResults: 3,
      respectGitignore: false
    });
    await expect.poll(() => manager.get(session.id, "tester").status).toBe("completed");
    const page1 = await manager.read(session.id, "tester", 0, 2);
    expect(page1.results).toHaveLength(2);
    expect(page1.nextCursor).not.toBeNull();
    const page2 = await manager.read(session.id, "tester", Number(page1.nextCursor), 2);
    expect(page2.results).toHaveLength(1);
    expect(page2.nextCursor).toBeNull();
    await expect(manager.read(session.id, "tester", 5, 2)).rejects.toThrow(/record boundary/i);
  });
});
