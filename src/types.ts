export type RootMode = "ro" | "rw";

export type ToolScope =
  | "fs:read"
  | "fs:write"
  | "search:run"
  | "shell:run"
  | "process:list"
  | "process:kill"
  | "diagnostics:read";

export interface Subject {
  id: string;
  scopes: ToolScope[];
  roots?: string[];
}

export interface ResolvedRoot {
  name: string;
  requestedPath: string;
  path: string;
  realPath: string;
  mode: RootMode;
}

export interface ToolResultData {
  ok: boolean;
  data: unknown;
  warnings: string[];
  truncated: boolean;
  nextCursor: string | null;
  sessionId: string | null;
  error: {
    code: string;
    message: string;
    details?: unknown;
  } | null;
}

export interface ShellSelection {
  family: "bash" | "zsh" | "posix" | "pwsh" | "powershell" | "cmd";
  executable: string;
  source: string;
  version?: string;
}

export interface ShellSpawnSpec {
  selection: ShellSelection;
  args: string[];
  windowsVerbatimArguments?: boolean;
}

export interface SandboxMount {
  hostPath: string;
  containerPath: string;
  readOnly?: boolean;
}

export interface SandboxSpec {
  provider: "docker" | "podman";
  executable: string;
  args: string[];
  containerName: string;
}
