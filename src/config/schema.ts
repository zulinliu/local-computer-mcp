import { z } from "zod";

const nonNegativeInt = z.number().int().min(0);
const positiveInt = z.number().int().min(1);

export const rootSchema = z.object({
  name: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, "root name must match [A-Za-z0-9][A-Za-z0-9._-]*"),
  path: z.string().min(1),
  mode: z.enum(["ro", "rw"]).default("rw")
});

export const configSchema = z.object({
  server: z
    .object({
      name: z.string().min(1).default("local-computer-mcp"),
      version: z.string().regex(/^\d+\.\d+\.\d+.*$/).default("0.1.0")
    })
    .prefault({}),
  roots: z.array(rootSchema).min(1, "at least one allowed root is required").superRefine((roots, context) => {
    const names = new Set<string>();
    for (const root of roots) {
      if (names.has(root.name)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["roots"],
          message: `Duplicate root name: ${root.name}`
        });
      }
      names.add(root.name);
    }
  }),
  fs: z
    .object({
      readResponseLimitBytes: nonNegativeInt.default(1024 * 1024),
      readMaxFileSizeBytes: positiveInt.default(100 * 1024 * 1024),
      writeRequestLimitBytes: positiveInt.default(5 * 1024 * 1024)
    })
    .prefault({}),
  search: z
    .object({
      ripgrepPath: z.string().default(""),
      defaultMaxResults: positiveInt.default(500),
      maxResultsPerPage: positiveInt.default(5000),
      timeoutMs: positiveInt.default(120_000),
      maxTimeoutMs: positiveInt.default(900_000),
      maxActiveSessions: positiveInt.default(8),
      resultRetentionBytes: positiveInt.default(50 * 1024 * 1024)
    })
    .prefault({}),
  shell: z
    .object({
      defaultFamily: z.enum(["bash", "zsh", "posix", "pwsh", "powershell", "cmd"]).optional(),
      defaultExecutable: z.string().default(""),
      callWaitTimeoutMs: positiveInt.default(50_000),
      hardTimeoutMs: positiveInt.default(900_000),
      maxHardTimeoutMs: positiveInt.default(7_200_000),
      outputCallLimitBytes: positiveInt.default(512 * 1024),
      outputRetentionBytes: positiveInt.default(50 * 1024 * 1024),
      globalSpoolBytes: positiveInt.default(1024 * 1024 * 1024),
      readDefaultLines: positiveInt.default(1000),
      maxActiveSessions: positiveInt.default(16),
      maxCompletedHistory: positiveInt.default(100),
      killGraceMs: positiveInt.default(5000),
      pty: z.literal(false).default(false)
    })
    .prefault({}),
  process: z
    .object({
      allowExternalKill: z.boolean().default(false)
    })
    .prefault({}),
  audit: z
    .object({
      enabled: z.boolean().default(true),
      maxFileSizeBytes: positiveInt.default(10 * 1024 * 1024),
      maxFiles: positiveInt.default(5)
    })
    .prefault({}),
  remoteInsecure: z
    .object({
      allowPublic: z.boolean().default(false),
      acceptedBy: z.string().default(""),
      acceptedAt: z.string().default("")
    })
    .prefault({})
});

export type FileConfig = z.infer<typeof configSchema>;

export function parseConfig(raw: unknown): FileConfig {
  const parsed = configSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message
    }));
    const message = details
      .map((issue) => `${issue.path || "<root>"}: ${issue.message}`)
      .join("; ");
    throw new Error(message);
  }
  return parsed.data;
}
