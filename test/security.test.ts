import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { loadConfig } from "../src/config/loader.js";
import { createManagers, runHttpServer } from "../src/server.js";

let directory: string;
let closeServer: (() => Promise<void>) | undefined;
let serverUrl: string;

interface HttpResult {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

async function request(
  pathname: string,
  method: string,
  headers: Record<string, string> = {},
  body?: unknown
): Promise<HttpResult> {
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
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => resolve({
        status: response.statusCode ?? 0,
        headers: response.headers,
        body: Buffer.concat(chunks).toString("utf8")
      }));
    });
    request_.on("error", reject);
    request_.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

function jsonResult(result: HttpResult): any {
  if (result.headers["content-type"]?.includes("application/json")) return JSON.parse(result.body);
  const line = result.body.split(/\r?\n/).find((item) => item.startsWith("data:"));
  if (!line) throw new Error(`No JSON response: ${result.body}`);
  return JSON.parse(line.replace(/^data:\s*/, ""));
}

async function rpc(sessionId: string | undefined, id: number, method: string, params: unknown, token = "limited-token-16"): Promise<any> {
  const result = await request("/mcp", "POST", {
    ...(sessionId ? { "mcp-session-id": sessionId } : {}),
    authorization: `Bearer ${token}`
  }, {
    jsonrpc: "2.0",
    id,
    method,
    params
  });
  if (method !== "notifications/initialized") expect(result.status).toBe(200);
  return jsonResult(result);
}

async function startServer(configPath: string): Promise<void> {
  const config = await loadConfig(configPath);
  const server = await runHttpServer(config, createManagers(config), { host: "127.0.0.1", port: 0 });
  closeServer = server.close;
  serverUrl = `http://127.0.0.1:${server.port}`;
}

async function initializeSession(token: string): Promise<string> {
  const initialize = await request("/mcp", "POST", { authorization: `Bearer ${token}` }, {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "security-test", version: "0.0.0" }
    }
  });
  expect(initialize.status).toBe(200);
  const header = initialize.headers["mcp-session-id"];
  const sessionId = Array.isArray(header) ? header[0]! : header!;
  await rpc(sessionId, 2, "notifications/initialized", {}, token);
  return sessionId;
}

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-security-"));
  closeServer = undefined;
});

