#!/usr/bin/env node
import { AppError } from "./utils/errors.js";
import { loadConfig, defaultConfigPath } from "./config/loader.js";
import { validateSecurityConfig } from "./security/policy.js";
import { runDoctor } from "./diagnostics/doctor.js";
import { createManagers, runHttpServer, runStdioServer } from "./server.js";
import { requireCloudflared, startQuickTunnel } from "./transport/tunnel.js";
import { LocalClientsStore } from "./security/oauthProvider.js";

interface CliOptions {
  config?: string;
  host?: string;
  port?: number;
  allowPublicInsecureTunnel?: boolean;
  riskAcceptedBy?: string;
  quick?: boolean;
  oauthName?: string;
}

function usage(): string {
  return `Usage:
  local-computer-mcp config validate [--config <path>]
  local-computer-mcp doctor [--config <path>]
  local-computer-mcp stdio [--config <path>]
  local-computer-mcp serve [--host 127.0.0.1] [--port 8787] [--config <path>]
  local-computer-mcp oauth create-client --name <name> [--redirect <uri>] [--config <path>]
  local-computer-mcp tunnel --quick [--host 127.0.0.1] [--port 8787] \\
      --allow-public-insecure-tunnel --risk-accepted-by <name> [--config <path>]
`;
}

function parseArgs(argv: string[]): { command: string | null; options: CliOptions } {
  const options: CliOptions = {};
  const positional: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]!;
    switch (value) {
      case "--config":
        options.config = requireValue(argv, ++index, value);
        break;
      case "--host":
        options.host = requireValue(argv, ++index, value);
        break;
      case "--port": {
        const parsed = Number(requireValue(argv, ++index, value));
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
          throw new AppError("CONFIG_INVALID", "--port must be an integer between 1 and 65535");
        }
        options.port = parsed;
        break;
      }
      case "--allow-public-insecure-tunnel":
        options.allowPublicInsecureTunnel = true;
        break;
      case "--risk-accepted-by":
        options.riskAcceptedBy = requireValue(argv, ++index, value);
        break;
      case "--quick":
        options.quick = true;
        break;
      case "--name":
        options.oauthName = requireValue(argv, ++index, value);
        break;
      case "--help":
      case "-h":
        process.stdout.write(`${usage()}\n`);
        process.exit(0);
        break;
      default:
        if (value.startsWith("--")) throw new AppError("CONFIG_INVALID", `Unknown option: ${value}`);
        positional.push(value);
        break;
    }
  }
  return { command: positional.shift() ?? null, options };
}

function requireValue(argv: string[], index: number, option: string): string {
  const value = argv[index];
  if (!value) throw new AppError("CONFIG_INVALID", `${option} requires a value`);
  return value;
}

function assertHttpBindRisk(
  host: string,
  options: CliOptions
): { acceptedBy: string; acceptedAt: string } {
  const normalized = host.toLowerCase();
  if (["127.0.0.1", "::1", "localhost"].includes(normalized)) {
    return { acceptedBy: "", acceptedAt: "" };
  }
  if (!options.allowPublicInsecureTunnel || !options.riskAcceptedBy) {
    throw new AppError(
      "REMOTE_INSECURE_NOT_ACCEPTED",
      "Non-loopback HTTP bind requires --allow-public-insecure-tunnel and --risk-accepted-by <name>"
    );
  }
  return {
    acceptedBy: options.riskAcceptedBy,
    acceptedAt: new Date().toISOString()
  };
}

function requireTunnelRisk(options: CliOptions): { acceptedBy: string; acceptedAt: string } {
  if (!options.allowPublicInsecureTunnel || !options.riskAcceptedBy) {
    throw new AppError(
      "REMOTE_INSECURE_NOT_ACCEPTED",
      "Public unauthenticated debugging requires --allow-public-insecure-tunnel and --risk-accepted-by <name>"
    );
  }
  return {
    acceptedBy: options.riskAcceptedBy!,
    acceptedAt: new Date().toISOString()
  };
}

