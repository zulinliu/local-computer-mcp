import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config/loader.js";
import { assertSafeShellEnv } from "../src/shell/envGuard.js";
import { buildShellSpawnSpec } from "../src/shell/shellSpawn.js";
import { buildSandboxSpec, formatSandboxEnvFile } from "../src/shell/sandbox.js";
import { ShellManager } from "../src/shell/shellManager.js";

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

describe("shell sandbox and environment hardening", () => {
  it("wraps shell spawn arguments with dropped capabilities and env-file isolation", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-sandbox-"));
    tempDirs.push(directory);
    const workspace = path.join(directory, "workspace");
    await mkdir(workspace);
    const readOnlyWorkspace = path.join(directory, "read-only");
    await mkdir(readOnlyWorkspace);
    await writeFile(path.join(directory, "config.jsonc"), JSON.stringify({
      roots: [
        { name: "work", path: workspace, mode: "rw" },
        { name: "readonly", path: readOnlyWorkspace, mode: "ro" }
      ],
      sandbox: {
        enabled: true,
        provider: "docker",
        image: "local-mcp-test-image",
        network: "none",
        extraArgs: ["--read-only"]
      }
    }));
    const config = await loadConfig(path.join(directory, "config.jsonc"));
    const resolvedWorkspace = config.roots[0]!.realPath;
    const resolvedReadOnly = config.roots[1]!.realPath;
    const shell = buildShellSpawnSpec(
      { family: "bash", executable: "/bin/bash", source: "test" },
      "printf sandbox"
    );
    const envFilePath = path.join(directory, "session.env");
    const sandbox = buildSandboxSpec(
      config,
      shell,
      [{ hostPath: config.roots[0]!.realPath, containerPath: config.roots[0]!.realPath }],
      resolvedWorkspace,
      "test-id",
      { TEST_VALUE: "1" },
      envFilePath
    );
    expect(sandbox.provider).toBe("docker");
    expect(sandbox.containerName).toBe("local-computer-mcp-test-id");
    expect(sandbox.args).toEqual(expect.arrayContaining([
      "--interactive",
      "--cap-drop", "ALL",
      "--security-opt", "no-new-privileges",
      "--network", "none", "--memory", "512m", "--cpus", "1",
      "--pids-limit", "128", "--read-only",
      "--volume", `${resolvedWorkspace}:${resolvedWorkspace}`,
      "--env-file", envFilePath,
      "local-mcp-test-image"
    ]));
    expect(sandbox.args).not.toContain("TEST_VALUE=1");
    expect(sandbox.args.at(-1)).toBe("printf sandbox");
    expect(formatSandboxEnvFile({ TEST_VALUE: "1" })).toBe("TEST_VALUE=1\n");

    const boundedSandbox = buildSandboxSpec(
      config,
      shell,
      [
        { hostPath: resolvedWorkspace, containerPath: resolvedWorkspace },
        { hostPath: resolvedReadOnly, containerPath: resolvedReadOnly, readOnly: true }
      ],
      resolvedWorkspace,
      "test-id",
      undefined
    );
    expect(boundedSandbox.args).toEqual(expect.arrayContaining([
      "--volume", `${resolvedWorkspace}:${resolvedWorkspace}`,
      "--volume", `${resolvedReadOnly}:${resolvedReadOnly}:ro`
    ]));
  });

  it("blocks dangerous host/runtime environment variables in shell_start and sandbox", async () => {
    for (const blocked of [
      { LD_PRELOAD: "/tmp/evil.so" },
      { ld_library_path: "/tmp/evil" },
      { DYLD_INSERT_LIBRARIES: "/tmp/evil.dylib" },
      { DOCKER_HOST: "tcp://127.0.0.1:2375" },
      { PODMAN_CONNECTIONS_CONF: "/tmp/podman.conf" },
      { PATH: "/tmp/evil:/usr/bin" },
      { BASH_ENV: "/tmp/evil.sh" },
      { NODE_OPTIONS: "--require=/tmp/evil.js" },
      { "BAD-KEY": "1" },
      { SAFE_KEY: "bad\0value" }
    ]) {
      expect(() => assertSafeShellEnv(blocked)).toThrow(/not allowed|Invalid environment|NUL byte/);
    }

    const directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-env-"));
    tempDirs.push(directory);
    const workspace = path.join(directory, "workspace");
    await mkdir(workspace);
    const configPath = path.join(directory, "config.jsonc");
    await writeFile(configPath, JSON.stringify({
      roots: [{ name: "work", path: workspace, mode: "rw" }]
    }));
    const config = await loadConfig(configPath);
    const manager = new ShellManager(config);

    await expect(manager.start({
      ownerId: "tester",
      cwd: workspace,
      argv: [process.execPath, "-e", "process.stdout.write('ok')"],
      env: { LD_PRELOAD: "/tmp/evil.so" }
    })).rejects.toThrow(/Environment variable is not allowed/);

    const safeSession = await manager.start({
      ownerId: "tester",
      cwd: workspace,
      argv: [process.execPath, "-e", "process.stdout.write(process.env.APP_MODE ?? '')"],
      env: { APP_MODE: "verified" }
    });
    const output = await manager.read(safeSession.id, "tester");
    expect(output.events.map((event) => event.text).join("")).toBe("verified");
  });
});
