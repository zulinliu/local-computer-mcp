import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config/loader.js";
import { createManagers, runHttpServer } from "../src/server.js";

let directory: string;
let closeServer: () => Promise<void>;
let serverUrl: string;

interface HttpResult {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

async function request(pathname: string, method: string, headers: Record<string, string> = {}, body?: unknown): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const url = new URL(pathname, serverUrl);
    const request_ = http.request(url, {
      method,
      headers: {
        accept: "application/json, text/event-stream",
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...headers
      }
    }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () => resolve({
        status: response.statusCode ?? 0,
        headers: response.headers,
        body: Buffer.concat(chunks).toString("utf8")
      }));
    });
    request_.on("error", reject);
    if (body !== undefined) request_.end(JSON.stringify(body));
    else request_.end();
  });
}

function jsonFromResult(result: HttpResult): any {
  if (result.headers["content-type"]?.includes("application/json")) return JSON.parse(result.body);
  const dataLine = result.body.split(/\r?\n/).find((line) => line.startsWith("data:"));
  if (!dataLine) throw new Error(`No JSON or SSE data in response: ${result.body}`);
  return JSON.parse(dataLine.replace(/^data:\s*/, ""));
}

async function rpc(sessionId: string | undefined, id: number, method: string, params: unknown = {}): Promise<any> {
  const headers: Record<string, string> = {};
  if (sessionId) headers["mcp-session-id"] = sessionId;
  const result = await request("/mcp", "POST", headers, {
    jsonrpc: "2.0",
    id,
    method,
    params
  });
  if (method === "notifications/initialized") expect([200, 202]).toContain(result.status);
  else expect(result.status).toBe(200);
  return jsonFromResult(result);
}

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-http-"));
  const workspace = path.join(directory, "workspace");
  await mkdir(workspace, { recursive: true });
  await writeFile(path.join(workspace, "hello.txt"), "remote http works", "utf8");
  await writeFile(path.join(directory, "config.jsonc"), JSON.stringify({
    roots: [{ name: "work", path: workspace, mode: "rw" }],
    http: { allowedHosts: ["mcp.example.com"] }
  }));
  const config = await loadConfig(path.join(directory, "config.jsonc"));
  const server = await runHttpServer(config, createManagers(config), { host: "127.0.0.1", port: 0 });
  closeServer = server.close;
  serverUrl = `http://127.0.0.1:${server.port}`;
});

afterEach(async () => {
  await closeServer?.();
  if (directory) await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("Streamable HTTP transport", () => {
  it("reports health, initializes a session, lists tools, and reads a file", async () => {
    const health = await request("/healthz", "GET");
    expect(health.status).toBe(200);
    expect(JSON.parse(health.body)).toEqual({ ok: true });

    const initialize = await request("/mcp", "POST", {}, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "vitest-http", version: "0.0.0" }
      }
    });
    expect(initialize.status).toBe(200);
    const sessionId = initialize.headers["mcp-session-id"];
    expect(typeof sessionId).toBe("string");
    const sessionKey = Array.isArray(sessionId) ? sessionId[0] : sessionId;

    const initialized = await rpc(sessionKey, 2, "notifications/initialized");
    void initialized;
    const toolList = await rpc(sessionKey, 3, "tools/list");
    const names = toolList.result.tools.map((tool: any) => tool.name);
    expect(names).toEqual(expect.arrayContaining(["fs_list", "fs_read_text", "shell_start"]));

    const call = await rpc(sessionKey, 4, "tools/call", {
      name: "fs_read_text",
      arguments: { path: path.join(directory, "workspace", "hello.txt") }
    });
    expect(call.result.structuredContent.ok).toBe(true);
    expect(call.result.structuredContent.data.content).toBe("remote http works");

    const shellStart = await rpc(sessionKey, 5, "tools/call", {
      name: "shell_start",
      arguments: {
        cwd: path.join(directory, "workspace"),
        argv: [process.execPath, "-e", "process.stdout.write('remote shell works')"]
      }
    });
    expect(shellStart.result.structuredContent.ok).toBe(true);
    const shellSessionId = shellStart.result.structuredContent.sessionId as string;
    const shellRead = await rpc(sessionKey, 6, "tools/call", {
      name: "shell_read",
      arguments: { sessionId: shellSessionId }
    });
    expect(shellRead.result.structuredContent.ok).toBe(true);
    expect(shellRead.result.structuredContent.data.events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ stream: "stdout", text: "remote shell works" })
      ])
    );
  });

  it("rejects a request with an unknown session", async () => {
    const result = await request("/mcp", "POST", { "mcp-session-id": "unknown" }, {
      jsonrpc: "2.0",
      id: 99,
      method: "tools/list",
      params: {}
    });
    expect(result.status).toBe(400);
  });

  it("enforces http.allowedHosts and accepts JSON bodies larger than 100 KiB", async () => {
    const blocked = await request("/healthz", "GET", { host: "evil.example.com" });
    expect(blocked.status).toBe(403);

    const allowed = await request("/healthz", "GET", { host: "mcp.example.com" });
    expect(allowed.status).toBe(200);

    const init = await request("/mcp", "POST", { host: "mcp.example.com" }, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "large-body-test", version: "0.0.0" }
      }
    });
    expect(init.status).toBe(200);
    const sessionId = Array.isArray(init.headers["mcp-session-id"]) ? init.headers["mcp-session-id"][0]! : init.headers["mcp-session-id"]!;
    await rpc(sessionId, 2, "notifications/initialized");

    const largeContent = "a".repeat(250 * 1024);
    const writeRes = await rpc(sessionId, 3, "tools/call", {
      name: "fs_write_file",
      arguments: { path: path.join(directory, "workspace", "large.txt"), content: largeContent }
    });
    expect(writeRes.result.structuredContent.ok).toBe(true);
    expect(writeRes.result.structuredContent.data.bytes).toBe(250 * 1024);
  });
});
