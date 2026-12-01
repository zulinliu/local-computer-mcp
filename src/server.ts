import { randomUUID } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { AuditLogger } from "./audit/auditLogger.js";
import { registerFilesystemTools, type ServerContext } from "./fs/fsTools.js";
import { authenticateHttpRequest, localSubject } from "./security/auth.js";
import { SecurityPolicy, validateSecurityConfig } from "./security/policy.js";
import { registerSearchTools } from "./search/searchTools.js";
import { SearchManager } from "./search/searchManager.js";
import { ShellManager } from "./shell/shellManager.js";
import { registerShellTools } from "./shell/shellTools.js";
import { registerSystemTools } from "./system/systemTools.js";
import type { AppConfig } from "./config/loader.js";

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

export async function runHttpServer(
  config: AppConfig,
  managers: Managers,
  options: { host: string; port: number }
): Promise<{ port: number; close: () => Promise<void>; closed: Promise<void> }> {
  const { default: http } = await import("node:http");
  const sessions = new Map<string, HttpServerSession>();
  const policy = new SecurityPolicy(config);
  validateSecurityConfig(config);
  const sendUnauthorized = (response: ServerResponse, message: string): void => {
    response.writeHead(401, {
      "content-type": "application/json",
      ...(config.auth.mode === "bearer" ? { "www-authenticate": "Bearer" } : {})
    }).end(JSON.stringify({ error: message }));
  };
  const httpServer = http.createServer(async (request, response) => {
    try {
      const pathname = request.url ? new URL(request.url, "http://localhost").pathname : "";
      if (pathname === "/healthz") {
        response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: true }));
        return;
      }
      if (pathname !== "/mcp") {
        response.writeHead(404).end();
        return;
      }
      let subject;
      try {
        subject = await authenticateHttpRequest(config, request);
      } catch {
        sendUnauthorized(response, "authentication required");
        return;
      }
      const sessionId = request.headers["mcp-session-id"];
      const sessionIdValue = Array.isArray(sessionId) ? sessionId[0] : sessionId;
      if (request.method === "POST") {
        const body = await readBody(request);
        let parsedBody: unknown;
        try {
          parsedBody = JSON.parse(body);
        } catch {
          response.writeHead(400, { "content-type": "application/json" }).end(JSON.stringify({
            jsonrpc: "2.0",
            error: { code: -32700, message: "Parse error" },
            id: null
          }));
          return;
        }
        const message = parsedBody as { method?: string; id?: unknown; params?: { _meta?: { progressToken?: unknown } } };
        const existing = sessionIdValue ? sessions.get(sessionIdValue) : undefined;
        if (existing) {
          if (existing.subjectId !== subject.id) {
            sendUnauthorized(response, "authentication required");
            return;
          }
          await existing.transport.handleRequest(request, response, parsedBody);
          return;
        }
        if (message.method !== "initialize") {
          response.writeHead(400).end("Bad Request: missing MCP session");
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
        response.writeHead(404).end();
        return;
      }
      const session = sessions.get(sessionIdValue)!;
      if (session.subjectId !== subject.id) {
        sendUnauthorized(response, "authentication required");
        return;
      }
      if (request.method === "GET" || request.method === "DELETE") {
        await session.transport.handleRequest(request, response);
        return;
      }
      response.writeHead(405).end();
    } catch (error) {
      process.stderr.write(`HTTP error: ${String(error)}\n`);
      if (!response.headersSent) response.writeHead(500).end();
      else response.end();
    }
  });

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
  const port = address.port;
  const closed = new Promise<void>((resolve) => {
    httpServer.once("close", resolve);
  });
  process.stderr.write(
    `local-computer-mcp HTTP listening on http://${options.host}:${port}/mcp (${process.pid})\n`
  );
  return {
    port,
    closed,
    close: async () => {
      for (const session of sessions.values()) await session.transport.close().catch(() => {});
      await new Promise<void>((resolve, reject) => httpServer.close((error) => error ? reject(error) : resolve()));
    }
  };
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    size += buffer.length;
    if (size > 10 * 1024 * 1024) throw new Error("MCP request body exceeds 10 MiB");
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}
