import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { closeSync, existsSync, openSync, readFileSync, renameSync, statSync, writeSync } from "node:fs";
import type { Response } from "express";
import {
  AccessDeniedError,
  InvalidGrantError,
  InvalidRequestError,
  InvalidScopeError,
  InvalidTokenError
} from "@modelcontextprotocol/sdk/server/auth/errors.js";
import type {
  AuthorizationParams,
  OAuthServerProvider
} from "@modelcontextprotocol/sdk/server/auth/provider.js";
import type { OAuthRegisteredClientsStore } from "@modelcontextprotocol/sdk/server/auth/clients.js";
import type { OAuthTokenVerifier } from "@modelcontextprotocol/sdk/server/auth/provider.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import type {
  OAuthClientInformationFull,
  OAuthTokenRevocationRequest,
  OAuthTokens
} from "@modelcontextprotocol/sdk/shared/auth.js";
import type { OAuthConfig } from "../config/schema.js";
import type { AppConfig } from "../config/loader.js";
import type { Subject, ToolScope } from "../types.js";

type RegisteredClient = OAuthClientInformationFull & {
  scopes?: string[];
  roots?: string[];
};

interface StoredAuthorization {
  clientId: string;
  code: string;
  codeChallenge: string;
  redirectUri: string;
  resource?: URL;
  scopes: ToolScope[];
  roots: string[];
  expiresAt: number;
}

interface StoredToken {
  accessToken?: string;
  refreshToken?: string;
  clientId: string;
  scopes: ToolScope[];
  roots: string[];
  expiresAt: number;
  refreshExpiresAt?: number;
  resource?: URL;
}

const authorizationCodeTtlSeconds = 10 * 60;
const consentTtlSeconds = 5 * 60;
const maxPendingConsents = 64;
const maxConsentAttempts = 3;

interface PendingConsent {
  consentId: string;
  csrfToken: string;
  approvalCode: string;
  attempts: number;
  authorization: StoredAuthorization;
  state?: string;
  expiresAt: number;
}

export interface ConsentDecisionInput {
  consentId: string;
  decision: string;
  csrfToken: string;
  approvalCode?: string;
}

export interface ConsentCodeEvent {
  consentId: string;
  clientId: string;
  clientName: string;
  approvalCode: string;
}

function timingSafeStringCompare(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left, "utf8");
  const rightBuffer = Buffer.from(right, "utf8");
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

function writeJsonAtomic(file: string, data: unknown): void {
  const temporary = `${file}.${randomUUID()}.tmp`;
  const descriptor = openSync(temporary, "wx", 0o600);
  try {
    writeSync(descriptor, JSON.stringify(data, null, 2));
  } finally {
    closeSync(descriptor);
  }
  renameSync(temporary, file);
}

