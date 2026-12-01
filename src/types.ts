export type RootMode = "ro" | "rw";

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
