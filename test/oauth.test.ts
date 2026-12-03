import { mkdtemp, mkdir, rm, stat, writeFile } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import pkceChallenge from "pkce-challenge";
import { loadConfig } from "../src/config/loader.js";
import { parseConfig } from "../src/config/schema.js";
import {
  LocalClientsStore,
  LocalOAuthProvider,
  normalizeScopes,
  type ConsentCodeEvent
} from "../src/security/oauthProvider.js";
import { createManagers, runHttpServer } from "../src/server.js";
import type { Response } from "express";

function oauthConfiguration(
  directory: string,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    issuerUrl: "https://mcp.example.test",
    allowedRedirectUris: ["https://client.example.test/callback"],
    defaultScopes: ["fs:read", "search:run"],
    defaultRoots: ["work"],
    clientStoreFile: path.join(directory, "oauth-clients.json"),
    tokenStoreFile: path.join(directory, "oauth-tokens.json"),
    ...overrides
  };
}

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

async function temporaryProject(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-oauth-"));
  tempDirs.push(directory);
  const workspace = path.join(directory, "workspace");
  await mkdir(workspace, { recursive: true });
  await writeFile(path.join(workspace, "hello.txt"), "oauth works", "utf8");
  return directory;
}

async function loadOAuthConfig(
  directory: string,
  subjects: unknown[] = [],
  oauthOverrides: Record<string, unknown> = {}
): Promise<Awaited<ReturnType<typeof loadConfig>>> {
  const configPath = path.join(directory, "config.jsonc");
  await writeFile(configPath, JSON.stringify({
    roots: [{ name: "work", path: path.join(directory, "workspace") }],
    auth: {
      mode: "oauth",
      oauth: oauthConfiguration(directory, oauthOverrides),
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

function fakeResponse(query: Record<string, string> = {}): {
  response: Response;
  redirects: URL[];
  headers: Record<string, string>;
  body: string;
} {
  const redirects: URL[] = [];
  const headers: Record<string, string> = {};
  let body = "";
  const response = {
    req: { query },
    setHeader: (name: string, value: string) => { headers[name.toLowerCase()] = value; },
    redirect: (_status: number, target: string) => redirects.push(new URL(target)),
    status: () => response,
    type: () => response,
    send: (value: string) => { body = value; return response; }
  };
  return { response: response as unknown as Response, redirects, headers, get body() { return body; } };
}

function extractHiddenInput(html: string, name: string): string {
  const match = new RegExp(`name="${name}" value="([^"]+)"`).exec(html);
  return match?.[1] ?? "";
}

describe("OAuth configuration", () => {
  it("applies OAuth defaults including disabled DCR", () => {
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
    expect(config.auth.oauth?.allowDynamicRegistration).toBe(false);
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
  it("persists registered PKCE public clients without secrets when DCR is enabled", async () => {
    const directory = await temporaryProject();
    const file = path.join(directory, "clients.json");
    const store = new LocalClientsStore(file, ["https://client.example.test/callback"], {
      allowDynamicRegistration: true
    });
    await expect(store.registerClient!({
      redirect_uris: [],
      client_name: "EmptyRedirect",
      token_endpoint_auth_method: "none"
    } as any)).rejects.toThrow(/at least one redirect_uri/);

    const client = await store.registerClient!({
      redirect_uris: ["https://client.example.test/callback"],
      client_name: "Vitest",
      token_endpoint_auth_method: "client_secret_post"
    } as any);
    expect(client.client_secret).toBeUndefined();
    expect(client.token_endpoint_auth_method).toBe("none");
    expect(client.grant_types).toEqual(["authorization_code", "refresh_token"]);
    expect(store.canUseClientCredentials(client.client_id)).toBe(false);
    expect(await store.getClient(client.client_id)).toMatchObject({ client_name: "Vitest" });
    if (process.platform !== "win32") {
      expect((await stat(file)).mode & 0o777).toBe(0o600);
    }
    const reloaded = new LocalClientsStore(file, ["https://client.example.test/callback"]);
    await expect(reloaded.getClient(client.client_id)).resolves.toBeDefined();
    expect(reloaded.canUseClientCredentials(client.client_id)).toBe(false);
  });

  it("issues, verifies, refreshes, and revokes tokens only after operator-approved consent", async () => {
    const directory = await temporaryProject();
    const config = await loadOAuthConfig(directory, [], { allowDynamicRegistration: true });
    const oauth = config.auth.oauth!;
    let currentTime = 1_000_000_000_000;
    const emitted: ConsentCodeEvent[] = [];
    const provider = new LocalOAuthProvider(config, oauth, undefined, () => currentTime, (event) => emitted.push(event));
    const client = await provider.clientsStore.registerClient!({
      redirect_uris: ["https://client.example.test/callback"],
      client_name: "Vitest",
      token_endpoint_auth_method: "none"
    } as any);
    const { code_verifier, code_challenge } = await pkceChallenge();
    const fake = fakeResponse();
    await provider.authorize(client, {
      scopes: ["fs:read"],
      codeChallenge: code_challenge,
      redirectUri: "https://client.example.test/callback",
      state: "state-value"
    }, fake.response);

    expect(emitted).toHaveLength(1);
    const approvalCode = emitted[0]!.approvalCode;
    expect(fake.body).not.toContain(approvalCode);
    expect(fake.headers["x-frame-options"]).toBe("DENY");
    expect(fake.headers["content-security-policy"]).toContain("frame-ancestors 'none'");

    const consentId = extractHiddenInput(fake.body, "consent_id");
    const csrfToken = extractHiddenInput(fake.body, "csrf_token");
    expect(consentId).not.toBe("");
    expect(csrfToken).not.toBe("");

    const badCodeResponse = fakeResponse();
    expect(() => provider.handleConsent({
      consentId,
      decision: "approve",
      csrfToken,
      approvalCode: "wrong-code"
    }, badCodeResponse.response)).toThrow(/Invalid operator approval code/);

    const redirectResponse = fakeResponse();
    provider.handleConsent({
      consentId,
      decision: "approve",
      csrfToken,
      approvalCode
    }, redirectResponse.response);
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

describe("OAuth HTTP flow and security hardening", () => {
  it("disables DCR by default and supports CLI-provisioned client_credentials", async () => {
    const directory = await temporaryProject();
    const config = await loadOAuthConfig(directory);
    const cliStore = new LocalClientsStore(
      config.auth.oauth!.clientStoreFile,
      config.auth.oauth!.allowedRedirectUris
    );
    const cliCreds = cliStore.createClient("Gemini MCP", config.auth.oauth!.allowedRedirectUris);

    const server = await runHttpServer(config, createManagers(config), { host: "127.0.0.1", port: 0 });
    const baseUrl = `http://127.0.0.1:${server.port}`;
    try {
      const metadata = await request(`${baseUrl}/.well-known/oauth-authorization-server`, "GET");
      expect(metadata.status).toBe(200);
      expect(JSON.parse(metadata.body).registration_endpoint).toBeUndefined();

      const registerBlocked = await request(`${baseUrl}/register`, "POST", {}, {
        redirect_uris: ["https://client.example.test/callback"],
        client_name: "Attacker"
      });
      expect(registerBlocked.status).toBe(403);

      const badSecret = await request(`${baseUrl}/token`, "POST", {}, new URLSearchParams({
        grant_type: "client_credentials",
        client_id: cliCreds.client_id,
        client_secret: "wrong-secret"
      }));
      expect(badSecret.status).toBe(401);

      const tokenRes = await request(`${baseUrl}/token`, "POST", {}, new URLSearchParams({
        grant_type: "client_credentials",
        client_id: cliCreds.client_id,
        client_secret: cliCreds.client_secret
      }));
      expect(tokenRes.status).toBe(200);
      const tokens = JSON.parse(tokenRes.body);
      expect(tokens.access_token).toBeTruthy();
      expect(tokens.refresh_token).toBeUndefined();

      const initialize = await request(`${baseUrl}/mcp`, "POST", {
        authorization: `Bearer ${tokens.access_token}`
      }, initializeMessage(1));
      expect(initialize.status).toBe(200);
      const sessionId = initialize.headers["mcp-session-id"] as string;
      await request(`${baseUrl}/mcp`, "POST", {
        authorization: `Bearer ${tokens.access_token}`,
        "mcp-session-id": sessionId
      }, initializedNotification());

      const call = await request(`${baseUrl}/mcp`, "POST", {
        authorization: `Bearer ${tokens.access_token}`,
        "mcp-session-id": sessionId
      }, toolCall(2, path.join(directory, "workspace")));
      expect(call.status).toBe(200);
      expect(jsonResponse(call).result.structuredContent.ok).toBe(true);
    } finally {
      await server.close();
    }
  });

  it("blocks DCR client_credentials abuse, enforces operator consent auth, and prevents XSS", async () => {
    const directory = await temporaryProject();
    const staticToken = "static-bearer-token-for-oauth-mode";
    const config = await loadOAuthConfig(directory, [{
      id: "ci",
      token: staticToken,
      scopes: ["fs:read"],
      roots: ["work"]
    }], {
      allowDynamicRegistration: true
    });
    const consentEvents: ConsentCodeEvent[] = [];
    const server = await runHttpServer(config, createManagers(config), {
      host: "127.0.0.1",
      port: 0,
      onConsentCode: (event) => consentEvents.push(event)
    });
    const baseUrl = `http://127.0.0.1:${server.port}`;
    try {
      const metadata = await request(`${baseUrl}/.well-known/oauth-authorization-server`, "GET");
      expect(metadata.status).toBe(200);
      const metadataBody = JSON.parse(metadata.body);
      expect(metadataBody.authorization_endpoint).toBe("https://mcp.example.test/authorize");
      expect(metadataBody.registration_endpoint).toBe("https://mcp.example.test/register");

      const unauthorized = await request(`${baseUrl}/mcp`, "POST", {}, {
        jsonrpc: "2.0", id: 0, method: "initialize", params: {}
      });
      expect(unauthorized.status).toBe(401);

      const registration = await request(`${baseUrl}/register`, "POST", {}, {
        redirect_uris: ["https://client.example.test/callback"],
        client_name: "Vitest HTTP",
        token_endpoint_auth_method: "client_secret_post"
      });
      expect(registration.status).toBe(201);
      const client = JSON.parse(registration.body);
      expect(client.client_secret).toBeUndefined();
      expect(client.token_endpoint_auth_method).toBe("none");

      const dcrClientCredsAttempt = await request(`${baseUrl}/token`, "POST", {}, new URLSearchParams({
        grant_type: "client_credentials",
        client_id: client.client_id,
        client_secret: "anything"
      }));
      expect(dcrClientCredsAttempt.status).toBe(400);
      expect(JSON.parse(dcrClientCredsAttempt.body).error).toBe("unauthorized_client");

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
      expect(approvalPage.headers["x-frame-options"]).toBe("DENY");
      expect(approvalPage.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
      expect(approvalPage.body).toContain("Authorize MCP client");
      expect(approvalPage.body).toContain(">Approve</button>");
      expect(approvalPage.body).toContain("fs:read");

      const consentId = extractHiddenInput(approvalPage.body, "consent_id");
      const csrfToken = extractHiddenInput(approvalPage.body, "csrf_token");
      expect(consentId).not.toBe("");
      expect(csrfToken).not.toBe("");
      expect(consentEvents).toHaveLength(1);
      const approvalCode = consentEvents[0]!.approvalCode;
      expect(approvalPage.body).not.toContain(approvalCode);

      // Query-string submission must be rejected and return text/plain (no HTML/XSS)
      const queryAttempt = await request(
        `${baseUrl}/authorize/consent?consent_id=${consentId}&decision=approve`,
        "POST",
        {},
        new URLSearchParams()
      );
      expect(queryAttempt.status).toBe(400);
      expect(queryAttempt.headers["content-type"]).toContain("text/plain");

      // Missing/wrong operator approval code must be rejected (403)
      const missingCode = await request(`${baseUrl}/authorize/consent`, "POST", {}, new URLSearchParams({
        consent_id: consentId,
        csrf_token: csrfToken,
        decision: "approve",
        approval_code: ""
      }));
      expect(missingCode.status).toBe(403);
      expect(missingCode.headers["content-type"]).toContain("text/plain");
      expect(missingCode.body).not.toContain("<p>");

      // Valid POST body with CSRF token and terminal approval code succeeds
      const approval = await request(`${baseUrl}/authorize/consent`, "POST", {}, new URLSearchParams({
        consent_id: consentId,
        csrf_token: csrfToken,
        decision: "approve",
        approval_code: approvalCode
      }));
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

  it("burns pending consent after 3 failed approval attempts", async () => {
    const directory = await temporaryProject();
    const config = await loadOAuthConfig(directory, [], { allowDynamicRegistration: true });
    const consentEvents: ConsentCodeEvent[] = [];
    const server = await runHttpServer(config, createManagers(config), {
      host: "127.0.0.1",
      port: 0,
      onConsentCode: (event) => consentEvents.push(event)
    });
    const baseUrl = `http://127.0.0.1:${server.port}`;
    try {
      const registration = await request(`${baseUrl}/register`, "POST", {}, {
        redirect_uris: ["https://client.example.test/callback"],
        client_name: "BruteForceTest"
      });
      const client = JSON.parse(registration.body);
      const challenge = await pkceChallenge();
      const approvalPage = await request(`${baseUrl}/authorize?${new URLSearchParams({
        client_id: client.client_id,
        response_type: "code",
        code_challenge: challenge.code_challenge,
        code_challenge_method: "S256",
        redirect_uri: "https://client.example.test/callback"
      })}`, "GET");
      const consentId = extractHiddenInput(approvalPage.body, "consent_id");
      const csrfToken = extractHiddenInput(approvalPage.body, "csrf_token");
      const approvalCode = consentEvents[0]!.approvalCode;

      for (let attempt = 0; attempt < 3; attempt += 1) {
        const fail = await request(`${baseUrl}/authorize/consent`, "POST", {}, new URLSearchParams({
          consent_id: consentId,
          csrf_token: csrfToken,
          decision: "approve",
          approval_code: `wrong-${attempt}`
        }));
        expect(fail.status).toBe(403);
      }

      const fourth = await request(`${baseUrl}/authorize/consent`, "POST", {}, new URLSearchParams({
        consent_id: consentId,
        csrf_token: csrfToken,
        decision: "approve",
        approval_code: approvalCode
      }));
      expect(fourth.status).toBe(400);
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
