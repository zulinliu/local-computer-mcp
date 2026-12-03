import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { AppError, errorMessage } from "../utils/errors.js";
import { failure, success } from "../utils/result.js";
import type { SecurityPolicy } from "../security/policy.js";
import type { ToolResultData } from "../types.js";
import type { ServerContext } from "../fs/fsTools.js";
import type { ShellManager } from "./shellManager.js";
import { visibleRoots } from "../security/policy.js";

function jsonToolResult(value: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
    structuredContent: value as unknown as Record<string, unknown>
  };
}

async function audited(
  context: ServerContext,
  tool: string,
  args: unknown,
  callback: () => Promise<ToolResultData>
) {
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
    result: result.error ? { code: result.error.code, message: result.error.message } : { ok: true },
    sessionId: context.mcpSessionId ?? null
  });
  return jsonToolResult(result);
}

const shellSelectionSchema = z.object({
  family: z.enum(["bash", "zsh", "posix", "pwsh", "powershell", "cmd"]).optional(),
  executable: z.string().optional(),
  login: z.boolean().optional(),
  profile: z.boolean().optional()
});

export function registerShellTools(
  server: McpServer,
  context: ServerContext,
  shellManager: ShellManager
): void {
  server.registerTool(
    "shell_start",
    {
      description: "Start a local process as a piped shell or argv session.",
      inputSchema: {
        cwd: z.string(),
        command: z.string().optional(),
        argv: z.array(z.string()).optional(),
        shell: shellSelectionSchema.optional(),
        background: z.boolean().optional(),
        callWaitTimeoutMs: z.number().int().min(1).optional(),
        hardTimeoutMs: z.number().int().min(1).optional(),
        env: z.record(z.string(), z.string()).optional()
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true }
    },
    async (args) =>
      audited(context, "shell_start", args, async () => {
        const session = await shellManager.start({
          ownerId: context.subject.id,
          cwd: args.cwd,
          command: args.command,
          argv: args.argv,
          shell: args.shell,
          background: args.background,
          callWaitTimeoutMs: args.callWaitTimeoutMs,
          hardTimeoutMs: args.hardTimeoutMs,
          env: args.env,
          sandboxMounts: visibleRoots(context.config, context.subject).map((root) => ({
            hostPath: root.realPath,
            containerPath: root.realPath,
            readOnly: root.mode === "ro"
          }))
        });
        return success(session, { sessionId: session.id });
      })
  );

  server.registerTool(
    "shell_read",
    {
      description: "Read incremental stdout/stderr events from a shell session.",
      inputSchema: {
        sessionId: z.string(),
        cursor: z.string().optional(),
        maxLines: z.number().int().min(1).optional()
      },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
    },
    async (args) =>
      audited(context, "shell_read", args, async () => {
        const cursor = args.cursor === undefined ? 0 : Number(args.cursor);
        if (!Number.isSafeInteger(cursor) || cursor < 0) {
          throw new AppError("PATH_INVALID", "cursor must be a non-negative integer byte offset");
        }
        const result = await shellManager.read(
          args.sessionId,
          context.subject.id,
          cursor,
          args.maxLines ?? context.config.shell.readDefaultLines
        );
        return success(result, {
          truncated: result.truncated,
          nextCursor: result.nextCursor,
          sessionId: args.sessionId
        });
      })
  );

  server.registerTool(
    "shell_write",
    {
      description: "Write a line or bytes followed by a newline to shell stdin.",
      inputSchema: {
        sessionId: z.string(),
        input: z.string()
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }
    },
    async (args) =>
      audited(context, "shell_write", args, async () =>
        success(await shellManager.write(args.sessionId, context.subject.id, args.input), { sessionId: args.sessionId })
      )
  );

  server.registerTool(
    "shell_kill",
    {
      description: "Terminate a server-managed shell session and its process tree.",
      inputSchema: {
        sessionId: z.string(),
        signal: z.string().optional()
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }
    },
    async (args) =>
      audited(context, "shell_kill", args, async () =>
        success(await shellManager.killSession(args.sessionId, (args.signal ?? "SIGTERM") as NodeJS.Signals, context.subject.id), {
          sessionId: args.sessionId
        })
      )
  );

  server.registerTool(
    "shell_list",
    {
      description: "List active and recently completed shell sessions.",
      inputSchema: {},
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
    },
    async () => audited(context, "shell_list", {}, async () => success(shellManager.list(context.subject.id)))
  );
}