afterEach(async () => {
  await closeServer?.();
  if (directory) await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("MCP HTTP security", () => {
  it("requires local command approval before shell_start", async () => {
    const workspace = path.join(directory, "workspace");
    await mkdir(workspace);
    const command = "printf approved";
    const digest = createHash("sha256")
      .update(JSON.stringify({ command, cwd: workspace, env: {} }), "utf8")
      .digest("hex");
    await writeFile(path.join(directory, "approvals.json"), JSON.stringify([
      { subjectId: "limited", commandDigest: digest, approvedAt: new Date().toISOString() }
    ]));
    const configPath = path.join(directory, "config.jsonc");
    await writeFile(configPath, JSON.stringify({
      roots: [{ name: "work", path: workspace, mode: "rw" }],
      auth: {
        mode: "bearer",
        subjects: [{ id: "limited", token: "limited-token-16", scopes: ["shell:run"] }]
      },
      security: {
        commandApproval: { enabled: true }
      }
    }));
    await startServer(configPath);
    const sessionId = await initializeSession("limited-token-16");
    const approved = await rpc(sessionId, 3, "tools/call", {
      name: "shell_start",
      arguments: { cwd: workspace, command }
    });
    expect(approved.result.structuredContent.ok).toBe(true);
    const unapproved = await rpc(sessionId, 4, "tools/call", {
      name: "shell_start",
      arguments: { cwd: workspace, command: "printf denied" }
    });
    expect(unapproved.result.structuredContent.error.code).toBe("APPROVAL_REQUIRED");
  });

  it("binds argv approval records to argv boundaries", async () => {
    const workspace = path.join(directory, "workspace");
    await mkdir(workspace);
    const argv = ["node", "-e", "process.stdout.write('approved')"];
    const digest = createHash("sha256")
      .update(JSON.stringify({ argv, cwd: workspace, env: {} }), "utf8")
      .digest("hex");
    await writeFile(path.join(directory, "approvals.json"), JSON.stringify([
      { subjectId: "limited", commandDigest: digest, approvedAt: new Date().toISOString() }
    ]));
    const configPath = path.join(directory, "config.jsonc");
    await writeFile(configPath, JSON.stringify({
      roots: [{ name: "work", path: workspace, mode: "rw" }],
      auth: {
        mode: "bearer",
        subjects: [{ id: "limited", token: "limited-token-16", scopes: ["shell:run"] }]
      },
      security: { commandApproval: { enabled: true } }
    }));
    await startServer(configPath);
    const sessionId = await initializeSession("limited-token-16");
    const approved = await rpc(sessionId, 3, "tools/call", {
      name: "shell_start",
      arguments: { cwd: workspace, argv }
    });
    expect(approved.result.structuredContent.ok).toBe(true);
    const collision = await rpc(sessionId, 4, "tools/call", {
      name: "shell_start",
      arguments: { cwd: workspace, argv: ["node -e process.stdout.write('approved')"] }
    });
    expect(collision.result.structuredContent.error.code).toBe("APPROVAL_REQUIRED");
  });

  it("requires and validates bearer tokens before MCP sessions", async () => {
    const workspace = path.join(directory, "workspace");
    await mkdir(workspace);
    const configPath = path.join(directory, "config.jsonc");
    await writeFile(configPath, JSON.stringify({
      roots: [{ name: "work", path: workspace, mode: "rw" }],
      auth: {
        mode: "bearer",
        subjects: [
          { id: "limited", token: "limited-token-16", scopes: ["fs:read"] },
          { id: "other", token: "other-token-12345", scopes: ["fs:read"] }
        ]
      }
    }));
    await startServer(configPath);

    const health = await request("/healthz", "GET");
    expect(health.status).toBe(200);
    const denied = await request("/mcp", "POST", {}, {
      jsonrpc: "2.0", id: 1, method: "initialize", params: {}
    });
    expect(denied.status).toBe(401);
    const invalid = await request("/mcp", "POST", { authorization: "Bearer invalid-token-123" }, {
      jsonrpc: "2.0", id: 1, method: "initialize", params: {}
    });
    expect(invalid.status).toBe(401);
    const sessionId = await initializeSession("limited-token-16");
    const result = await rpc(sessionId, 3, "tools/call", {
      name: "fs_list",
      arguments: { path: workspace }
    });
    expect(result.result.structuredContent.ok).toBe(true);

    const otherSessionId = await initializeSession("other-token-12345");
    const sessionReuse = await request("/mcp", "POST", {
      "mcp-session-id": sessionId,
      authorization: "Bearer other-token-12345"
    }, {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "fs_list", arguments: { path: workspace } }
    });
    expect(sessionReuse.status).toBe(401);
    void otherSessionId;
  });

  it("isolates search sessions and verifies Cloudflare Access JWTs", async () => {
    const workspace = path.join(directory, "workspace");
    await mkdir(workspace);
    await writeFile(path.join(workspace, "target.txt"), "search works", "utf8");
    const configPath = path.join(directory, "config.jsonc");
    await writeFile(configPath, JSON.stringify({
      roots: [{ name: "work", path: workspace, mode: "rw" }],
      auth: {
        mode: "bearer",
        subjects: [
          { id: "owner", token: "owner-token-123456", scopes: ["search:run"] },
          { id: "other", token: "other-token-12345", scopes: ["search:run"] }
        ]
      }
    }));
    await startServer(configPath);
    const ownerSession = await initializeSession("owner-token-123456");
    const search = await rpc(ownerSession, 3, "tools/call", {
      name: "search_start",
      arguments: { path: workspace, type: "content", pattern: "search works" }
    }, "owner-token-123456");
    const searchId = search.result.structuredContent.sessionId as string;
    expect(search.result.structuredContent.ok).toBe(true);
    const otherSession = await initializeSession("other-token-12345");
    const stolenRead = await rpc(otherSession, 4, "tools/call", {
      name: "search_more",
      arguments: { sessionId: searchId }
    }, "other-token-12345");
    expect(stolenRead.result.structuredContent.error.code).toBe("SEARCH_SESSION_NOT_FOUND");
    await rpc(ownerSession, 5, "tools/call", {
      name: "search_stop",
      arguments: { sessionId: searchId }
    }, "owner-token-123456");
    await closeServer?.();
    closeServer = undefined;

    const { privateKey, publicKey } = await generateKeyPair("RS256", { extractable: true });
    const jwk = await exportJWK(publicKey);
    const jwks = http.createServer((_request, response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ keys: [{ ...jwk, alg: "RS256", kid: "test-key" }] }));
    });
    jwks.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => jwks.once("listening", resolve));
    const jwksPort = (jwks.address() as import("node:net").AddressInfo).port;
    const cloudflareIssuer = `http://127.0.0.1:${jwksPort}`;
    const token = await new SignJWT({ email: "user@example.com" })
      .setProtectedHeader({ alg: "RS256", kid: "test-key" })
      .setIssuedAt()
      .setExpirationTime("5 minutes")
      .setIssuer(cloudflareIssuer)
      .setAudience("test-audience")
      .sign(privateKey);
    const accessConfigPath = path.join(directory, "access-config.jsonc");
    await writeFile(accessConfigPath, JSON.stringify({
      roots: [{ name: "work", path: workspace, mode: "rw" }],
      auth: {
        mode: "cloudflare-access",
        subjects: [{ id: "user@example.com", scopes: ["fs:read"], roots: ["work"] }],
        cloudflareAccess: {
          issuer: cloudflareIssuer,
          audience: "test-audience",
          jwksUri: `${cloudflareIssuer}/jwks.json`
        }
      }
    }));
    const config = await loadConfig(accessConfigPath);
    const server = await runHttpServer(config, createManagers(config), { host: "127.0.0.1", port: 0 });
    closeServer = server.close;
    serverUrl = `http://127.0.0.1:${server.port}`;
    const initialize = await request("/mcp", "POST", { "cf-access-jwt-assertion": token }, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "access-test", version: "0.0.0" }
      }
    });
    expect(initialize.status).toBe(200);
    jwks.close();
  });

  it("enforces scope, root subset, rate, and command policy", async () => {
    const one = path.join(directory, "one");
    const two = path.join(directory, "two");
    await mkdir(one);
    await mkdir(two);
    await writeFile(path.join(one, "allowed.txt"), "allowed", "utf8");
    await writeFile(path.join(two, "forbidden.txt"), "forbidden", "utf8");
    const configPath = path.join(directory, "config.jsonc");
    await writeFile(configPath, JSON.stringify({
      roots: [
        { name: "one", path: one, mode: "rw" },
        { name: "two", path: two, mode: "rw" }
      ],
      auth: {
        mode: "bearer",
        subjects: [{ id: "limited", token: "limited-token-16", roots: ["one"] }]
      },
      security: {
        defaultScopes: ["fs:read", "fs:write", "shell:run"],
        rateLimit: { windowMs: 60_000, maxRequests: 1 },
        commandPolicy: { denyPatterns: ["(^|\\s)rm\\s"] }
      }
    }));
    await startServer(configPath);
    const sessionId = await initializeSession("limited-token-16");

    const allowed = await rpc(sessionId, 4, "tools/call", {
      name: "fs_read_text",
      arguments: { path: path.join(one, "allowed.txt") }
    });
    expect(allowed.result.structuredContent.data.content).toBe("allowed");

    const rateLimited = await rpc(sessionId, 5, "tools/call", {
      name: "fs_read_text",
      arguments: { path: path.join(two, "forbidden.txt") }
    });
    expect(rateLimited.result.structuredContent.error.code).toBe("RATE_LIMIT_EXCEEDED");

    const policyPath = path.join(directory, "policy-config.jsonc");
    await writeFile(policyPath, JSON.stringify({
      roots: [
        { name: "one", path: one, mode: "rw" },
        { name: "two", path: two, mode: "rw" }
      ],
      auth: {
        mode: "bearer",
        subjects: [{ id: "limited", token: "limited-token-16", roots: ["one"] }]
      },
      security: {
        defaultScopes: ["fs:read", "fs:write", "shell:run"],
        rateLimit: { maxRequests: 100 },
        commandPolicy: { denyPatterns: ["(^|\\s)rm\\s"] }
      }
    }));
    await closeServer?.();
    closeServer = undefined;
    await startServer(policyPath);
    const policySession = await initializeSession("limited-token-16");
    const outside = await rpc(policySession, 3, "tools/call", {
      name: "fs_read_text",
      arguments: { path: path.join(two, "forbidden.txt") }
    });
    expect(outside.result.structuredContent.error.code).toBe("PATH_OUTSIDE_ROOT");

    const deniedCommand = await rpc(policySession, 4, "tools/call", {
      name: "shell_start",
      arguments: { cwd: one, command: "rm -rf /tmp/example" }
    });
    expect(deniedCommand.result.structuredContent.error.code).toBe("COMMAND_POLICY_DENIED");

    const noWrite = await rpc(policySession, 5, "tools/call", {
      name: "process_list",
      arguments: {}
    });
    expect(noWrite.result.structuredContent.error.code).toBe("TOOL_SCOPE_DENIED");
  });

  it("isolates shell sessions by subject", async () => {
    const workspace = path.join(directory, "workspace");
    await mkdir(workspace);
    const configPath = path.join(directory, "config.jsonc");
    await writeFile(configPath, JSON.stringify({
      roots: [{ name: "work", path: workspace, mode: "rw" }],
      auth: {
        mode: "bearer",
        subjects: [
          { id: "owner", token: "owner-token-123456", scopes: ["shell:run"] },
          { id: "other", token: "other-token-12345", scopes: ["shell:run"] }
        ]
      }
    }));
    await startServer(configPath);
    const ownerSession = await initializeSession("owner-token-123456");
    const started = await rpc(ownerSession, 3, "tools/call", {
      name: "shell_start",
      arguments: {
        cwd: workspace,
        argv: [process.execPath, "-e", "process.stdout.write('owned')"],
        background: true
      }
    }, "owner-token-123456");
    const shellId = started.result.structuredContent.sessionId as string;
    expect(started.result.structuredContent.ok).toBe(true);

    const otherSession = await initializeSession("other-token-12345");
    const listed = await rpc(otherSession, 4, "tools/call", {
      name: "shell_list",
      arguments: {}
    }, "other-token-12345");
    expect(listed.result.structuredContent.data).toEqual([]);
    const read = await rpc(otherSession, 5, "tools/call", {
      name: "shell_read",
      arguments: { sessionId: shellId }
    }, "other-token-12345");
    expect(read.result.structuredContent.error.code).toBe("SHELL_SESSION_NOT_FOUND");
    await rpc(ownerSession, 6, "tools/call", {
      name: "shell_kill",
      arguments: { sessionId: shellId }
    }, "owner-token-123456");
  });
});
