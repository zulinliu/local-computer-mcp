import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config/loader.js";
import { SearchManager } from "../src/search/searchManager.js";
import { resolveRipgrep, type SearchSession } from "../src/search/searchManager.js";
import { ShellManager } from "../src/shell/shellManager.js";

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

describe("subject quotas", () => {
  it("limits active shell sessions per subject", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-quota-"));
    tempDirs.push(directory);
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

  it("limits concurrent shell starts per subject", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-quota-race-"));
    tempDirs.push(directory);
    const workspace = path.join(directory, "workspace");
    await mkdir(workspace);
    const configPath = path.join(directory, "config.jsonc");
    await writeFile(configPath, JSON.stringify({
      roots: [{ name: "work", path: workspace, mode: "rw" }],
      security: { maxActiveShellSessionsPerSubject: 1 }
    }));
    const config = await loadConfig(configPath);
    const manager = new ShellManager(config);
    const start = () => manager.start({
      ownerId: "subject",
      cwd: workspace,
      argv: [process.execPath, "-e", "setTimeout(() => {}, 5000)"],
      background: true
    });
    const [first, second] = await Promise.allSettled([start(), start()]);
    expect(first.status).toBe("fulfilled");
    expect(second.status).toBe("rejected");
    await manager.killSession((first as PromiseFulfilledResult<Awaited<ReturnType<ShellManager["start"]>>>).value.id, "SIGKILL", "subject");
  });

  it("reserves global shell limits concurrently", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-global-quota-"));
    tempDirs.push(directory);
    const workspace = path.join(directory, "workspace");
    await mkdir(workspace);
    const configPath = path.join(directory, "config.jsonc");
    await writeFile(configPath, JSON.stringify({
      roots: [{ name: "work", path: workspace, mode: "rw" }],
      shell: { maxActiveSessions: 1 }
    }));
    const config = await loadConfig(configPath);
    const manager = new ShellManager(config);
    const start = (ownerId: string) => manager.start({
      ownerId,
      cwd: workspace,
      argv: [process.execPath, "-e", "setTimeout(() => {}, 5000)"],
      background: true
    });
    const results = await Promise.allSettled([start("one"), start("two")]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const first = results[0] as PromiseFulfilledResult<Awaited<ReturnType<ShellManager["start"]>>>;
    if (first.status === "fulfilled") await manager.killSession(first.value.id, "SIGKILL", "one");
    const second = results[1] as PromiseFulfilledResult<Awaited<ReturnType<ShellManager["start"]>>>;
    if (second.status === "fulfilled") await manager.killSession(second.value.id, "SIGKILL", "two");
  });

  it("releases search quotas when sessions complete", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-search-quota-"));
    tempDirs.push(directory);
    const workspace = path.join(directory, "workspace");
    await mkdir(workspace);
    await writeFile(path.join(workspace, "sample.txt"), "subject quota marker\n");
    const configPath = path.join(directory, "config.jsonc");
    await writeFile(configPath, JSON.stringify({
      roots: [{ name: "work", path: workspace, mode: "rw" }],
      security: { maxActiveSearchSessionsPerSubject: 1 }
    }));
    const config = await loadConfig(configPath);
    await resolveRipgrep(config);
    const manager = new SearchManager(config);
    const start = () => manager.start({
      ownerId: "subject",
      path: workspace,
      type: "content",
      pattern: "subject quota marker"
    });
    const first = await start();
    await expect(start()).rejects.toThrow(/Active search session limit reached for subject/);
    manager.stop(first.id, "subject");
    await expect.poll(() => manager.get(first.id, "subject").status).toBe("stopped");
    let second: SearchSession | undefined;
    await expect.poll(async () => {
      try {
        second = await start();
        return true;
      } catch {
        return false;
      }
    }).toBe(true);
    expect(second?.ownerId).toBe("subject");
  });
});
