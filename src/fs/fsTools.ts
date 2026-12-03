import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { AppError, errorMessage } from "../utils/errors.js";
import { failure, success } from "../utils/result.js";
import { containsPath, expandHome, pathKey, validatePathCharacters } from "../utils/fsPaths.js";
import { resolveAccessPath, requireRegularFile } from "./pathGuard.js";
import {
  advanceToCharacterBoundary,
  applyBlockEdits,
  readUtf8File,
  retreatToCharacterBoundary,
  strictDecodeUtf8
} from "./text.js";
import type { AppConfig } from "../config/loader.js";
import type { AuditLogger } from "../audit/auditLogger.js";
import type { SecurityPolicy } from "../security/policy.js";
import type { Subject, ToolResultData } from "../types.js";

export interface ServerContext {
  config: AppConfig;
  audit: AuditLogger;
  policy: SecurityPolicy;
  subject: Subject;
  transport: string;
  mcpSessionId?: string;
}

function jsonToolResult(value: unknown): {
  content: Array<{ type: "text"; text: string }>;
  structuredContent: Record<string, unknown>;
} {
  return {
    content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
    structuredContent: value as unknown as Record<string, unknown>
  };
}

async function audited(
  context: ServerContext,
  tool: string,
  args: unknown,
  callback: () => Promise<ToolResultData>
): Promise<ReturnType<typeof jsonToolResult>> {
  const started = Date.now();
  let result;
  try {
    context.policy.assertToolAllowed(context.subject, tool, args);
    result = await callback();
  } catch (error) {
    const failed = errorMessage(error);
    void context.audit.write({
      transport: context.transport,
      tool,
      args,
      subjectId: context.subject.id,
      decision: "error",
      durationMs: Date.now() - started,
      result: { message: failed },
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
  return jsonToolResult(result as unknown as Record<string, unknown>);
}

function parseByteCursor(cursor: string | undefined, max: number): number {
  if (!cursor) return 0;
  const value = Number(cursor);
  if (!Number.isSafeInteger(value) || value < 0 || value > max) {
    throw new AppError("PATH_INVALID", "cursor must be a valid byte offset");
  }
  return value;
}

async function inspectEntry(rootRealPath: string, rootPath: string, entryPath: string): Promise<void> {
  const info = await fs.lstat(entryPath);
  if (info.isSymbolicLink()) {
    const real = await fs.realpath(entryPath);
    if (!containsPath(rootRealPath, real)) {
      throw new AppError("SYMLINK_ESCAPE", `Directory traversal encountered a symlink outside root: ${entryPath}`);
    }
  }
  void rootPath;
}

function mimeForFile(name: string): string {
  const extension = path.extname(name).toLowerCase();
  const mapping: Record<string, string> = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".pdf": "application/pdf",
    ".wasm": "application/wasm"
  };
  return mapping[extension] ?? "application/octet-stream";
}

async function requireDirectory(target: string): Promise<void> {
  const info = await fs.lstat(target);
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new AppError("PATH_INVALID", `Path is not a directory: ${target}`);
  }
}

async function validateNoSymlinks(source: string): Promise<void> {
  const info = await fs.lstat(source);
  if (info.isSymbolicLink()) {
    throw new AppError("PATH_INVALID", `Symlinks are not allowed for this operation: ${source}`);
  }
  if (info.isDirectory()) {
    for (const entry of await fs.readdir(source, { withFileTypes: true })) {
      await validateNoSymlinks(path.join(source, entry.name));
    }
  }
}

async function copyRecursive(source: string, target: string): Promise<{ files: number; bytes: number }> {
  const sourceInfo = await fs.stat(source);
  if (sourceInfo.isFile()) {
    await fs.copyFile(source, target);
    return { files: 1, bytes: sourceInfo.size };
  }
  await fs.mkdir(target, { recursive: true });
  let files = 0;
  let bytes = 0;
  for (const entry of await fs.readdir(source, { withFileTypes: true })) {
    const nextSource = path.join(source, entry.name);
    const nextTarget = path.join(target, entry.name);
    const result = await copyRecursive(nextSource, nextTarget);
    files += result.files;
    bytes += result.bytes;
  }
  return { files, bytes };
}

function selectTargetRoot(
  context: ServerContext,
  sourcePath: string,
  targetPath: string
): void {
  const { config } = context;
  const sourceRoot = config.roots.find((root) =>
    containsPath(root.realPath, sourcePath) || containsPath(pathKey(root.requestedPath), pathKey(sourcePath))
  );
  const targetRoot = config.roots.find((root) =>
    containsPath(root.realPath, targetPath) || containsPath(pathKey(root.requestedPath), pathKey(targetPath))
  );
  if (!sourceRoot || !targetRoot) {
    throw new AppError("PATH_OUTSIDE_ROOT", "Source and target must both be inside allowed roots");
  }
  if (targetRoot.mode === "ro") {
    throw new AppError("ROOT_READ_ONLY", `Target root is read-only: ${targetRoot.name}`);
  }
}

export function registerFilesystemTools(server: McpServer, context: ServerContext): void {
  server.registerTool(
    "fs_list",
    {
      description: "List direct children of a directory inside an allowed root.",
      inputSchema: {
        path: z.string(),
        maxEntries: z.number().int().min(1).max(10_000).optional(),
        cursor: z.string().optional()
      },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
    },
    async (args) =>
      audited(context, "fs_list", args, async () => {
        const access = await resolveAccessPath(context.config, args.path, { mustExist: true });
        const info = await fs.stat(access.realPath);
        if (!info.isDirectory()) throw new AppError("PATH_INVALID", `Path is not a directory: ${access.realPath}`);
        const maxEntries = args.maxEntries ?? 1000;
        const cursor = args.cursor ? Number(args.cursor) : 0;
        if (!Number.isSafeInteger(cursor) || cursor < 0) throw new AppError("PATH_INVALID", "Invalid cursor");
        const entries = await fs.readdir(access.realPath, { withFileTypes: true });
        entries.sort((left, right) => left.name.localeCompare(right.name, "en", { sensitivity: "variant" }));
        const start = cursor;
        const end = Math.min(entries.length, start + maxEntries);
        const data = [];
        for (const entry of entries.slice(start, end)) {
          const entryPath = path.join(access.realPath, entry.name);
          const entryInfo = await fs.lstat(entryPath);
          data.push({
            name: entry.name,
            path: entryPath,
            type: entry.isDirectory() ? "directory" : entry.isSymbolicLink() ? "symlink" : entry.isFile() ? "file" : "other",
            size: entryInfo.isFile() ? entryInfo.size : null,
            modifiedAt: entryInfo.mtime.toISOString()
          });
        }
        return success(data, {
          truncated: end < entries.length,
          nextCursor: end < entries.length ? String(end) : null,
          warnings: entries.length > maxEntries ? ["Directory listing is offset-based and is not a snapshot"] : []
        });
      })
  );

  server.registerTool(
    "fs_tree",
    {
      description: "Return a bounded recursive directory tree.",
      inputSchema: {
        path: z.string(),
        depth: z.number().int().min(1).max(16).optional(),
        maxEntries: z.number().int().min(1).max(20_000).optional()
      },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
    },
    async (args) =>
      audited(context, "fs_tree", args, async () => {
        const access = await resolveAccessPath(context.config, args.path, { mustExist: true });
        const info = await fs.stat(access.realPath);
        if (!info.isDirectory()) throw new AppError("PATH_INVALID", `Path is not a directory: ${access.realPath}`);
        const depth = args.depth ?? 6;
        const maxEntries = args.maxEntries ?? 5000;
        let visited = 0;
        let truncated = false;
        const warnings: string[] = [];

        async function walk(current: string, level: number): Promise<unknown[]> {
          const result: unknown[] = [];
          if (level > depth) return result;
          const entries = await fs.readdir(current, { withFileTypes: true });
          entries.sort((left, right) => left.name.localeCompare(right.name));
          for (const entry of entries) {
            if (visited >= maxEntries) {
              truncated = true;
              warnings.push("Tree traversal stopped at maxEntries; result is not a complete snapshot");
              break;
            }
            visited += 1;
            const entryPath = path.join(current, entry.name);
            await inspectEntry(access.root.realPath, access.root.path, entryPath);
            const child: Record<string, unknown> = {
              name: entry.name,
              path: entryPath,
              type: entry.isDirectory() ? "directory" : entry.isSymbolicLink() ? "symlink" : entry.isFile() ? "file" : "other"
            };
            if (entry.isDirectory()) child.children = await walk(entryPath, level + 1);
            result.push(child);
          }
          return result;
        }

        return success({ root: access.realPath, entries: await walk(access.realPath, 1) }, {
          truncated,
          warnings
        });
      })
  );

  server.registerTool(
    "fs_stat",
    {
      description: "Get metadata for a file, directory, or symlink.",
      inputSchema: { path: z.string() },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
    },
    async (args) =>
      audited(context, "fs_stat", args, async () => {
        const access = await resolveAccessPath(context.config, args.path, { mustExist: true });
        const linkInfo = await fs.lstat(access.realPath);
        const targetInfo = await fs.stat(access.realPath);
        return success({
          path: access.requestedPath,
          realPath: access.realPath,
          type: linkInfo.isDirectory() ? "directory" : linkInfo.isSymbolicLink() ? "symlink" : linkInfo.isFile() ? "file" : "other",
          size: targetInfo.size,
          createdAt: targetInfo.birthtime.toISOString(),
          modifiedAt: targetInfo.mtime.toISOString(),
          accessedAt: targetInfo.atime.toISOString(),
          mode: targetInfo.mode,
          uid: targetInfo.uid,
          gid: targetInfo.gid
        });
      })
  );

  server.registerTool(
    "fs_read_text",
    {
      description: "Read strict UTF-8 text with byte-offset pagination.",
      inputSchema: {
        path: z.string(),
        cursor: z.string().optional(),
        maxBytes: z.number().int().min(1).optional()
      },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
    },
    async (args) =>
      audited(context, "fs_read_text", args, async () => {
        const access = await resolveAccessPath(context.config, args.path, { mustExist: true });
        await requireRegularFile(access.realPath);
        const info = await fs.stat(access.realPath);
        if (info.size > context.config.fs.readMaxFileSizeBytes) {
          throw new AppError("FILE_TOO_LARGE", `File exceeds readMaxFileSizeBytes: ${info.size}`);
        }
        const buffer = await fs.readFile(access.realPath);
        const decoded = strictDecodeUtf8(buffer);
        const contentOffset = decoded.hasBom ? 3 : 0;
        const payload = decoded.hasBom ? buffer.subarray(3) : buffer;
        const rawCursor = parseByteCursor(args.cursor, buffer.length);
        const payloadCursor = Math.max(0, rawCursor - contentOffset);
        const start = advanceToCharacterBoundary(payload, payloadCursor);
        const responseLimit = context.config.fs.readResponseLimitBytes;
        const requestedMax = Math.min(args.maxBytes ?? responseLimit, responseLimit);
        const rawEnd = Math.min(payload.length, start + requestedMax);
        let end = retreatToCharacterBoundary(payload, rawEnd);
        if (end <= start && start < payload.length) {
          end = advanceToCharacterBoundary(payload, start + 1);
        }
        const text = new TextDecoder("utf-8", { fatal: true }).decode(payload.subarray(start, end));
        const nextCursor = end < payload.length ? String(end + contentOffset) : null;
        return success(
          {
            path: access.requestedPath,
            realPath: access.realPath,
            hasBom: decoded.hasBom,
            content: text,
            byteStart: start + contentOffset,
            byteEnd: end + contentOffset,
            totalBytes: buffer.length
          },
          {
            truncated: nextCursor !== null,
            nextCursor
          }
        );
      })
  );

  server.registerTool(
    "fs_read_media",
    {
      description: "Read a bounded binary/media file as base64.",
      inputSchema: { path: z.string() },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
    },
    async (args) =>
      audited(context, "fs_read_media", args, async () => {
        const access = await resolveAccessPath(context.config, args.path, { mustExist: true });
        await requireRegularFile(access.realPath);
        const info = await fs.stat(access.realPath);
        if (info.size > context.config.fs.readResponseLimitBytes) {
          throw new AppError("FILE_TOO_LARGE", `Media file exceeds fs.readResponseLimitBytes: ${info.size}`);
        }
        const buffer = await fs.readFile(access.realPath);
        const mime = mimeForFile(access.realPath);
        return success({
          path: access.requestedPath,
          realPath: access.realPath,
          mime,
          base64: buffer.toString("base64"),
          bytes: buffer.length
        });
      })
  );

  server.registerTool(
    "fs_write_file",
    {
      description: "Atomically write strict UTF-8 text to a file.",
      inputSchema: {
        path: z.string(),
        content: z.string(),
        expectedSha256: z.string().optional(),
        createDirectories: z.boolean().optional()
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }
    },
    async (args) =>
      audited(context, "fs_write_file", args, async () => {
        if (Buffer.byteLength(args.content, "utf8") > context.config.fs.writeRequestLimitBytes) {
          throw new AppError("WRITE_TOO_LARGE", "Content exceeds fs.writeRequestLimitBytes");
        }
        const access = await resolveAccessPath(context.config, args.path, { mode: "rw" });
        const parent = path.dirname(access.realPath);
        if (args.createDirectories) await fs.mkdir(parent, { recursive: true });
        else await fs.access(parent);
        await requireDirectory(parent);
        let existingMode: number | undefined;
        if (access.exists) {
          const existingStat = await fs.stat(access.realPath);
          existingMode = existingStat.mode & 0o777;
          const existing = await fs.readFile(access.realPath);
          const currentHash = (await import("node:crypto")).createHash("sha256").update(existing).digest("hex");
          if (args.expectedSha256 && currentHash !== args.expectedSha256.toLowerCase()) {
            throw new AppError("OPERATION_FAILED", "expectedSha256 does not match current file", {
              expected: args.expectedSha256,
              actual: currentHash
            });
          }
        } else if (args.expectedSha256) {
          throw new AppError("OPERATION_FAILED", "expectedSha256 was provided but target file does not exist", {
            expected: args.expectedSha256
          });
        }
        const temporary = path.join(parent, `.${path.basename(access.realPath)}.${randomUUID()}.tmp`);
        const payload = Buffer.from(args.content, "utf8");
        const handle = await fs.open(temporary, "wx", existingMode ?? 0o666);
        try {
          await handle.writeFile(payload);
          if (existingMode !== undefined && process.platform !== "win32") {
            await handle.chmod(existingMode);
          }
          await handle.sync();
        } finally {
          await handle.close();
        }
        try {
          await fs.rename(temporary, access.realPath);
        } catch (error) {
          await fs.unlink(temporary).catch(() => {});
          throw error;
        }
        return success({
          path: access.requestedPath,
          realPath: access.realPath,
          bytes: payload.length
        });
      })
  );

  server.registerTool(
    "fs_create_directory",
    {
      description: "Create a directory and missing parents inside an allowed root.",
      inputSchema: { path: z.string() },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
    },
    async (args) =>
      audited(context, "fs_create_directory", args, async () => {
        const access = await resolveAccessPath(context.config, args.path, { mode: "rw" });
        await fs.mkdir(access.realPath, { recursive: true });
        return success({ path: access.requestedPath, realPath: access.realPath });
      })
  );

  server.registerTool(
    "fs_delete",
    {
      description: "Delete a file or empty directory; recursive deletion requires explicit consent in the call.",
      inputSchema: {
        path: z.string(),
        recursive: z.boolean().optional()
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }
    },
    async (args) =>
      audited(context, "fs_delete", args, async () => {
        const access = await resolveAccessPath(context.config, args.path, { mode: "rw", mustExist: true });
        const info = await fs.lstat(access.realPath);
        if (info.isSymbolicLink()) {
          throw new AppError("PATH_INVALID", "Deleting symlinks is not supported in MVP; remove it with an explicit platform command");
        }
        if (info.isDirectory() && args.recursive) {
          await validateNoSymlinks(access.realPath);
          await fs.rm(access.realPath, { recursive: true, force: false });
        } else if (info.isDirectory()) {
          await fs.rmdir(access.realPath);
        } else {
          await fs.unlink(access.realPath);
        }
        return success({ path: access.requestedPath, deleted: true });
      })
  );

  server.registerTool(
    "fs_edit_blocks",
    {
      description: "Apply unique exact-text replacements and return a unified diff.",
      inputSchema: {
        path: z.string(),
        edits: z.array(z.object({ oldText: z.string(), newText: z.string() })).min(1),
        dryRun: z.boolean().optional(),
        expectedSha256: z.string().optional()
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }
    },
    async (args) =>
      audited(context, "fs_edit_blocks", args, async () => {
        const access = await resolveAccessPath(context.config, args.path, { mode: "rw", mustExist: true });
        await requireRegularFile(access.realPath);
        const info = await fs.stat(access.realPath);
        if (info.size > context.config.fs.readMaxFileSizeBytes) {
          throw new AppError("FILE_TOO_LARGE", "File exceeds fs.readMaxFileSizeBytes for editing");
        }
        const currentBuffer = await fs.readFile(access.realPath);
        const currentHash = (await import("node:crypto")).createHash("sha256").update(currentBuffer).digest("hex");
        if (args.expectedSha256 && currentHash !== args.expectedSha256.toLowerCase()) {
          throw new AppError("OPERATION_FAILED", "expectedSha256 does not match current file", {
            expected: args.expectedSha256,
            actual: currentHash
          });
        }
        const decoded = strictDecodeUtf8(currentBuffer);
        const hasBom = decoded.hasBom;
        const edited = applyBlockEdits(decoded.content, args.edits);
        const payload = Buffer.concat([Buffer.from(hasBom ? [0xef, 0xbb, 0xbf] : []), Buffer.from(edited.content, "utf8")]);
        if (payload.length > context.config.fs.writeRequestLimitBytes) {
          throw new AppError("WRITE_TOO_LARGE", "Edited content exceeds fs.writeRequestLimitBytes");
        }
        if (!args.dryRun) {
          const existingMode = info.mode & 0o777;
          const parent = path.dirname(access.realPath);
          const temporary = path.join(parent, `.${path.basename(access.realPath)}.${randomUUID()}.tmp`);
          const handle = await fs.open(temporary, "wx", existingMode);
          try {
            await handle.writeFile(payload);
            if (process.platform !== "win32") {
              await handle.chmod(existingMode);
            }
            await handle.sync();
          } finally {
            await handle.close();
          }
          try {
            await fs.rename(temporary, access.realPath);
          } catch (error) {
            await fs.unlink(temporary).catch(() => {});
            throw error;
          }
        }
        const diffTruncated = edited.diff.length > 100_000;
        const displayDiff = diffTruncated ? `${edited.diff.slice(0, 100_000)}\n... [diff truncated]` : edited.diff;
        return success({
          path: access.requestedPath,
          realPath: access.realPath,
          replacements: edited.replacements,
          diff: displayDiff,
          dryRun: args.dryRun ?? false
        }, { truncated: diffTruncated, warnings: diffTruncated ? ["Diff was truncated for display"] : [] });
      })
  );

  server.registerTool(
    "fs_copy",
    {
      description: "Copy a file or directory recursively inside allowed roots.",
      inputSchema: {
        source: z.string(),
        target: z.string(),
        overwrite: z.boolean().optional()
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }
    },
    async (args) =>
      audited(context, "fs_copy", args, async () => {
        const source = await resolveAccessPath(context.config, args.source, { mustExist: true });
        const target = await resolveAccessPath(context.config, args.target, { mode: "rw" });
        selectTargetRoot(context, source.realPath, target.realPath);
        const sourceKey = pathKey(source.realPath);
        const targetKey = pathKey(target.realPath);
        if (sourceKey === targetKey) {
          throw new AppError("PATH_INVALID", "Source and target cannot be the same path");
        }
        if (containsPath(sourceKey, targetKey)) {
          throw new AppError("PATH_INVALID", "Cannot copy a directory into itself");
        }
        if (containsPath(targetKey, sourceKey)) {
          throw new AppError("PATH_INVALID", "Cannot overwrite a parent directory with its own child");
        }
        const targetExists = await fs.lstat(target.realPath).then(() => true).catch(() => false);
        if (targetExists && !args.overwrite) throw new AppError("PATH_EXISTS", `Target exists: ${target.realPath}`);
        await validateNoSymlinks(source.realPath);
        if (targetExists) {
          await validateNoSymlinks(target.realPath);
          await fs.rm(target.realPath, { recursive: true, force: true });
        }
        const copied = await copyRecursive(source.realPath, target.realPath);
        return success({ source: source.realPath, target: target.realPath, ...copied });
      })
  );

  server.registerTool(
    "fs_move",
    {
      description: "Move or rename a file/directory, with a cross-device copy fallback.",
      inputSchema: {
        source: z.string(),
        target: z.string(),
        overwrite: z.boolean().optional()
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }
    },
    async (args) =>
      audited(context, "fs_move", args, async () => {
        const source = await resolveAccessPath(context.config, args.source, { mode: "rw", mustExist: true });
        const target = await resolveAccessPath(context.config, args.target, { mode: "rw" });
        selectTargetRoot(context, source.realPath, target.realPath);
        const sourceKey = pathKey(source.realPath);
        const targetKey = pathKey(target.realPath);
        if (sourceKey === targetKey) {
          throw new AppError("PATH_INVALID", "Source and target cannot be the same path");
        }
        if (containsPath(sourceKey, targetKey)) {
          throw new AppError("PATH_INVALID", "Cannot move a directory into itself");
        }
        if (containsPath(targetKey, sourceKey)) {
          throw new AppError("PATH_INVALID", "Cannot overwrite a parent directory with its own child");
        }
        const targetExists = await fs.lstat(target.realPath).then(() => true).catch(() => false);
        if (targetExists && !args.overwrite) throw new AppError("PATH_EXISTS", `Target exists: ${target.realPath}`);
        await validateNoSymlinks(source.realPath);
        if (targetExists) {
          await validateNoSymlinks(target.realPath);
          const targetStat = await fs.lstat(target.realPath);
          if (targetStat.isDirectory()) {
            await fs.rm(target.realPath, { recursive: true, force: true });
          }
        }
        try {
          await fs.rename(source.realPath, target.realPath);
          return success({ source: source.realPath, target: target.realPath, method: "rename" });
        } catch (error) {
          const filesystemError = error as NodeJS.ErrnoException;
          if (filesystemError.code !== "EXDEV") throw error;
        }
        if (targetExists) {
          await fs.rm(target.realPath, { recursive: true, force: true });
        }
        const copied = await copyRecursive(source.realPath, target.realPath);
        await fs.rm(source.realPath, { recursive: true, force: false });
        return success({ source: source.realPath, target: target.realPath, method: "copy-delete", ...copied });
      })
  );
}