export function normalizeScopes(requested: string[], allowed: ToolScope[]): ToolScope[] {
  const unknown = requested.filter((scope) => !allowed.includes(scope as ToolScope));
  if (unknown.length > 0) throw new InvalidScopeError(`Unknown OAuth scope: ${unknown.join(", ")}`);
  return [...new Set(requested as ToolScope[])];
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function clientId(client: OAuthClientInformationFull): string {
  return client.client_id;
}

function stripClientSecret(record: Record<string, unknown>): RegisteredClient {
  const { client_secret: _secret, ...rest } = record;
  void _secret;
  return rest as RegisteredClient;
}

export class LocalClientsStore implements OAuthRegisteredClientsStore {
  readonly #file: string;
  readonly #allowedRedirectUris: string[];
  readonly #allowDynamicRegistration: boolean;
  readonly #clients = new Map<string, RegisteredClient>();
  readonly #secrets = new Map<string, string>();
  #lastLoadedAt = 0;

  registerClient?: (
    client: Omit<OAuthClientInformationFull, "client_id" | "client_id_issued_at">
  ) => Promise<OAuthClientInformationFull>;

  constructor(
    file: string,
    allowedRedirectUris: string[],
    options?: { allowDynamicRegistration?: boolean }
  ) {
    this.#file = file;
    this.#allowedRedirectUris = [...new Set(allowedRedirectUris)];
    this.#allowDynamicRegistration = options?.allowDynamicRegistration ?? false;
    if (this.#allowDynamicRegistration) {
      this.registerClient = (client) => this.#registerDynamicClient(client);
    }
    if (existsSync(this.#file)) {
      const parsed: unknown = JSON.parse(readFileSync(this.#file, "utf8"));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error(`OAuth client store must contain a JSON object: ${this.#file}`);
      }
      for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (!value || typeof value !== "object" || Array.isArray(value)) {
          throw new Error(`Invalid OAuth client record in store: ${id}`);
        }
        const record = value as Record<string, unknown>;
        if (typeof record.client_id !== "string" || record.client_id !== id) {
          throw new Error(`Invalid OAuth client record in store: ${id}`);
        }
        this.#clients.set(id, stripClientSecret(record));
        const secret = record.client_secret;
        if (typeof secret === "string" && secret.length > 0) this.#secrets.set(id, secret);
      }
    }
    this.#lastLoadedAt = existsSync(this.#file) ? statSync(this.#file).mtimeMs : 0;
  }

  async getClient(clientIdValue: string): Promise<OAuthClientInformationFull | undefined> {
    this.#reloadIfChanged();
    return this.#clients.get(clientIdValue);
  }

  createClient(clientName: string, redirectUris: string[]): { client_id: string; client_secret: string } {
    const id = randomUUID();
    const secret = randomBytes(32).toString("base64url");
    this.#secrets.set(id, secret);
    const registered: RegisteredClient = {
      redirect_uris: redirectUris,
      token_endpoint_auth_method: "client_secret_post",
      grant_types: ["client_credentials"],
      response_types: [],
      client_name: clientName,
      client_id: id,
      client_id_issued_at: Math.floor(Date.now() / 1000)
    };
    this.#clients.set(id, registered);
    this.#save();
    return { client_id: id, client_secret: secret };
  }

  async #registerDynamicClient(
    client: Omit<OAuthClientInformationFull, "client_id" | "client_id_issued_at">
  ): Promise<OAuthClientInformationFull> {
    if (!this.#allowDynamicRegistration) {
      throw new InvalidRequestError("Dynamic client registration is disabled");
    }
    if (!Array.isArray(client.redirect_uris) || client.redirect_uris.length === 0) {
      throw new InvalidRequestError("Client must register at least one redirect_uri");
    }
    const accepted = client.redirect_uris.every((redirectUri: string) =>
      this.#allowedRedirectUris.includes(redirectUri)
    );
    if (!accepted) {
      throw new InvalidRequestError("Client redirect_uri is not in auth.oauth.allowedRedirectUris");
    }
    const id = randomUUID();
    const issuedAt = Math.floor(Date.now() / 1000);
    const registered: RegisteredClient = {
      redirect_uris: [...client.redirect_uris],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      client_name: client.client_name ?? "mcp-client",
      client_id: id,
      client_id_issued_at: issuedAt
    };
    this.#clients.set(id, registered);
    this.#save();
    return { ...registered };
  }

  canUseClientCredentials(clientIdValue: string): boolean {
    this.#reloadIfChanged();
    const client = this.#clients.get(clientIdValue);
    if (!client) return false;
    if (client.token_endpoint_auth_method === "none") return false;
    if (!Array.isArray(client.grant_types) || !client.grant_types.includes("client_credentials")) {
      return false;
    }
    return this.#secrets.has(clientIdValue);
  }

  verifyClientSecret(clientIdValue: string, candidateSecret: string): boolean {
    this.#reloadIfChanged();
    const stored = this.#secrets.get(clientIdValue);
    if (!stored) return false;
    const left = Buffer.from(candidateSecret, "utf8");
    const right = Buffer.from(stored, "utf8");
    return left.length === right.length && timingSafeEqual(left, right);
  }

  #save(): void {
    const records: Record<string, unknown> = {};
    for (const [id, client] of this.#clients) {
      const secret = this.#secrets.get(id);
      records[id] = secret ? { ...client, client_secret: secret } : { ...client };
    }
    writeJsonAtomic(this.#file, records);
    this.#lastLoadedAt = statSync(this.#file).mtimeMs;
  }

  #reloadIfChanged(): void {
    if (!existsSync(this.#file)) return;
    const currentMtime = statSync(this.#file).mtimeMs;
    if (currentMtime <= this.#lastLoadedAt) return;
    this.#lastLoadedAt = currentMtime;
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(this.#file, "utf8"));
    } catch {
      return;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== "object" || Array.isArray(value)) continue;
      const record = value as Record<string, unknown>;
      if (typeof record.client_id !== "string") continue;
      if (!this.#clients.has(id)) {
        this.#clients.set(id, stripClientSecret(record));
        const secret = record.client_secret;
        if (typeof secret === "string" && secret.length > 0) this.#secrets.set(id, secret);
      }
    }
  }
}

export class LocalOAuthProvider implements OAuthServerProvider {
  readonly clientsStore: LocalClientsStore;
  readonly #config: AppConfig;
  readonly #oauth: OAuthConfig;
  readonly #authorizations = new Map<string, StoredAuthorization>();
  readonly #tokens = new Map<string, StoredToken>();
  readonly #pendingConsents = new Map<string, PendingConsent>();
  readonly #tokenStoreFile: string;
  readonly #now: () => number;
  readonly #onConsentCode: (event: ConsentCodeEvent) => void;

  constructor(
    config: AppConfig,
    oauth: OAuthConfig,
    clientsStore?: LocalClientsStore,
    now: () => number = Date.now,
    onConsentCode?: (event: ConsentCodeEvent) => void
  ) {
    this.#config = config;
    this.#oauth = oauth;
    this.clientsStore = clientsStore ?? new LocalClientsStore(
      oauth.clientStoreFile,
      oauth.allowedRedirectUris,
      { allowDynamicRegistration: oauth.allowDynamicRegistration }
    );
    this.#now = now;
    this.#tokenStoreFile = oauth.tokenStoreFile;
    this.#onConsentCode = onConsentCode ?? ((event) => {
      process.stderr.write(
        `local-computer-mcp OAuth approval code for ${event.clientName} (consent ${event.consentId}): ${event.approvalCode}\n`
      );
    });
    this.#loadTokens();
  }

  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response): Promise<void> {
    const registered = await this.#registeredClient(client);
    if (Array.isArray(registered.grant_types) && !registered.grant_types.includes("authorization_code")) {
      throw new InvalidRequestError("Client is not authorized for authorization_code grant");
    }
    const allowedScopes = this.#allowedScopes(registered);
    const scopes = normalizeScopes(
      params.scopes && params.scopes.length > 0 ? params.scopes : this.#oauth.defaultScopes ?? [],
      allowedScopes
    );
    const roots = this.#allowedRoots(registered);
    const nowSeconds = Math.floor(this.#now() / 1000);
    this.#prunePendingConsents(nowSeconds);
    while (this.#pendingConsents.size >= maxPendingConsents) {
      const oldest = this.#pendingConsents.keys().next().value;
      if (!oldest) break;
      this.#pendingConsents.delete(oldest);
    }

    const code = randomBytes(32).toString("base64url");
    const consentId = randomUUID();
    const csrfToken = randomBytes(16).toString("hex");
    const approvalCode = randomBytes(12).toString("hex");
    const authorization: StoredAuthorization = {
      clientId: clientId(client),
      code,
      codeChallenge: params.codeChallenge,
      redirectUri: params.redirectUri,
      resource: params.resource,
      scopes,
      roots,
      expiresAt: nowSeconds + authorizationCodeTtlSeconds
    };

    this.#pendingConsents.set(consentId, {
      consentId,
      csrfToken,
      approvalCode,
      attempts: 0,
      authorization,
      state: params.state,
      expiresAt: nowSeconds + consentTtlSeconds
    });

    const clientName = client.client_name ?? clientId(client);
    this.#onConsentCode({
      consentId,
      clientId: clientId(client),
      clientName,
      approvalCode
    });

    const scopeItems = scopes.map((scope) => `<li><code>${escapeHtml(scope)}</code></li>`).join("");
    const rootItems = roots.map((root) => `<li><code>${escapeHtml(root)}</code></li>`).join("");
    res.setHeader?.("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'");
    res.setHeader?.("X-Frame-Options", "DENY");
    res.setHeader?.("Cache-Control", "no-store");
    res.status(200).type("html").send(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Authorize MCP client</title><style>body{font:16px system-ui;max-width:42rem;margin:8vh auto;padding:0 1rem}section{border:1px solid #ccc;border-radius:8px;padding:1.5rem}ul{padding-left:1.25rem}label{display:block;margin:1rem 0 .25rem;font-weight:600}input[type=password]{width:100%;box-sizing:border-box;font:inherit;padding:.5rem;margin-bottom:1rem}button{font:inherit;padding:.5rem 1rem;margin-right:.5rem;cursor:pointer}.approve{background:#0b7a3e;color:white;border:0}.deny{background:#b42318;color:white;border:0}code{background:#f4f4f4;padding:.1rem .25rem}</style></head>
<body><section><h1>Authorize MCP client</h1><p><strong>${escapeHtml(clientName)}</strong> requests access to this MCP server.</p><h2>Scopes</h2><ul>${scopeItems}</ul><h2>Roots</h2><ul>${rootItems}</ul><p>Enter the one-time approval code printed in the local server terminal${this.#oauth.consentSecret ? " or the configured operator consent secret" : ""}.</p><form method="post" action="/authorize/consent"><input type="hidden" name="consent_id" value="${escapeHtml(consentId)}"><input type="hidden" name="csrf_token" value="${escapeHtml(csrfToken)}"><label for="approval_code">Operator approval code</label><input id="approval_code" name="approval_code" type="password" autocomplete="one-time-code" required><button class="approve" type="submit" name="decision" value="approve">Approve</button><button class="deny" type="submit" name="decision" value="deny" formnovalidate>Deny</button></form></section></body></html>`);
  }

  handleConsent(input: ConsentDecisionInput, res: Response): void {
    const nowSeconds = Math.floor(this.#now() / 1000);
    this.#prunePendingConsents(nowSeconds);
    const pending = this.#pendingConsents.get(input.consentId);
    if (!pending || pending.expiresAt < nowSeconds) {
      this.#pendingConsents.delete(input.consentId);
      throw new InvalidRequestError("Consent request is invalid or expired");
    }
    if (!input.csrfToken || !timingSafeStringCompare(input.csrfToken, pending.csrfToken)) {
      this.#recordFailedConsentAttempt(pending);
      throw new InvalidRequestError("Invalid consent CSRF token");
    }
    if (input.decision === "deny") {
      this.#pendingConsents.delete(input.consentId);
      throw new AccessDeniedError("Authorization was denied by the user");
    }
    if (input.decision !== "approve") {
      throw new InvalidRequestError("Invalid consent decision");
    }
    const provided = (input.approvalCode ?? "").trim();
    const matchesOneTime = provided.length > 0 && timingSafeStringCompare(provided, pending.approvalCode);
    const matchesConfigured = Boolean(
      this.#oauth.consentSecret &&
      provided.length > 0 &&
      timingSafeStringCompare(provided, this.#oauth.consentSecret)
    );
    if (!matchesOneTime && !matchesConfigured) {
      this.#recordFailedConsentAttempt(pending);
      throw new AccessDeniedError("Invalid operator approval code");
    }
    this.#pendingConsents.delete(input.consentId);
    const authorization: StoredAuthorization = {
      ...pending.authorization,
      expiresAt: nowSeconds + authorizationCodeTtlSeconds
    };
    this.#authorizations.set(authorization.code, authorization);
    this.#redirectAuthorizationResponse(res, authorization.redirectUri, {
      code: authorization.code,
      state: pending.state
    });
  }

  async challengeForAuthorizationCode(
    client: OAuthClientInformationFull,
    authorizationCode: string
  ): Promise<string> {
    const authorization = await this.#authorizationFor(client, authorizationCode);
    return authorization.codeChallenge;
  }

  async exchangeAuthorizationCode(
    client: OAuthClientInformationFull,
    authorizationCode: string,
    _codeVerifier?: string,
    redirectUri?: string,
    _resource?: URL
  ): Promise<OAuthTokens> {
    const authorization = await this.#authorizationFor(client, authorizationCode);
    if (authorization.expiresAt < Math.floor(this.#now() / 1000)) {
      this.#authorizations.delete(authorizationCode);
      throw new InvalidGrantError("Authorization code has expired");
    }
    if (redirectUri && redirectUri !== authorization.redirectUri) {
      throw new InvalidGrantError("Authorization code redirect_uri mismatch");
    }
    this.#authorizations.delete(authorizationCode);
    return this.#issueTokens(authorization.clientId, authorization.scopes, authorization.roots, authorization.resource);
  }

  async exchangeRefreshToken(
    client: OAuthClientInformationFull,
    refreshToken: string,
    scopes?: string[],
    resource?: URL
  ): Promise<OAuthTokens> {
    const nowSeconds = Math.floor(this.#now() / 1000);
    const stored = [...this.#tokens.values()].find(
      (token) => token.refreshToken !== undefined && timingSafeStringCompare(token.refreshToken, refreshToken) && token.clientId === clientId(client)
    );
    if (!stored || !stored.refreshExpiresAt || stored.refreshExpiresAt < nowSeconds) {
      throw new InvalidGrantError("Refresh token is invalid or expired");
    }
    const allowedScopes = this.#allowedScopes(await this.#registeredClient(client));
    const requestedScopes = scopes?.length ? normalizeScopes(scopes, allowedScopes) : stored.scopes;
    const currentScopes = new Set(stored.scopes);
    if (!requestedScopes.every((scope) => currentScopes.has(scope))) {
      throw new InvalidScopeError("Refresh token scope escalation is not allowed");
    }
    if (resource && stored.resource && resource.href !== stored.resource.href) {
      throw new InvalidGrantError("Refresh token resource mismatch");
    }
    if (stored.accessToken) this.#deleteAccessToken(stored.accessToken);
    stored.refreshToken = undefined;
    return this.#issueTokens(
      stored.clientId,
      requestedScopes,
      stored.roots,
      resource ?? stored.resource
    );
  }

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const stored = [...this.#tokens.values()].find(
      (candidate) => candidate.accessToken !== undefined && timingSafeStringCompare(candidate.accessToken, token)
    );
    if (!stored) {
      throw new InvalidTokenError("Access token is invalid");
    }
    if (stored.expiresAt < Math.floor(this.#now() / 1000)) {
      stored.accessToken = undefined;
      throw new InvalidTokenError("Access token has expired");
    }
    const authInfo: AuthInfo = {
      token,
      clientId: stored.clientId,
      scopes: stored.scopes,
      expiresAt: stored.expiresAt,
      extra: {
        roots: stored.roots
      }
    };
    if (stored.resource) authInfo.resource = stored.resource;
    return authInfo;
  }

  async revokeToken(
    client: OAuthClientInformationFull,
    request: OAuthTokenRevocationRequest
  ): Promise<void> {
    const id = clientId(client);
    for (const [accessToken, token] of this.#tokens) {
      if (token.clientId !== id) continue;
      const accessTokenMatch = timingSafeStringCompare(accessToken, request.token);
      const refreshTokenMatch = token.refreshToken !== undefined && timingSafeStringCompare(token.refreshToken, request.token);
      if (accessTokenMatch || refreshTokenMatch) {
        this.#deleteAccessToken(accessToken);
      }
    }
  }

  async verifyTokenAsSubject(token: string): Promise<Subject> {
    const authInfo = await this.verifyAccessToken(token);
    return subjectFromAuthInfo(this.#config, authInfo);
  }

  async #registeredClient(client: OAuthClientInformationFull): Promise<RegisteredClient> {
    const registered = await this.clientsStore.getClient(client.client_id) as RegisteredClient | undefined;
    if (!registered) throw new InvalidRequestError("OAuth client is not registered");
    return registered;
  }

  #allowedScopes(client: RegisteredClient): ToolScope[] {
    const configured = this.#oauth.defaultScopes ?? this.#config.security.defaultScopes;
    const clientScopes = Array.isArray(client.scopes) ? client.scopes : [];
    const selected = clientScopes.length > 0
      ? configured.filter((scope) => clientScopes.includes(scope))
      : configured;
    return [...new Set(selected)];
  }

  #allowedRoots(client: RegisteredClient): string[] {
    const configured = this.#oauth.defaultRoots ?? this.#config.roots.map((root) => root.name);
    const clientRoots = Array.isArray(client.roots) ? client.roots : [];
    const selected = clientRoots.length > 0
      ? configured.filter((root) => clientRoots.includes(root))
      : configured;
    return [...new Set(selected)];
  }

  #prunePendingConsents(nowSeconds: number): void {
    for (const [id, pending] of this.#pendingConsents) {
      if (pending.expiresAt < nowSeconds) this.#pendingConsents.delete(id);
    }
  }

  #recordFailedConsentAttempt(pending: PendingConsent): void {
    pending.attempts += 1;
    if (pending.attempts >= maxConsentAttempts) {
      this.#pendingConsents.delete(pending.consentId);
    }
  }

  async #authorizationFor(client: OAuthClientInformationFull, code: string): Promise<StoredAuthorization> {
    const authorization = this.#authorizations.get(code);
    if (!authorization || authorization.clientId !== clientId(client)) {
      throw new InvalidGrantError("Authorization code is invalid");
    }
    return authorization;
  }

  #issueTokens(
    clientIdValue: string,
    scopes: ToolScope[],
    roots: string[],
    resource?: URL
  ): OAuthTokens {
    const nowSeconds = Math.floor(this.#now() / 1000);
    const accessToken = randomBytes(32).toString("base64url");
    const refreshToken = randomBytes(32).toString("base64url");
    const stored: StoredToken = {
      accessToken,
      refreshToken,
      clientId: clientIdValue,
      scopes,
      roots,
      expiresAt: nowSeconds + this.#oauth.accessTokenTtlSeconds,
      refreshExpiresAt: nowSeconds + this.#oauth.refreshTokenTtlSeconds,
      resource
    };
    this.#tokens.set(accessToken, stored);
    this.#saveTokens();
    return {
      access_token: accessToken,
      token_type: "Bearer",
      expires_in: this.#oauth.accessTokenTtlSeconds,
      scope: scopes.join(" "),
      refresh_token: refreshToken
    };
  }

  issueClientCredentialsTokens(clientIdValue: string, client: RegisteredClient): OAuthTokens {
    if (
      client.token_endpoint_auth_method === "none" ||
      !Array.isArray(client.grant_types) ||
      !client.grant_types.includes("client_credentials")
    ) {
      throw new InvalidRequestError("Client is not authorized for client_credentials grant");
    }
    const scopes = this.#allowedScopes(client);
    const roots = this.#allowedRoots(client);
    const nowSeconds = Math.floor(this.#now() / 1000);
    const accessToken = randomBytes(32).toString("base64url");
    const stored: StoredToken = {
      accessToken,
      clientId: clientIdValue,
      scopes,
      roots,
      expiresAt: nowSeconds + this.#oauth.accessTokenTtlSeconds
    };
    this.#tokens.set(accessToken, stored);
    this.#saveTokens();
    return {
      access_token: accessToken,
      token_type: "Bearer",
      expires_in: this.#oauth.accessTokenTtlSeconds,
      scope: scopes.join(" ")
    };
  }

  #deleteAccessToken(token: string): void {
    this.#tokens.delete(token);
    this.#saveTokens();
  }

  #loadTokens(): void {
    if (!existsSync(this.#tokenStoreFile)) return;
    const parsed: unknown = JSON.parse(readFileSync(this.#tokenStoreFile, "utf8"));
    if (!Array.isArray(parsed)) return;
    const nowSeconds = Math.floor(this.#now() / 1000);
    for (const record of parsed) {
      if (!record || typeof record !== "object") continue;
      const stored = record as StoredToken;
      if (!stored.accessToken || !stored.clientId || typeof stored.expiresAt !== "number") continue;
      if (stored.expiresAt < nowSeconds && (!stored.refreshExpiresAt || stored.refreshExpiresAt < nowSeconds)) continue;
      this.#tokens.set(stored.accessToken, stored);
    }
  }

  #saveTokens(): void {
    const records = [...this.#tokens.values()].filter(
      (token) => token.accessToken !== undefined
    );
    writeJsonAtomic(this.#tokenStoreFile, records);
  }

  #redirectAuthorizationResponse(
    response: Response,
    redirectUri: string,
    values: Record<string, string | undefined>
  ): void {
    const target = new URL(redirectUri);
    for (const [key, value] of Object.entries(values)) {
      if (value !== undefined) target.searchParams.set(key, value);
    }
    response.redirect(302, target.href);
  }
}

export function subjectFromAuthInfo(config: AppConfig, authInfo: AuthInfo): Subject {
  const scopes = normalizeScopes(authInfo.scopes, config.security.defaultScopes);
  const roots = authInfo.extra?.roots;
  return {
    id: authInfo.clientId,
    scopes,
    roots: Array.isArray(roots)
      ? roots.filter((root): root is string => typeof root === "string")
      : config.roots.map((root) => root.name)
  };
}

export class OAuthCompositeVerifier implements OAuthTokenVerifier {
  readonly #config: AppConfig;
  readonly #oauthVerifier: OAuthTokenVerifier;

  constructor(config: AppConfig, oauthVerifier: OAuthTokenVerifier) {
    this.#config = config;
    this.#oauthVerifier = oauthVerifier;
  }

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const configured = this.#config.auth.subjects.find((subject) => {
      if (!subject.token) return false;
      const left = Buffer.from(token, "utf8");
      const right = Buffer.from(subject.token, "utf8");
      return left.length === right.length && timingSafeEqual(left, right);
    });
    if (configured) {
      return {
        token,
        clientId: configured.id,
        scopes: configured.scopes ?? this.#config.security.defaultScopes,
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
        extra: {
          roots: configured.roots ?? this.#config.roots.map((root) => root.name)
        }
      };
    }
    return this.#oauthVerifier.verifyAccessToken(token);
  }
}

export function matchesConfiguredBearerToken(config: AppConfig, token: string): boolean {
  return config.auth.subjects.some((subject) => {
    if (!subject.token) return false;
    const left = Buffer.from(token, "utf8");
    const right = Buffer.from(subject.token, "utf8");
    return left.length === right.length && timingSafeEqual(left, right);
  });
}
