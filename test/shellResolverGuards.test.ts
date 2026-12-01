import { describe, expect, it } from "vitest";
import { resolveShell, resolveShellExecutable } from "../src/shell/shellResolver.js";

describe("shell command guards", () => {
  it("rejects known non-command executables", () => {
    if (process.platform === "win32") return;
    expect(() => resolveShellExecutable("/bin/false")).toThrow(/not a command shell/);
    expect(() => resolveShellExecutable("/usr/bin/tmux")).toThrow(/not a command shell|Shell executable not found/);
  });

  it("rejects a configured non-command shell and falls back", async () => {
    if (process.platform === "win32") return;
    const result = await resolveShell("/bin/false", undefined);
    expect(result.selection.family).not.toBe("posix");
    expect(result.selection.executable).not.toBe("/bin/false");
    expect(result.selection.source).not.toBe("config");
  });
});
