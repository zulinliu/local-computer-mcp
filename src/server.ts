import { randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { NextFunction, Request, Response } from "express";
import express from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import {
  createOAuthMetadata,
  getOAuthProtectedResourceMetadataUrl,
  mcpAuthMetadataRouter,
  mcpAuthRouter
} from "@modelcontextprotocol/sdk/server/auth/router.js";
import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import { AuditLogger } from "./audit/auditLogger.js";
import { registerFilesystemTools, type ServerContext } from "./fs/fsTools.js";
import { authenticateHttpRequest, matchConfiguredBearer, localSubject } from "./security/auth.js";
import { LocalClientsStore, LocalOAuthProvider, OAuthCompositeVerifier, subjectFromAuthInfo } from "./security/oauthProvider.js";
import { SecurityPolicy, validateSecurityConfig } from "./security/policy.js";
import { registerSearchTools } from "./search/searchTools.js";
import { SearchManager } from "./search/searchManager.js";
import { ShellManager } from "./shell/shellManager.js";
import { registerShellTools } from "./shell/shellTools.js";
import { registerSystemTools } from "./system/systemTools.js";
import type { AppConfig } from "./config/loader.js";
import type { Subject } from "./types.js";

export interface Managers {
  search: SearchManager;
  shell: ShellManager;
}

export function createManagers(config: AppConfig): Managers {
  return {
    search: new SearchManager(config),
    shell: new ShellManager(config)
  };
}

function createMcpServer(context: ServerContext, managers: Managers): McpServer {
  const server = new McpServer(
    { name: context.config.server.name, version: context.config.server.version },
    { capabilities: { tools: {} } }
  );
  registerFilesystemTools(server, context);
  registerShellTools(server, context, managers.shell);
  registerSearchTools(server, context, managers.search);
  registerSystemTools(server, context, managers.shell, managers.search);
  return server;
}

export async function runStdioServer(config: AppConfig, managers: Managers): Promise<void> {
  validateSecurityConfig(config);
  const context: ServerContext = {
    config,
    audit: new AuditLogger(
      config.logDir,
      config.audit.enabled,
      config.audit.maxFileSizeBytes,
      config.audit.maxFiles
    ),
    policy: new SecurityPolicy(config),
    subject: localSubject(config),
    transport: "stdio",
    mcpSessionId: "stdio"
  };
  const server = createMcpServer(context, managers);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write(`local-computer-mcp listening on stdio (${process.pid})\n`);
}

interface HttpServerSession {
  transport: StreamableHTTPServerTransport;
  server: McpServer;
  subjectId: string;
}

interface AuthenticatedRequest extends Request {
  subject?: Subject;
}

export async function runHttpServer(
  config: AppConfig,
  managers: Managers,
  options: { host: string; port: number }
): Promise<{ port: number; close: () => Promise<void>; closed: Promise<void> }> {
  const sessions = new Map<string, HttpServerSession>();
  const policy = new SecurityPolicy(config);
  validateSecurityConfig(config);
  const allowedHosts: string[] = [];
  allowedHosts.push("127.0.0.1", "localhost");
  if (config.auth.mode === "oauth" && config.auth.oauth?.issuerUrl) {
    try {
      allowedHosts.push(new URL(config.auth.oauth.issuerUrl).hostname);
    } catch {
      // issuer URL validation happens in config loader; ignore parse errors here
    }
  }
  const app = createMcpExpressApp({ host: options.host, allowedHosts: allowedHosts.length > 0 ? allowedHosts : undefined });
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "10mb" }));
  app.use(express.urlencoded({ extended: false }));

  app.use((request: Request, response: Response, next: NextFunction): void => {
    response.setHeader("Access-Control-Allow-Origin", "*");
    response.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, Mcp-Session-Id");
    response.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    if (request.method === "OPTIONS") {
      response.status(204).end();
      return;
    }
    next();
  });

  app.get("/healthz", (_request, response) => {
    response.status(200).type("application/json").send({ ok: true });
  });

  app.post("/authorize", (request: Request, _response: Response, next: NextFunction): void => {
    request.body = {
      ...(request.query as Record<string, string>),
      ...(typeof request.body === "object" && request.body ? request.body : {})
    };
    next();
  });

  if (config.auth.mode === "oauth") {
    const oauth = config.auth.oauth;
    if (!oauth) throw new Error("OAuth mode requires auth.oauth");
    const provider = new LocalOAuthProvider(config, oauth);
    app.post("/authorize/consent", express.urlencoded({ extended: false }), (request: Request, response: Response) => {
      const consentId = typeof request.query.consent_id === "string" ? request.query.consent_id : "";
      const decision = typeof request.query.decision === "string" ? request.query.decision : "";
      try {
        provider.handleConsent(consentId, decision, response);
      } catch (error) {
        response.status(400).type("html").send(`<p>Authorization failed: ${error instanceof Error ? error.message : "unknown error"}</p>`);
      }
    });
    const issuerUrl = new URL(oauth.issuerUrl);
    const resourceServerUrl = new URL(oauth.issuerUrl);
    resourceServerUrl.pathname = "/mcp";
    const scopesSupported = oauth.defaultScopes ?? config.security.defaultScopes;
    app.use("/token", express.urlencoded({ extended: false }), async (request: Request, response: Response, next: NextFunction) => {
      if (request.method !== "POST" || request.body?.grant_type !== "client_credentials") { next(); return; }
      const clientId = typeof request.body?.client_id === "string" ? request.body.client_id : "";
      const clientSecret = typeof request.body?.client_secret === "string" ? request.body.client_secret : "";
      if (!clientId || !clientSecret) {
        response.status(400).json({ error: "invalid_request", error_description: "client_id and client_secret are required" });
        return;
      }
      const clientsStore = provider.clientsStore;
      if (!(clientsStore instanceof LocalClientsStore) || !clientsStore.verifyClientSecret(clientId, clientSecret)) {
        response.status(401).json({ error: "invalid_client", error_description: "Invalid client credentials" });
        return;
      }
      const client = await clientsStore.getClient(clientId);
      if (!client) {
        response.status(401).json({ error: "invalid_client", error_description: "Unknown client" });
        return;
      }
      const tokens = provider.issueClientCredentialsTokens(clientId, client as unknown as Record<string, unknown>);
      response.status(200).json(tokens);
    });
    app.use(mcpAuthMetadataRouter({
      oauthMetadata: {
        ...createOAuthMetadata({ provider, issuerUrl, scopesSupported }),
        grant_types_supported: ["authorization_code", "refresh_token", "client_credentials"]
      },
      resourceServerUrl,
      scopesSupported,
      resourceName: config.server.name
    }));
    app.use(mcpAuthRouter({ provider, issuerUrl, scopesSupported }));
    app.use(requireBearerAuth({
      verifier: new OAuthCompositeVerifier(config, provider),
      resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(resourceServerUrl)
    }));
  } else {
    app.use(async (request: Request, response: Response, next: NextFunction): Promise<void> => {
      try {
        if (request.path === "/mcp") {
          const authenticated = request as AuthenticatedRequest;
          if (config.auth.mode === "bearer") {
            const configured = matchConfiguredBearer(config, request);
            if (configured) {
              authenticated.subject = configured;
              next();
              return;
            }
          }
          if (!authenticated.subject) {
            authenticated.subject = await authenticateHttpRequest(config, request);
          }
        }
        next();
      } catch {
        response.setHeader("WWW-Authenticate", "Bearer");
        response.status(401).type("application/json").send({ error: "authentication required" });
      }
    });
  }

  const mcpHandler = async (request: Request, response: Response): Promise<void> => {
    try {
      const authenticated = request as AuthenticatedRequest;
      const subject = config.auth.mode === "oauth" && request.auth
        ? subjectFromAuthInfo(config, request.auth)
        : authenticated.subject;
      if (!subject) throw new Error("Authentication middleware did not run");

      const sessionId = request.headers["mcp-session-id"];
      const sessionIdValue = Array.isArray(sessionId) ? sessionId[0] : sessionId;
      if (request.method === "POST") {
        const parsedBody = request.body;
        if (!parsedBody || typeof parsedBody !== "object" || Array.isArray(parsedBody)) {
          response.status(400).type("application/json").send({
            jsonrpc: "2.0",
            error: { code: -32700, message: "Parse error" },
            id: null
          });
          return;
        }

        const existing = sessionIdValue ? sessions.get(sessionIdValue) : undefined;
        if (existing) {
          if (existing.subjectId !== subject.id) {
            response.status(401).type("application/json").send({ error: "authentication required" });
            return;
          }
          await existing.transport.handleRequest(request, response, parsedBody);
          return;
        }

        const message = parsedBody as {
          method?: string;
          id?: unknown;
          params?: { _meta?: { progressToken?: unknown } };
        };
        if (message.method !== "initialize") {
          response.status(400).send("Bad Request: missing MCP session");
          return;
        }

        const audit = new AuditLogger(
          config.logDir,
          config.audit.enabled,
          config.audit.maxFileSizeBytes,
          config.audit.maxFiles
        );
        const context: ServerContext = {
          config,
          audit,
          policy,
          subject,
          transport: "http",
          mcpSessionId: "pending"
        };
        const server = createMcpServer(context, managers);
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (newSessionId) => {
            context.mcpSessionId = newSessionId;
            sessions.set(newSessionId, { transport, server, subjectId: subject.id });
            process.stderr.write(`local-computer-mcp HTTP session initialized: ${newSessionId}\n`);
          }
        });
        transport.onclose = () => {
          const closedId = transport.sessionId;
          if (closedId) sessions.delete(closedId);
          void server.close();
        };
        await server.connect(transport);
        await transport.handleRequest(request, response, parsedBody);
        return;
      }

      if (!sessionIdValue || !sessions.has(sessionIdValue)) {
        response.status(404).end();
        return;
      }
      const session = sessions.get(sessionIdValue)!;
      if (session.subjectId !== subject.id) {
        response.status(401).type("application/json").send({ error: "authentication required" });
        return;
      }
      if (request.method === "GET" || request.method === "DELETE") {
        await session.transport.handleRequest(request, response);
        return;
      }
      response.status(405).end();
    } catch (error) {
      process.stderr.write(`HTTP error: ${String(error)}\n`);
      if (!response.headersSent) response.status(500).end();
      else response.end();
    }
  };

  app.all("/mcp", mcpHandler);
  app.use((_request, response) => {
    response.status(404).end();
  });

  const httpServer = http.createServer(app);
  httpServer.on("clientError", (_error, socket) => {
    socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
  });

  const address = await new Promise<AddressInfo>((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(options.port, options.host, () => {
      const listenAddress = httpServer.address();
      if (listenAddress && typeof listenAddress === "object") resolve(listenAddress);
      else reject(new Error("HTTP server has no listen address"));
    });
  });
  const closed = new Promise<void>((resolve) => {
    httpServer.once("close", resolve);
  });
  process.stderr.write(
    `local-computer-mcp HTTP listening on http://${options.host}:${address.port}/mcp (${process.pid})\n`
  );
  return {
    port: address.port,
    closed,
    close: async () => {
      for (const session of sessions.values()) await session.transport.close().catch(() => {});
      await new Promise<void>((resolve, reject) => {
        httpServer.close((error) => error ? reject(error) : resolve());
      });
    }
  };
}
