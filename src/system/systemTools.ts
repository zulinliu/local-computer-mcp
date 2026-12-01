import { execFile } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { errorMessage } from "../utils/errors.js";
import { failure, success } from "../utils/result.js";
import type { SecurityPolicy } from "../security/policy.js";
import { visibleRoots } from "../security/policy.js";
import { resolveExecutable, isWindows } from "../utils/fsPaths.js";
import { resolveRipgrep, type SearchManager } from "../search/searchManager.js";
import { resolveShell } from "../shell/shellResolver.js";
import type { ShellManager } from "../shell/shellManager.js";
import type { ServerContext } from "../fs/fsTools.js";
import type { ToolResultData } from "../types.js";

const execFileAsync = promisify(execFile);

function jsonToolResult(value: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
    structuredContent: value as unknown as Record<string, unknown>
  };
}

async function audited(context: ServerContext, tool: string, args: unknown, callback: () => Promise<ToolResultData>) {
  const started = Date.now();
  let result;
  try {
    context.policy.assertToolAllowed(context.subject, tool, args);
    result = await callback();
  } catch (error) {
    void context.audit.write({
      transport: context.transport,
      tool,
      args,
      subjectId: context.subject.id,
      decision: "error",
      durationMs: Date.now() - started,
      result: { message: errorMessage(error) },
      sessionId: context.mcpSessionId ?? null
    });
    return jsonToolResult(failure(error));
  }
  await context.audit.write({
    transport: context.transport,
    tool,
    args,
    subjectId: context.subject.id,
    decision: result.ok ? "allow" : "deny",
    durationMs: Date.now() - started,
    result: result.error ? { code: result.error.code } : { ok: true },
    sessionId: context.mcpSessionId ?? null
  });
  return jsonToolResult(result as unknown as Record<string, unknown>);
}

async function runProcess(command: string, args: string[]): Promise<{ stdout: string; stderr: string }> {
  const { stdout, stderr } = await execFileAsync(command, args, {
    timeout: 10_000,
    windowsHide: true,
    maxBuffer: 5 * 1024 * 1024,
    encoding: "utf8"
  });
  return { stdout, stderr };
}

export function registerSystemTools(
  server: McpServer,
  context: ServerContext,
  shellManager: ShellManager,
  _searchManager: SearchManager
): void {
  void _searchManager;
  server.registerTool(
    "system_info",
    {
      description: "Return server, platform, shell, root, ripgrep, cloudflared, and risk diagnostics.",
      inputSchema: {},
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
    },
    async () =>
      audited(context, "system_info", {}, async () => {
        const shell = await resolveShell(
          context.config.shell.defaultExecutable,
          context.config.shell.defaultFamily
        );
        let ripgrep: unknown;
        try {
          ripgrep = await resolveRipgrep(context.config);
        } catch (error) {
          ripgrep = { error: errorMessage(error) };
        }
        const cloudflared = resolveExecutable(isWindows() ? "cloudflared.exe" : "cloudflared");
        return success({
          server: context.config.server,
          platform: {
            platform: process.platform,
            arch: process.arch,
            release: os.release(),
            hostname: os.hostname(),
            cpus: os.cpus().length,
            totalMemoryBytes: os.totalmem(),
            freeMemoryBytes: os.freemem()
          },
          runtime: { node: process.version, executable: process.execPath, pid: process.pid },
          transport: context.transport,
          accountShell: shell.accountShell,
          resolvedShell: shell.selection,
          availableShells: shell.available,
          roots: visibleRoots(context.config, context.subject),
          ripgrep,
          cloudflared: cloudflared ? { path: cloudflared, source: "PATH" } : null,
          shellSpool: await shellManager.spoolUsage(),
          remoteInsecure: context.config.remoteInsecure,
          processPolicy: context.config.process
        });
      })
  );

  server.registerTool(
    "process_list",
    {
      description: "List operating-system processes using ps/tasklist.",
      inputSchema: { maxOutputBytes: z.number().int().min(1).max(1024 * 1024).optional() },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true }
    },
    async (args) =>
      audited(context, "process_list", args, async () => {
        const maxOutputBytes = args.maxOutputBytes ?? 256 * 1024;
        let stdout: string;
        if (isWindows()) {
          const result = await runProcess("tasklist", ["/FO", "CSV", "/NH"]);
          stdout = result.stdout;
        } else {
          const result = await runProcess("ps", ["-eo", "pid,ppid,user,%cpu,%mem,start,time,command"]);
          stdout = result.stdout;
        }
        const buffer = Buffer.from(stdout, "utf8");
        const truncated = buffer.length > maxOutputBytes;
        const text = buffer.subarray(0, maxOutputBytes).toString("utf8");
        return success(
          {
            output: text,
            outputEncoding: "utf8",
            format: isWindows() ? "tasklist-csv" : "ps-headers"
          },
          { truncated, warnings: truncated ? ["Process list output was truncated"] : [] }
        );
      })
  );

  server.registerTool(
    "process_kill",
    {
      description: "Kill a server-managed shell session by sessionId; external PID kill is disabled unless configured.",
      inputSchema: {
        sessionId: z.string().optional(),
        pid: z.number().int().optional(),
        signal: z.string().optional()
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true }
    },
    async (args) =>
      audited(context, "process_kill", args, async () => {
        const signal = (args.signal ?? "SIGTERM") as NodeJS.Signals;
        if (args.sessionId) {
          return success(await shellManager.killSession(args.sessionId, signal, context.subject.id), { sessionId: args.sessionId });
        }
        if (args.pid !== undefined) {
          await shellManager.killExternal(args.pid, signal, context.subject.id);
          return success({ pid: args.pid, killed: true }, { sessionId: null });
        }
        throw new Error("Either sessionId or pid is required");
      })
  );
}