async function main(): Promise<void> {
  const { command, options } = parseArgs(process.argv.slice(2));
  if (!command) {
    process.stdout.write(`${usage()}\n`);
    process.exitCode = 2;
    return;
  }

  if (command === "config" && options.config === undefined) {
    // The parser treats "config" as command and "validate" as positional later only for two-token syntax.
  }

  if (command === "config") {
    const subcommand = process.argv[process.argv.indexOf("config") + 1];
    if (subcommand !== "validate") throw new AppError("CONFIG_INVALID", "config supports only validate");
    const configPath = pathForConfig(options);
    const validated = await loadConfig(configPath, { createDirs: false });
    validateSecurityConfig(validated);
    process.stdout.write(JSON.stringify({ ok: true, configPath, server: validated.server, rootCount: validated.roots.length }, null, 2));
    process.stdout.write("\n");
    return;
  }

  const config = await loadConfig(pathForConfig(options));

  if (command === "doctor") {
    const report = await runDoctor(config);
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    if (!report.ok) process.exitCode = 1;
    return;
  }

  if (command === "oauth") {
    const subcommand = process.argv[process.argv.indexOf("oauth") + 1];
    if (subcommand !== "create-client") throw new AppError("CONFIG_INVALID", "oauth supports only create-client");
    const clientName = options.oauthName ?? "gemini";
    const redirectIndex = process.argv.indexOf("--redirect");
    const redirectUri = redirectIndex >= 0 ? process.argv[redirectIndex + 1] : "";
    const oauth = config.auth.oauth;
    if (!oauth) throw new AppError("CONFIG_INVALID", "auth.oauth is required; set auth.mode to oauth first");
    const uris = redirectUri ? [redirectUri, ...oauth.allowedRedirectUris] : oauth.allowedRedirectUris;
    const store = new LocalClientsStore(oauth.clientStoreFile, uris);
    const credentials = store.createClient(clientName, oauth.allowedRedirectUris);
    process.stdout.write(JSON.stringify({
      instructions: "Add these credentials in Gemini Cloud MCP settings",
      client_id: credentials.client_id,
      client_secret: credentials.client_secret,
      token_endpoint: `${oauth.issuerUrl}/token`,
      grant_type: "client_credentials"
    }, null, 2));
    return;
  }

  if (command === "stdio") {
    const managers = createManagers(config);
    await runStdioServer(config, managers);
    return;
  }

  if (command === "serve" || command === "tunnel") {
    const host = options.host ?? "127.0.0.1";
    const port = options.port ?? 8787;
    const bindRisk = assertHttpBindRisk(host, options);
    const remote = command === "tunnel" || bindRisk.acceptedBy !== "";
    if (remote && config.auth.mode === "none") {
      throw new AppError(
        "REMOTE_INSECURE_NOT_ACCEPTED",
        "Remote exposure requires auth.mode oauth, bearer, or cloudflare-access"
      );
    }
    if (command === "tunnel") {
      if (!options.quick) throw new AppError("CONFIG_INVALID", "tunnel currently supports only --quick");
      const tunnelRisk = requireTunnelRisk(options);
      config.remoteInsecure = {
        allowPublic: true,
        acceptedBy: tunnelRisk.acceptedBy,
        acceptedAt: tunnelRisk.acceptedAt
      };
      requireCloudflared();
      process.stderr.write(
        `WARNING: Starting a publicly reachable MCP server. Authentication is required, but configured commands can read/write files and execute shell commands.\n`
      );
    }
    if (bindRisk.acceptedBy) {
      config.remoteInsecure = {
        allowPublic: true,
        acceptedBy: bindRisk.acceptedBy,
        acceptedAt: bindRisk.acceptedAt
      };
      process.stderr.write(
        `WARNING: Binding HTTP to ${host} makes authenticated filesystem and shell tools reachable beyond loopback.\n`
      );
    }
    const managers = createManagers(config);
    const httpPromise = runHttpServer(config, managers, { host, port });
    if (command === "serve") {
      await httpPromise;
      return;
    }
    const httpServer = await httpPromise;
    const tunnel = await startQuickTunnel(port);
    if (tunnel.url) {
      httpServer.addAllowedHost(new URL(tunnel.url).hostname);
    }
    const tunnelChild = tunnel.child;
    void httpServer.closed.then(() => tunnelChild.kill("SIGTERM")).catch(() => {});
    process.stderr.write(`Remote insecure MCP URL: ${tunnel.url}\n`);
    process.stderr.write(`Risk accepted by: ${options.riskAcceptedBy}\n`);
    await new Promise<void>((resolve) => {
      const close = (): void => {
        tunnelChild.kill("SIGTERM");
        resolve();
      };
      process.once("SIGINT", close);
      process.once("SIGTERM", close);
      tunnelChild.once("close", () => resolve());
      void httpServer.closed.then(() => resolve());
    });
    return;
  }

  throw new AppError("CONFIG_INVALID", `Unknown command: ${command}\n${usage()}`);
}

function pathForConfig(options: CliOptions): string {
  return options.config ?? defaultConfigPath();
}

main().catch((error) => {
  process.stderr.write(`local-computer-mcp: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
