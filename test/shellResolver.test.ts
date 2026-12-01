import { describe, expect, it } from "vitest";
import { resolveShell } from "../src/shell/shellResolver.js";

describe("shell resolver", () => {
  it("selects a stable executable on the current platform", async () => {
    const result = await resolveShell("", undefined);
    expect(result.selection.executable).not.toBe("");
    expect(["bash", "zsh", "posix", "pwsh", "powershell", "cmd"]).toContain(result.selection.family);
    expect(result.available.length).toBeGreaterThan(0);
  });

  it("resolves an explicitly requested bash/zsh/posix family on Unix", async () => {
    if (process.platform === "win32") return;
    const result = await resolveShell("", "bash");
    expect(result.selection.family).toBe("bash");
    expect(result.selection.executable).toMatch(/bash$/);
  });
});
