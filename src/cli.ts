#!/usr/bin/env node
import { AppError } from "./utils/errors.js";
import { loadConfig, defaultConfigPath } from "./config/loader.js";
import { parseConfig } from "./config/schema.js";
import { readRawConfig } from "./config/loader.js";
import { runDoctor } from "./diagnostics/doctor.js";
import { createManagers, runHttpServer, runStdioServer } from "./server.js";
import { requireCloudflared, startQuickTunnel } from "./transport/tunnel.js";

interface CliOptions {
  config?: string;
  host?: string;
  port?: number;
  allowPublicInsecureTunnel?: boolean;
  riskAcceptedBy?: string;
  quick?: boolean;
}

function usage(): string {
  return `Usage:
  local-computer-mcp config validate [--config <path>]
  local-computer-mcp doctor [--config <path>]
  local-computer-mcp stdio [--config <path>]
  local-computer-mcp serve [--host 127.0.0.1] [--port 8787] [--config <path>]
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

function assertLoopback(host: string): void {
  const normalized = host.toLowerCase();
  if (["127.0.0.1", "::1", "localhost"].includes(normalized)) return;
  throw new AppError(
    "REMOTE_INSECURE_NOT_ACCEPTED",
    "Only loopback HTTP binds are allowed without remote risk acceptance; use tunnel mode and its explicit flags"
  );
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
    const raw = readRawConfig(configPath);
    const parsed = parseConfig(raw);
    process.stdout.write(JSON.stringify({ ok: true, configPath, server: parsed.server, rootCount: parsed.roots.length }, null, 2));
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

  if (command === "stdio") {
    const managers = createManagers(config);
    await runStdioServer(config, managers);
    return;
  }

  if (command === "serve" || command === "tunnel") {
    const host = options.host ?? "127.0.0.1";
    const port = options.port ?? 8787;
    assertLoopback(host);
    if (command === "tunnel") {
      if (!options.quick) throw new AppError("CONFIG_INVALID", "tunnel currently supports only --quick");
      if (!options.allowPublicInsecureTunnel || !options.riskAcceptedBy) {
        throw new AppError(
          "REMOTE_INSECURE_NOT_ACCEPTED",
          "Public unauthenticated debugging requires --allow-public-insecure-tunnel and --risk-accepted-by <name>"
        );
      }
      requireCloudflared();
      process.stderr.write(
        `WARNING: Starting a public unauthenticated MCP server. It can read/write files and execute shell commands.\n`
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
