import { mkdtemp, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import pkceChallenge from "pkce-challenge";
import { loadConfig } from "../src/config/loader.js";
import { parseConfig } from "../src/config/schema.js";
import { LocalClientsStore, LocalOAuthProvider, normalizeScopes } from "../src/security/oauthProvider.js";
import { createManagers, runHttpServer } from "../src/server.js";
import type { Response } from "express";

function oauthConfiguration(directory: string): Record<string, unknown> {
  return {
    issuerUrl: "https://mcp.example.test",
    allowedRedirectUris: ["https://client.example.test/callback"],
    defaultScopes: ["fs:read", "search:run"],
    defaultRoots: ["work"],
    clientStoreFile: path.join(directory, "oauth-clients.json"),
    tokenStoreFile: path.join(directory, "oauth-tokens.json")
  };
}

async function temporaryProject(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-oauth-"));
  const workspace = path.join(directory, "workspace");
  await mkdir(workspace, { recursive: true });
  await writeFile(path.join(workspace, "hello.txt"), "oauth works", "utf8");
  return directory;
}

async function loadOAuthConfig(directory: string, subjects: unknown[] = []): Promise<Awaited<ReturnType<typeof loadConfig>>> {
  const configPath = path.join(directory, "config.jsonc");
  await writeFile(configPath, JSON.stringify({
    roots: [{ name: "work", path: path.join(directory, "workspace") }],
    auth: {
      mode: "oauth",
      oauth: oauthConfiguration(directory),
      subjects
    }
  }), "utf8");
  return await loadConfig(configPath);
}

interface HttpResult {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

function request(
  url: string,
  method: string,
  headers: Record<string, string> = {},
  body?: unknown
): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const request_ = http.request(target, {
      method,
      headers: {
        accept: "application/json, text/event-stream",
        ...(body instanceof URLSearchParams
          ? { "content-type": "application/x-www-form-urlencoded" }
          : body !== undefined
            ? { "content-type": "application/json" }
            : {}),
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
    if (body instanceof URLSearchParams) request_.end(body.toString());
    else if (body !== undefined) request_.end(JSON.stringify(body));
    else request_.end();
  });
}

function jsonResponse(result: HttpResult): any {
  if (result.headers["content-type"]?.includes("application/json")) return JSON.parse(result.body);
  const dataLine = result.body.split(/\r?\n/).find((line) => line.startsWith("data:"));
  if (!dataLine) throw new Error(`No JSON or SSE response: ${result.body}`);
  return JSON.parse(dataLine.replace(/^data:\s*/, ""));
}

function fakeResponse(query: Record<string, string> = {}): { response: Response; redirects: URL[]; body: string } {
  const redirects: URL[] = [];
  let body = "";
  const response = {
    req: { query },
    redirect: (_status: number, target: string) => redirects.push(new URL(target)),
    status: () => response,
    type: () => response,
    send: (value: string) => { body = value; return response; }
  };
  return { response: response as unknown as Response, redirects, get body() { return body; } };
}

describe("OAuth configuration", () => {
  it("applies OAuth defaults", () => {
    const config = parseConfig({
      roots: [{ name: "work", path: "/tmp/work" }],
      auth: {
        mode: "oauth",
        oauth: {
          issuerUrl: "https://mcp.example.test",
          allowedRedirectUris: ["https://client.example.test/callback"]
        }
      }
    });
    expect(config.auth.oauth?.accessTokenTtlSeconds).toBe(3600);
    expect(config.auth.oauth?.refreshTokenTtlSeconds).toBe(604800);
    expect(config.auth.oauth?.clientStoreFile).toBe("./oauth-clients.json");
  });

  it("rejects OAuth configuration without auth.oauth", async () => {
    const directory = await temporaryProject();
    const configPath = path.join(directory, "config.jsonc");
    await writeFile(configPath, JSON.stringify({
      roots: [{ name: "work", path: path.join(directory, "workspace") }],
      auth: { mode: "oauth" }
    }), "utf8");
    await expect(loadConfig(configPath)).rejects.toThrow("auth.oauth is required");
  });
});

describe("Local OAuth provider", () => {
  it("persists registered clients with mode 0600", async () => {
    const directory = await temporaryProject();
    const file = path.join(directory, "clients.json");
    const store = new LocalClientsStore(file, ["https://client.example.test/callback"]);
    const client = await store.registerClient({
      redirect_uris: ["https://client.example.test/callback"],
      client_name: "Vitest",
      token_endpoint_auth_method: "none"
    } as any);
    expect(await store.getClient(client.client_id)).toMatchObject({ client_name: "Vitest" });
    if (process.platform !== "win32") {
      expect((await stat(file)).mode & 0o777).toBe(0o600);
    }
    await expect(new LocalClientsStore(file, ["https://client.example.test/callback"]).getClient(client.client_id)).resolves.toBeDefined();
  });

  it("issues, verifies, refreshes, and revokes tokens after authorization", async () => {
    const directory = await temporaryProject();
    const config = await loadOAuthConfig(directory);
    const oauth = config.auth.oauth!;
    let currentTime = 1_000_000_000_000;
    const provider = new LocalOAuthProvider(config, oauth, undefined, () => currentTime);
    const client = await provider.clientsStore.registerClient!({
      redirect_uris: ["https://client.example.test/callback"],
      client_name: "Vitest",
      token_endpoint_auth_method: "none"
    } as any);
    const { code_verifier, code_challenge } = await pkceChallenge();
    const fake = fakeResponse();
    const response = fake.response;
    const redirects = fake.redirects;
    await provider.authorize(client, {
      scopes: ["fs:read"],
      codeChallenge: code_challenge,
      redirectUri: "https://client.example.test/callback",
      state: "state-value"
    }, response);
    const consentId = /consent_id=([a-f0-9-]+)/.exec(fake.body)?.[1] ?? "";
    const redirectResponse = fakeResponse();
    provider.handleConsent(consentId, "approve", redirectResponse.response);
    expect(redirectResponse.redirects.length).toBe(1);
    const code = redirectResponse.redirects[0]!.searchParams.get("code")!;
    expect(redirectResponse.redirects[0]!.searchParams.get("state")).toBe("state-value");
    expect(await provider.challengeForAuthorizationCode(client, code)).toBe(code_challenge);

    const tokens = await provider.exchangeAuthorizationCode(
      client,
      code,
      code_verifier,
      "https://client.example.test/callback"
    );
    expect(tokens.access_token).toBeTruthy();
    const authInfo = await provider.verifyAccessToken(tokens.access_token!);
    expect(authInfo.clientId).toBe(client.client_id);
    expect(authInfo.scopes).toEqual(["fs:read"]);
    expect(authInfo.extra?.roots).toEqual(["work"]);

    currentTime += oauth.accessTokenTtlSeconds * 1000 + 1000;
    await expect(provider.verifyAccessToken(tokens.access_token!)).rejects.toThrow("expired");
    currentTime = 1_000_000_000_000;

    const refreshed = await provider.exchangeRefreshToken(client, tokens.refresh_token!);
    await expect(provider.verifyAccessToken(tokens.access_token!)).rejects.toThrow();
    const refreshedInfo = await provider.verifyAccessToken(refreshed.access_token!);
    expect(refreshedInfo.clientId).toBe(client.client_id);

    await provider.revokeToken(client, { token: refreshed.refresh_token! });
    await expect(provider.verifyAccessToken(refreshed.access_token!)).rejects.toThrow();
  });

  it("normalizes allowed scopes only", () => {
    expect(normalizeScopes(["fs:read", "fs:read"], ["fs:read"])).toEqual(["fs:read"]);
    expect(() => normalizeScopes(["shell:run"], ["fs:read"])).toThrow("Unknown OAuth scope");
  });
});

describe("OAuth HTTP flow", () => {
  it("supports DCR, authorization approval, token exchange, MCP, and static bearer coexistence", async () => {
    const directory = await temporaryProject();
    const staticToken = "static-bearer-token-for-oauth-mode";
    const config = await loadOAuthConfig(directory, [{
      id: "ci",
      token: staticToken,
      scopes: ["fs:read"],
      roots: ["work"]
    }]);
    const server = await runHttpServer(config, createManagers(config), { host: "127.0.0.1", port: 0 });
    const baseUrl = `http://127.0.0.1:${server.port}`;
    try {
      const metadata = await request(`${baseUrl}/.well-known/oauth-authorization-server`, "GET");
      expect(metadata.status).toBe(200);
      const metadataBody = JSON.parse(metadata.body);
      expect(metadataBody.authorization_endpoint).toBe("https://mcp.example.test/authorize");

      const unauthorized = await request(`${baseUrl}/mcp`, "POST", {}, {
        jsonrpc: "2.0", id: 0, method: "initialize", params: {}
      });
      expect(unauthorized.status).toBe(401);

      const registration = await request(`${baseUrl}/register`, "POST", {}, {
        redirect_uris: ["https://client.example.test/callback"],
        client_name: "Vitest HTTP",
        token_endpoint_auth_method: "none"
      });
      expect(registration.status).toBe(201);
      const client = JSON.parse(registration.body);

      const challenge = await pkceChallenge();
      const authorizeQuery = new URLSearchParams({
        client_id: client.client_id,
        response_type: "code",
        code_challenge: challenge.code_challenge,
        code_challenge_method: "S256",
        redirect_uri: "https://client.example.test/callback",
        state: "browser-state",
        scope: "fs:read"
      });
      const approvalPage = await request(`${baseUrl}/authorize?${authorizeQuery}`, "GET");
      expect(approvalPage.status).toBe(200);
      expect(approvalPage.body).toContain("Authorize MCP client");
      expect(approvalPage.body).toContain(">Approve</button>");
      expect(approvalPage.body).toContain("fs:read");

      const consentId = /consent_id=([a-f0-9-]+)/.exec(approvalPage.body)?.[1] ?? "";
      expect(consentId).not.toBe("");
      const approval = await request(`${baseUrl}/authorize/consent?consent_id=${consentId}&decision=approve`, "POST", {
        "content-type": "application/x-www-form-urlencoded"
      }, new URLSearchParams());
      expect([approval.status, approval.body]).toEqual([302, ""]);
      const redirect = new URL(approval.headers.location!);
      expect(redirect.searchParams.get("state")).toBe("browser-state");
      const code = redirect.searchParams.get("code")!;

      const tokenBody = new URLSearchParams({
        grant_type: "authorization_code",
        client_id: client.client_id,
        code,
        code_verifier: challenge.code_verifier,
        redirect_uri: "https://client.example.test/callback"
      });
      const tokenResponse = await request(`${baseUrl}/token`, "POST", {}, tokenBody);
      expect(tokenResponse.status).toBe(200);
      const tokens = JSON.parse(tokenResponse.body);
      expect(tokens.access_token).toBeTruthy();

      const staticResponse = await request(`${baseUrl}/mcp`, "POST", {
        authorization: `Bearer ${staticToken}`
      }, initializeMessage(1));
      expect(staticResponse.status).toBe(200);

      const initialize = await request(`${baseUrl}/mcp`, "POST", {
        authorization: `Bearer ${tokens.access_token}`
      }, initializeMessage(2));
      expect(initialize.status).toBe(200);
      const sessionId = initialize.headers["mcp-session-id"];
      const initialized = await request(`${baseUrl}/mcp`, "POST", {
        authorization: `Bearer ${tokens.access_token}`,
        "mcp-session-id": sessionId!
      }, initializedNotification());
      expect([200, 202]).toContain(initialized.status);

      const call = await request(`${baseUrl}/mcp`, "POST", {
        authorization: `Bearer ${tokens.access_token}`,
        "mcp-session-id": sessionId!
      }, toolCall(3, path.join(directory, "workspace")));
      expect(call.status).toBe(200);
      const result = jsonResponse(call);
      expect(result.result.structuredContent.ok).toBe(true);
      expect(result.result.structuredContent.data[0]).toMatchObject({ name: "hello.txt" });

      const revoke = await request(`${baseUrl}/revoke`, "POST", {
        "content-type": "application/x-www-form-urlencoded"
      }, new URLSearchParams({
        client_id: client.client_id,
        token: tokens.refresh_token!
      }));
      expect([200, 204]).toContain(revoke.status);

      const afterRevoke = await request(`${baseUrl}/mcp`, "POST", {
        authorization: `Bearer ${tokens.access_token}`
      }, initializeMessage(4));
      expect(afterRevoke.status).toBe(401);

      const preflight = await request(`${baseUrl}/mcp`, "OPTIONS");
      expect(preflight.status).toBe(204);
    } finally {
      await server.close();
    }
  });
});

function initializeMessage(id: number): unknown {
  return {
    jsonrpc: "2.0",
    id,
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "vitest-oauth", version: "0.0.0" }
    }
  };
}

function initializedNotification(): unknown {
  return { jsonrpc: "2.0", method: "notifications/initialized", params: {} };
}

function toolCall(id: number, workspacePath: string): unknown {
  return {
    jsonrpc: "2.0",
    id,
    method: "tools/call",
    params: { name: "fs_list", arguments: { path: workspacePath } }
  };
}
