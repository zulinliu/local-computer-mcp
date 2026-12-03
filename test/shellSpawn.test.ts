import { describe, expect, it } from "vitest";
import { buildShellSpawnSpec, quoteWindowsCmdArgument } from "../src/shell/shellSpawn.js";

describe("shell spawn wrappers", () => {
  it("uses non-profile bash arguments", () => {
    const spec = buildShellSpawnSpec(
      { family: "bash", executable: "/usr/bin/bash", source: "test" },
      "npm test"
    );
    expect(spec.args).toEqual(["--noprofile", "--norc", "-c", "npm test"]);
  });

  it("uses no-rc zsh arguments", () => {
    const spec = buildShellSpawnSpec(
      { family: "zsh", executable: "/bin/zsh", source: "test" },
      "npm test"
    );
    expect(spec.args).toEqual(["-f", "-c", "npm test"]);
  });

  it("uses non-interactive PowerShell arguments", () => {
    const spec = buildShellSpawnSpec(
      { family: "pwsh", executable: "pwsh.exe", source: "test" },
      "Get-ChildItem"
    );
    expect(spec.args[0]).toBe("-NoProfile");
    expect(spec.args[1]).toBe("-NonInteractive");
    expect(spec.args.at(-1)).toContain("Get-ChildItem");
  });

  it("uses cmd with UTF-8 and verbatim arguments", () => {
    const spec = buildShellSpawnSpec(
      { family: "cmd", executable: "cmd.exe", source: "test" },
      "echo hello"
    );
    expect(spec.args).toEqual(["/d", "/s", "/c", "chcp 65001>nul & echo hello"]);
    expect(spec.windowsVerbatimArguments).toBe(true);
  });

  it("escapes cmd.exe metacharacters and rejects newlines for Windows batch argv", () => {
    expect(quoteWindowsCmdArgument("plain-arg")).toBe("plain-arg");
    expect(quoteWindowsCmdArgument("foo&whoami")).toBe('^"foo^&whoami^"');
    expect(quoteWindowsCmdArgument('a"&whoami')).toBe('^"a\\^"^&whoami^"');
    expect(quoteWindowsCmdArgument("C:\\dir name\\")).toBe('^"C:\\dir name\\\\^"');
    expect(quoteWindowsCmdArgument("%PATH%")).toBe('^"^%PATH^%^"');
    expect(() => quoteWindowsCmdArgument("bad\nwhoami")).toThrow(/NUL or newline/);
  });
});
