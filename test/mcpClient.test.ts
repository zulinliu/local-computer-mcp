import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { loadConfig } from "../src/config/loader.js";
import { createManagers, runHttpServer } from "../src/server.js";

const frozenToolNames = [
  "fs_copy",
  "fs_create_directory",
  "fs_delete",
  "fs_edit_blocks",
  "fs_list",
  "fs_move",
  "fs_read_media",
  "fs_read_text",
  "fs_stat",
  "fs_tree",
  "fs_write_file",
  "process_kill",
  "process_list",
  "search_more",
  "search_start",
  "search_stop",
  "shell_kill",
  "shell_list",
  "shell_read",
  "shell_start",
  "shell_write",
  "system_info"
].sort();

describe("real MCP SDK clients", () => {
  let directory: string;
  let workspace: string;

  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-client-"));
    workspace = path.join(directory, "workspace");
    await mkdir(workspace, { recursive: true });
    await writeFile(path.join(workspace, "hello.txt"), "SDK client works", "utf8");
    await writeFile(path.join(directory, "config.jsonc"), JSON.stringify({
      roots: [{ name: "work", path: workspace, mode: "rw" }]
    }));
  });

  afterEach(async () => {
    if (directory) await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it("uses a real stdio client for tools/list and fs_read_text", async () => {
    const projectRoot = path.resolve(import.meta.dirname, "..");
    const client = new Client({ name: "local-computer-mcp-test", version: "0.0.0" }, { capabilities: {} });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [
        path.join(projectRoot, "dist", "cli.js"),
        "stdio",
        "--config",
        path.join(directory, "config.jsonc")
      ]
    });
    await client.connect(transport);
    try {
      const tools = await client.listTools({}, { timeout: 20_000 });
      expect(tools.tools.map((tool) => tool.name).sort()).toEqual(frozenToolNames);
      expect(tools.tools.every((tool) => tool.annotations?.readOnlyHint !== undefined)).toBe(true);
      expect(tools.tools.every((tool) => tool.annotations?.destructiveHint !== undefined)).toBe(true);
      expect(tools.tools.every((tool) => tool.annotations?.openWorldHint !== undefined)).toBe(true);

      const result = await client.callTool({
        name: "fs_read_text",
        arguments: { path: path.join(workspace, "hello.txt") }
      }, undefined, { timeout: 20_000 });
      const structured = result.structuredContent as any;
      expect(structured.ok).toBe(true);
      expect(structured.data.content).toBe("SDK client works");
    } finally {
      await client.close();
      await transport.close();
    }
  });

  it("uses a real Streamable HTTP client for tools/list and fs_read_text", async () => {
    const config = await loadConfig(path.join(directory, "config.jsonc"));
    const server = await runHttpServer(config, createManagers(config), {
      host: "127.0.0.1",
      port: 0
    });
    const client = new Client({ name: "local-computer-mcp-http-test", version: "0.0.0" }, { capabilities: {} });
    const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${server.port}/mcp`));
    await client.connect(transport);
    try {
      const tools = await client.listTools({}, { timeout: 20_000 });
      expect(tools.tools.map((tool) => tool.name).sort()).toEqual(frozenToolNames);
      const result = await client.callTool({
        name: "fs_read_text",
        arguments: { path: path.join(workspace, "hello.txt") }
      }, undefined, { timeout: 20_000 });
      const structured = result.structuredContent as any;
      expect(structured.ok).toBe(true);
      expect(structured.data.content).toBe("SDK client works");
    } finally {
      await client.close();
      await transport.close();
      await server.close();
    }
  });
});
