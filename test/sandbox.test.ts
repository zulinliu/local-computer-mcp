import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config/loader.js";
import { buildShellSpawnSpec } from "../src/shell/shellSpawn.js";
import { buildSandboxSpec } from "../src/shell/sandbox.js";

describe("shell sandbox", () => {
  it("wraps shell spawn arguments in a bounded container", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "local-computer-mcp-sandbox-"));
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
    const sandbox = buildSandboxSpec(
      config,
      shell,
      [{ hostPath: config.roots[0]!.realPath, containerPath: config.roots[0]!.realPath }],
      resolvedWorkspace,
      "test-id",
      { TEST_VALUE: "1" }
    );
    expect(sandbox.provider).toBe("docker");
    expect(sandbox.executable).toBe("docker");
    expect(sandbox.containerName).toBe("local-computer-mcp-test-id");
    expect(sandbox.args).toEqual(expect.arrayContaining([
      "--interactive",
      "--network", "none", "--memory", "512m", "--cpus", "1",
      "--pids-limit", "128", "--read-only",
      "--volume", `${resolvedWorkspace}:${resolvedWorkspace}`,
      "--env", "TEST_VALUE=1",
      "local-mcp-test-image"
    ]));
    expect(sandbox.args.at(-1)).toBe("printf sandbox");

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
});
