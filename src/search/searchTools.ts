import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { AppError, errorMessage } from "../utils/errors.js";
import { failure, success } from "../utils/result.js";
import type { SecurityPolicy } from "../security/policy.js";
import type { ServerContext } from "../fs/fsTools.js";
import type { SearchManager } from "./searchManager.js";
import type { ToolResultData } from "../types.js";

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

export function registerSearchTools(
  server: McpServer,
  context: ServerContext,
  searchManager: SearchManager
): void {
  server.registerTool(
    "search_start",
    {
      description: "Start a ripgrep-backed file or content search.",
      inputSchema: {
        path: z.string(),
        type: z.enum(["files", "content"]),
        pattern: z.string().default(""),
        isRegex: z.boolean().optional(),
        ignoreCase: z.boolean().optional(),
        includeGlobs: z.array(z.string()).optional(),
        excludeGlobs: z.array(z.string()).optional(),
        respectGitignore: z.boolean().optional(),
        includeHidden: z.boolean().optional(),
        maxResults: z.number().int().min(1).optional(),
        timeoutMs: z.number().int().min(1).optional()
      },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
    },
    async (args) =>
      audited(context, "search_start", args, async () => {
        if (args.type === "content" && !args.pattern) {
          throw new Error("pattern is required for content search");
        }
        const session = await searchManager.start({
          ownerId: context.subject.id,
          path: args.path,
          type: args.type,
          pattern: args.pattern,
          isRegex: args.isRegex,
          ignoreCase: args.ignoreCase,
          includeGlobs: args.includeGlobs,
          excludeGlobs: args.excludeGlobs,
          respectGitignore: args.respectGitignore ?? true,
          includeHidden: args.includeHidden ?? false,
          maxResults: args.maxResults ?? context.config.search.defaultMaxResults,
          timeoutMs: args.timeoutMs
        });
        return success(session, { sessionId: session.id });
      })
  );

  server.registerTool(
    "search_more",
    {
      description: "Read paginated ripgrep JSON events from a search session.",
      inputSchema: {
        sessionId: z.string(),
        cursor: z.string().optional(),
        maxResults: z.number().int().min(1).optional()
      },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
    },
    async (args) =>
      audited(context, "search_more", args, async () => {
        const cursor = args.cursor === undefined ? 0 : Number(args.cursor);
        if (!Number.isSafeInteger(cursor) || cursor < 0) {
          throw new AppError("PATH_INVALID", "cursor must be a non-negative integer byte offset");
        }
        const result = await searchManager.read(
          args.sessionId,
          context.subject.id,
          cursor,
          args.maxResults ?? context.config.search.defaultMaxResults
        );
        return success(result, {
          truncated: result.nextCursor !== null,
          nextCursor: result.nextCursor,
          sessionId: args.sessionId
        });
      })
  );

  server.registerTool(
    "search_stop",
    {
      description: "Stop a running search session.",
      inputSchema: { sessionId: z.string() },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }
    },
    async (args) =>
      audited(context, "search_stop", args, async () =>
        success(searchManager.stop(args.sessionId, context.subject.id), { sessionId: args.sessionId })
      )
  );
}
