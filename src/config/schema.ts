import { z } from "zod";

const nonNegativeInt = z.number().int().min(0);
const positiveInt = z.number().int().min(1);

export const rootSchema = z.object({
  name: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, "root name must match [A-Za-z0-9][A-Za-z0-9._-]*"),
  path: z.string().min(1),
  mode: z.enum(["ro", "rw"]).default("rw")
});

export const authModeSchema = z.enum(["none", "bearer", "cloudflare-access", "oauth"]);

export const scopeSchema = z.enum([
  "fs:read",
  "fs:write",
  "search:run",
  "shell:run",
  "process:list",
  "process:kill",
  "diagnostics:read"
]);

export const subjectSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._@:-]*$/, "subject id must match [A-Za-z0-9][A-Za-z0-9._@:-]*"),
  token: z.string().min(16).optional(),
  scopes: z.array(scopeSchema).optional(),
  roots: z.array(z.string()).optional()
}).superRefine((subject, context) => {
  const names = new Set(subject.scopes ?? []);
  if (names.size !== (subject.scopes ?? []).length) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["scopes"], message: "Duplicate scope" });
  }
  const rootNames = new Set(subject.roots ?? []);
  if (rootNames.size !== (subject.roots ?? []).length) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["roots"], message: "Duplicate root name" });
  }
});

export const oauthConfigSchema = z.object({
  issuerUrl: z.string().url(),
  accessTokenTtlSeconds: positiveInt.default(3600),
  refreshTokenTtlSeconds: positiveInt.default(604800),
  allowedRedirectUris: z.array(z.string().url()).min(1),
  allowDynamicRegistration: z.boolean().default(false),
  consentSecret: z.string().min(16).optional(),
  defaultScopes: z.array(scopeSchema).optional(),
  defaultRoots: z.array(z.string()).optional(),
  clientStoreFile: z.string().default("./oauth-clients.json"),
  tokenStoreFile: z.string().default("./oauth-tokens.json")
});

export const configSchema = z.object({
  server: z
    .object({
      name: z.string().min(1).default("local-computer-mcp"),
      version: z.string().regex(/^\d+\.\d+\.\d+.*$/).default("1.1.2")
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
  http: z
    .object({
      allowedHosts: z.array(z.string().min(1)).default([])
    })
    .prefault({}),
  fs: z
    .object({
      readResponseLimitBytes: positiveInt.default(1024 * 1024),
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
  sandbox: z
    .object({
      enabled: z.boolean().default(false),
      provider: z.enum(["none", "docker", "podman"]).default("none"),
      image: z.string().default(""),
      network: z.enum(["none", "default"]).default("none"),
      memory: z.string().default("512m"),
      cpus: z.number().int().min(1).default(1),
      pidsLimit: positiveInt.default(128),
      extraArgs: z.array(z.string()).default([])
    })
    .prefault({}),
  auth: z
    .object({
      mode: authModeSchema.default("none"),
      subjects: z.array(subjectSchema).default([]),
      tokenFile: z.string().default(""),
      cloudflareAccess: z
        .object({
          teamDomain: z.string().default(""),
          issuer: z.string().default(""),
          audience: z.string().default(""),
          jwksUri: z.string().default("")
        })
        .prefault({}),
      oauth: oauthConfigSchema.optional(),
    })
    .prefault({}),
  security: z
    .object({
      defaultScopes: z.array(scopeSchema).default([
        "fs:read", "fs:write", "search:run", "shell:run",
        "process:list", "process:kill", "diagnostics:read"
      ]),
      rateLimit: z
        .object({
          windowMs: positiveInt.default(60_000),
          maxRequests: positiveInt.default(120),
          toolOverrides: z.record(z.string(), positiveInt).default({})
        })
        .prefault({}),
      commandPolicy: z
        .object({
          allowPatterns: z.array(z.string()).default([]),
          denyPatterns: z.array(z.string()).default([]),
          maxPatternLength: positiveInt.default(20_000)
        })
        .prefault({}),
      commandApproval: z
        .object({
          enabled: z.boolean().default(false),
          approvalFile: z.string().default("approvals.json"),
          maxAgeMs: positiveInt.default(24 * 60 * 60 * 1000)
        })
        .prefault({}),
      maxActiveShellSessionsPerSubject: positiveInt.default(4),
      maxActiveSearchSessionsPerSubject: positiveInt.default(2)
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
export type OAuthConfig = z.infer<typeof oauthConfigSchema>;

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
