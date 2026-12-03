import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { loadConfig } from "../src/config/loader.js";
import { createManagers, runHttpServer } from "../src/server.js";

async function withMcpClient(
  configOverrides: Record<string, unknown>,
  fn: (ctx: { client: Client; workspace: string; directory: string }) => Promise<void>
): Promise<void> {
  const directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-fstools-"));
  const workspace = path.join(directory, "workspace");
  await mkdir(workspace, { recursive: true });
  const configPath = path.join(directory, "config.jsonc");
  await writeFile(configPath, JSON.stringify({
    roots: [{ name: "work", path: workspace, mode: "rw" }],
    ...configOverrides
  }));
  const config = await loadConfig(configPath);
  const server = await runHttpServer(config, createManagers(config), { host: "127.0.0.1", port: 0 });
  const client = new Client({ name: "fstools-test", version: "0.0.0" }, { capabilities: {} });
  const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${server.port}/mcp`));
  await client.connect(transport);
  try {
    await fn({ client, workspace, directory });
  } finally {
    await client.close();
    await transport.close();
    await server.close();
    await rm(directory, { recursive: true, force: true });
  }
}

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<any> {
  const result = await client.callTool({ name, arguments: args });
  return result.structuredContent;
}

describe("filesystem tools P1 regressions", () => {
  it("paginates UTF-8 BOM + Chinese text cleanly and clamps maxBytes to readResponseLimitBytes", async () => {
    await withMcpClient({ fs: { readResponseLimitBytes: 10 } }, async ({ client, workspace }) => {
      const target = path.join(workspace, "bom-zh.txt");
      const text = "你好世界测试文本";
      const bom = Buffer.from([0xef, 0xbb, 0xbf]);
      await writeFile(target, Buffer.concat([bom, Buffer.from(text, "utf8")]));

      let cursor: string | undefined;
      let combined = "";
      let pages = 0;
      while (true) {
        const res = await call(client, "fs_read_text", {
          path: target,
          ...(cursor ? { cursor } : {}),
          maxBytes: 1000 // must be clamped to 10
        });
        expect(res.ok).toBe(true);
        expect(res.data.hasBom).toBe(true);
        expect(Buffer.byteLength(res.data.content, "utf8")).toBeLessThanOrEqual(10);
        combined += res.data.content;
        pages += 1;
        if (!res.nextCursor) break;
        cursor = res.nextCursor;
      }
      expect(pages).toBeGreaterThan(2);
      expect(combined).toBe(text);
    });
  });

  it("blocks self/parent-child fs_copy and fs_move and supports directory overwrite on move", async () => {
    await withMcpClient({}, async ({ client, workspace }) => {
      const dirA = path.join(workspace, "dirA");
      const child = path.join(dirA, "child");
      await mkdir(child, { recursive: true });
      await writeFile(path.join(child, "keep.txt"), "precious", "utf8");

      const selfCopy = await call(client, "fs_copy", { source: dirA, target: dirA, overwrite: true });
      expect(selfCopy.ok).toBe(false);
      expect(selfCopy.error.code).toBe("PATH_INVALID");

      const intoSelf = await call(client, "fs_copy", { source: dirA, target: path.join(dirA, "nested"), overwrite: true });
      expect(intoSelf.ok).toBe(false);
      expect(intoSelf.error.code).toBe("PATH_INVALID");

      const childOverParent = await call(client, "fs_copy", { source: child, target: dirA, overwrite: true });
      expect(childOverParent.ok).toBe(false);
      expect(childOverParent.error.code).toBe("PATH_INVALID");
      expect(await readFile(path.join(child, "keep.txt"), "utf8")).toBe("precious");

      const dirB = path.join(workspace, "dirB");
      await mkdir(dirB, { recursive: true });
      await writeFile(path.join(dirB, "old.txt"), "old", "utf8");
      const moved = await call(client, "fs_move", { source: dirA, target: dirB, overwrite: true });
      expect(moved.ok).toBe(true);
      expect(await readFile(path.join(dirB, "child", "keep.txt"), "utf8")).toBe("precious");
    });
  });

  it("preserves file mode on write/edit and rejects expectedSha256 for missing file", async () => {
    await withMcpClient({}, async ({ client, workspace }) => {
      const missing = path.join(workspace, "missing.txt");
      const badCreate = await call(client, "fs_write_file", {
        path: missing,
        content: "hello",
        expectedSha256: "0".repeat(64)
      });
      expect(badCreate.ok).toBe(false);

      const script = path.join(workspace, "run.sh");
      await writeFile(script, "#!/bin/sh\necho v1\n", "utf8");
      if (process.platform !== "win32") {
        await chmod(script, 0o755);
      }
      const edited = await call(client, "fs_edit_blocks", {
        path: script,
        edits: [{ oldText: "echo v1", newText: "echo v2" }]
      });
      expect(edited.ok).toBe(true);
      if (process.platform !== "win32") {
        expect((await stat(script)).mode & 0o777).toBe(0o755);
      }
      const overwritten = await call(client, "fs_write_file", {
        path: script,
        content: "#!/bin/sh\necho v3\n"
      });
      expect(overwritten.ok).toBe(true);
      if (process.platform !== "win32") {
        expect((await stat(script)).mode & 0o777).toBe(0o755);
      }
    });
  });
});
