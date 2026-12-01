import { describe, expect, it } from "vitest";
import { existsSync, statSync } from "node:fs";
import { resolveShell, resolveShellExecutable } from "../src/shell/shellResolver.js";

describe("shell command guards", () => {
  it("rejects known non-command executables", () => {
    if (process.platform === "win32") return;
    const falseExecutable = ["/usr/bin/false", "/bin/false"].find((candidate) =>
      existsSync(candidate) && statSync(candidate).isFile()
    );
    if (falseExecutable) expect(() => resolveShellExecutable(falseExecutable)).toThrow(/not a command shell/);
    expect(() => resolveShellExecutable("/usr/bin/tmux")).toThrow(/not a command shell|Shell executable not found/);
  });

  it("rejects a configured non-command shell and falls back", async () => {
    if (process.platform === "win32") return;
    const falseExecutable = ["/usr/bin/false", "/bin/false"].find((candidate) =>
      existsSync(candidate) && statSync(candidate).isFile()
    );
    if (!falseExecutable) return;
    const result = await resolveShell(falseExecutable, undefined);
    expect(result.selection.family).not.toBe("posix");
    expect(result.selection.executable).not.toBe(falseExecutable);
    expect(result.selection.source).not.toBe("config");
  });
});
