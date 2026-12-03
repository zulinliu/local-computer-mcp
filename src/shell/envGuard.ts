import { AppError } from "../utils/errors.js";

const VALID_ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;

const BLOCKED_ENV_PREFIXES = [
  "LD_",
  "DYLD_",
  "DOCKER_",
  "PODMAN_",
  "CONTAINER_",
  "CONTAINERS_",
  "BASH_FUNC_"
];

const BLOCKED_ENV_NAMES = new Set([
  "PATH",
  "PATHEXT",
  "COMSPEC",
  "SYSTEMROOT",
  "WINDIR",
  "SHELL",
  "HOME",
  "USERPROFILE",
  "APPDATA",
  "LOCALAPPDATA",
  "PROGRAMDATA",
  "XDG_CONFIG_HOME",
  "XDG_RUNTIME_DIR",
  "LIBPATH",
  "SHLIB_PATH",
  "IFS",
  "ENV",
  "BASH_ENV",
  "ZDOTDIR",
  "FPATH",
  "CDPATH",
  "GLOBIGNORE",
  "SHELLOPTS",
  "BASHOPTS",
  "PROMPT_COMMAND",
  "PS4",
  "NODE_OPTIONS",
  "NODE_PATH",
  "NODE_EXTRA_CA_CERTS",
  "PYTHONSTARTUP",
  "PYTHONPATH",
  "PYTHONHOME",
  "PERL5OPT",
  "PERL5LIB",
  "RUBYOPT",
  "RUBYLIB",
  "JAVA_TOOL_OPTIONS",
  "_JAVA_OPTIONS",
  "GIT_SSH_COMMAND",
  "GIT_EXEC_PATH",
  "GIT_PROXY_COMMAND",
  "GIT_EXTERNAL_DIFF",
  "GIT_CONFIG_PARAMETERS",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR"
]);

export function assertSafeShellEnv(
  env: Record<string, string> | undefined,
  options?: { rejectNewlines?: boolean }
): void {
  if (!env) return;
  for (const [key, value] of Object.entries(env)) {
    if (!VALID_ENV_KEY.test(key)) {
      throw new AppError("COMMAND_POLICY_DENIED", `Invalid environment variable name in shell_start: ${key}`);
    }
    if (value.includes("\0")) {
      throw new AppError("COMMAND_POLICY_DENIED", `Environment variable contains NUL byte: ${key}`);
    }
    if (options?.rejectNewlines && /[\r\n]/.test(value)) {
      throw new AppError("COMMAND_POLICY_DENIED", `Environment variable cannot contain newlines: ${key}`);
    }
    const upper = key.toUpperCase();
    if (
      BLOCKED_ENV_NAMES.has(upper) ||
      BLOCKED_ENV_PREFIXES.some((prefix) => upper.startsWith(prefix))
    ) {
      throw new AppError("COMMAND_POLICY_DENIED", `Environment variable is not allowed in shell_start: ${key}`);
    }
  }
}
