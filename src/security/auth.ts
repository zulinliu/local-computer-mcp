import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyOptions } from "jose";
import type { OAuthTokenVerifier } from "@modelcontextprotocol/sdk/server/auth/provider.js";
import { subjectFromAuthInfo } from "./oauthProvider.js";
import { AppError } from "../utils/errors.js";
import type { AppConfig } from "../config/loader.js";
import type { Subject, ToolScope } from "../types.js";

const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

function allScopes(config: AppConfig): ToolScope[] {
  return [...config.security.defaultScopes];
}

export function localSubject(config: AppConfig): Subject {
  return {
    id: "local-stdio",
    scopes: allScopes(config),
    roots: config.roots.map((root) => root.name)
  };
}

function constantTimeTokenMatch(candidate: string, configured: string): boolean {
  const left = Buffer.from(candidate, "utf8");
  const right = Buffer.from(configured, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
}

function bearerToken(request: IncomingMessage): string | null {
  const header = request.headers.authorization;
  const value = Array.isArray(header) ? header[0] : header;
  const match = /^Bearer\s+(.+)$/i.exec(value ?? "");
  return match?.[1]?.trim() ?? null;
}

export function authenticateBearer(config: AppConfig, request: IncomingMessage): Subject {
  const token = bearerToken(request);
  if (!token) throw new AppError("AUTHENTICATION_REQUIRED", "Bearer token is required");
  const match = config.auth.subjects.find((subject) => subject.token && constantTimeTokenMatch(token, subject.token));
  if (!match) throw new AppError("AUTHENTICATION_INVALID", "Bearer token is not valid");
  return {
    id: match.id,
    scopes: match.scopes ?? allScopes(config),
    roots: match.roots
  };
}

export function matchConfiguredBearer(config: AppConfig, request: IncomingMessage): Subject | null {
  const token = bearerToken(request);
  if (!token) return null;
  const match = config.auth.subjects.find((subject) => subject.token && constantTimeTokenMatch(token, subject.token));
  return match ? {
    id: match.id,
    scopes: match.scopes ?? allScopes(config),
    roots: match.roots
  } : null;
}

function cloudflareIssuer(config: AppConfig): string {
  const value = config.auth.cloudflareAccess.issuer || (
    config.auth.cloudflareAccess.teamDomain
      ? `https://${config.auth.cloudflareAccess.teamDomain.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`
      : ""
  );
  if (!value) throw new AppError("CONFIG_INVALID", "Cloudflare Access requires teamDomain or issuer");
  return value.replace(/\/+$/, "");
}

function jwksFor(config: AppConfig, issuer: string) {
  const uri = config.auth.cloudflareAccess.jwksUri || new URL("/cdn-cgi/access/certs", `${issuer}/`).href;
  const cached = jwksCache.get(uri);
  if (cached) return cached;
  const jwks = createRemoteJWKSet(new URL(uri));
  jwksCache.set(uri, jwks);
  return jwks;
}

function accessJwt(request: IncomingMessage): string | null {
  const header = request.headers["cf-access-jwt-assertion"];
  const assertion = Array.isArray(header) ? header[0] : header;
  if (assertion) return assertion;
  return bearerToken(request);
}

async function authenticateCloudflareAccess(config: AppConfig, request: IncomingMessage): Promise<Subject> {
  const token = accessJwt(request);
  if (!token) throw new AppError("AUTHENTICATION_REQUIRED", "Cloudflare Access JWT is required");
  const issuer = cloudflareIssuer(config);
  const audience = config.auth.cloudflareAccess.audience;
  if (!audience) throw new AppError("CONFIG_INVALID", "Cloudflare Access audience is required");
  const verifyOptions: JWTVerifyOptions = { issuer: [issuer, `${issuer}/`], audience };
  let payload: Record<string, unknown>;
  try {
    const result = await jwtVerify(token, jwksFor(config, issuer), verifyOptions);
    payload = result.payload as Record<string, unknown>;
  } catch (error) {
    throw new AppError("AUTHENTICATION_INVALID", "Cloudflare Access JWT is not valid", error);
  }
  const identity = typeof payload.email === "string" && payload.email
    ? payload.email
    : typeof payload.sub === "string" && payload.sub ? payload.sub : "";
  const match = config.auth.subjects.find((subject) => subject.id === identity);
  if (!match) throw new AppError("AUTHORIZATION_DENIED", `Cloudflare Access identity is not authorized: ${identity}`);
  return {
    id: match.id,
    scopes: match.scopes ?? allScopes(config),
    roots: match.roots
  };
}

export async function authenticateHttpRequest(
  config: AppConfig,
  request: IncomingMessage,
  oauthVerifier?: OAuthTokenVerifier
): Promise<Subject> {
  switch (config.auth.mode) {
    case "none":
      return localSubject(config);
    case "bearer":
      return authenticateBearer(config, request);
    case "cloudflare-access":
      return authenticateCloudflareAccess(config, request);
    case "oauth":
      if (!oauthVerifier) {
        throw new AppError("CONFIG_INVALID", "OAuth authentication requires an OAuth provider");
      }
      return authenticateOAuth(config, request, oauthVerifier);
  }
}

export async function authenticateOAuth(
  config: AppConfig,
  request: IncomingMessage,
  provider: OAuthTokenVerifier
): Promise<Subject> {
  const token = bearerToken(request);
  if (!token) throw new AppError("AUTHENTICATION_REQUIRED", "Bearer token is required");
  if (matchConfiguredBearer(config, request)) {
    return authenticateBearer(config, request);
  }
  return subjectFromAuthInfo(config, await provider.verifyAccessToken(token));
}
