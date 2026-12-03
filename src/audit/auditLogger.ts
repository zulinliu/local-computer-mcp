import { appendFile, readdir, rename, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

export interface AuditInput {
  subjectId?: string;
  transport: string;
  tool: string;
  args: unknown;
  decision: "allow" | "deny" | "error";
  durationMs: number;
  result: unknown;
  sessionId?: string | null;
}

function redactString(value: string): string {
  let redacted = value
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, "[REDACTED]")
    .replace(/AKIA[0-9A-Z]{16}/g, "[REDACTED]")
    .replace(/AIza[0-9A-Za-z_-]{30,}/g, "[REDACTED]")
    .replace(/xox[baprs]-[A-Za-z0-9-]{10,}/g, "[REDACTED]")
    .replace(/(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{10,}/g, "[REDACTED]")
    .replace(/gh[pousr]_[A-Za-z0-9_]{10,}/g, "[REDACTED]")
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]{10,}/gi, "Bearer [REDACTED]");
  if (redacted.includes("://") && redacted.includes("@")) {
    redacted = redacted.replace(/\b([a-z][a-z0-9+.-]{0,31}:\/\/)[^/@:\s]+(?::[^@\s]+)?@/gi, "$1[REDACTED]@");
  }
  if (redacted.includes("PRIVATE KEY-----")) {
    redacted = redacted.replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/g, "[REDACTED]");
  }
  return redacted.length > 8192 ? `${redacted.slice(0, 8192)}...` : redacted;
}

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 5) return "[DEPTH_LIMIT]";
  if (typeof value === "string") return redactString(value);
  if (Array.isArray(value)) return value.slice(0, 100).map((item) => redact(item, depth + 1));
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (/authorization|cookie|password|secret|token|privatekey/i.test(key)) {
        output[key] = "[REDACTED]";
      } else {
        output[key] = redact(item, depth + 1);
      }
    }
    return output;
  }
  return value;
}

export class AuditLogger {
  constructor(
    private readonly logDir: string,
    private readonly enabled = true,
    private readonly maxFileSizeBytes = 10 * 1024 * 1024,
    private readonly maxFiles = 5
  ) {}

  async write(input: AuditInput): Promise<void> {
    if (!this.enabled) return;
    const record = {
      ts: new Date().toISOString(),
      subjectId: input.subjectId ?? null,
      transport: input.transport,
      tool: input.tool,
      args: redact(input.args),
      decision: input.decision,
      durationMs: input.durationMs,
      sessionId: input.sessionId ?? null,
      resultSummary: redact(input.result),
      eventId: randomUUID()
    };
    const current = path.join(this.logDir, "audit.jsonl");
    await this.rotateIfNeeded(current);
    try {
      await appendFile(current, `${JSON.stringify(record)}\n`, { mode: 0o600 });
    } catch {
      // Audit logging must not turn a tool execution into a tool failure. Failures are visible via doctor/filesystem.
    }
  }

  private async rotateIfNeeded(current: string): Promise<void> {
    try {
      const info = await stat(current);
      if (info.size < this.maxFileSizeBytes) return;
      const existing = (await readdir(this.logDir)).filter((name) => /^audit\.\d+\.jsonl$/.test(name)).sort();
      const oldest = existing[0];
      if (existing.length >= this.maxFiles && oldest) {
        await unlink(path.join(this.logDir, oldest));
        existing.shift();
      }
      const suffix = (existing.at(-1) ? Number(existing.at(-1)!.match(/\d+/)?.[0] ?? 0) : 0) + 1;
      await rename(current, path.join(this.logDir, `audit.${suffix}.jsonl`));
    } catch {
      // Missing current file is normal.
    }
  }
}
