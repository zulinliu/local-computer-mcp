import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import path from "node:path";
import readline from "node:readline";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

let directory: string;
let child: ReturnType<typeof spawn>;

function send(message: unknown): void {
  child.stdin!.write(`${JSON.stringify(message)}\n`);
}

async function waitForResponse(id: number, timeoutMs = 20_000): Promise<any> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for response ${id}`)), timeoutMs);
    const interface_ = readline.createInterface({ input: child.stdout! });
    interface_.on("line", (line) => {
      try {
        const message = JSON.parse(line);
        if (message.id === id) {
          clearTimeout(timer);
          interface_.close();
          resolve(message);
          return;
        }
      } catch {
        // Server stdout is MCP-only; any malformed line is a test failure.
      }
    });
  });
}

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-smoke-"));
  const workspace = path.join(directory, "workspace");
  await mkdir(workspace, { recursive: true });
  await writeFile(path.join(workspace, "hello.txt"), "hello local computer", "utf8");
  await writeFile(path.join(directory, "config.jsonc"), JSON.stringify({
    roots: [{ name: "work", path: workspace, mode: "rw" }]
  }));
  const projectRoot = path.resolve(import.meta.dirname, "..");
  child = spawn(process.execPath, [path.join(projectRoot, "dist", "cli.js"), "stdio", "--config", path.join(directory, "config.jsonc")], {
    stdio: ["pipe", "pipe", "pipe"]
  });
});

afterEach(async () => {
  if (child && child.exitCode === null) {
    const target = child;
    target.kill("SIGTERM");
    await Promise.race([
      new Promise<void>((resolve) => target.once("close", () => resolve())),
      new Promise<void>((resolve) => setTimeout(resolve, 2000))
    ]);
  }
  if (directory) await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("stdio MCP smoke", () => {
  it("lists tools and reads an allowed file", { timeout: 30_000 }, async () => {
    send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "vitest-smoke", version: "0.0.0" }
      }
    });
    const list = await waitForResponse(1);
    void list;
    send({ jsonrpc: "2.0", method: "notifications/initialized", params: {} });

    send({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/list",
      params: {}
    });
    const toolList = await waitForResponse(2);
    const names = toolList.result.tools.map((tool: any) => tool.name);

    send({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "fs_read_text",
        arguments: { path: path.join(directory, "workspace", "hello.txt") }
      }
    });
    const response = await waitForResponse(3);
    expect(response.result.structuredContent.ok).toBe(true);
    expect(response.result.structuredContent.data.content).toBe("hello local computer");
  });
});
