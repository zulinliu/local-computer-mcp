import { describe, expect, it } from "vitest";
import { advanceToCharacterBoundary, applyBlockEdits, retreatToCharacterBoundary, strictDecodeUtf8 } from "../src/fs/text.js";

describe("utf-8 text handling", () => {
  it("rejects invalid UTF-8 instead of replacing characters", () => {
    expect(() => strictDecodeUtf8(Buffer.from([0x61, 0xff, 0x62]))).toThrow(/not valid UTF-8/);
  });

  it("detects and preserves BOM information", () => {
    const decoded = strictDecodeUtf8(Buffer.from([0xef, 0xbb, 0xbf, ...Buffer.from("ok")]));
    expect(decoded.hasBom).toBe(true);
    expect(decoded.content).toBe("ok");
  });

  it("does not split a multi-byte UTF-8 sequence", () => {
    const buffer = Buffer.from("a中文b", "utf8");
    expect(advanceToCharacterBoundary(buffer, 1)).toBe(1);
    expect(advanceToCharacterBoundary(buffer, 2)).toBe(4);
    expect(advanceToCharacterBoundary(buffer, 7)).toBe(7);
    const chinese = Buffer.from("你好世界", "utf8");
    expect(retreatToCharacterBoundary(chinese, chinese.length)).toBe(12);
    expect(retreatToCharacterBoundary(chinese, 11)).toBe(9);
    expect(retreatToCharacterBoundary(chinese, 10)).toBe(9);
    expect(retreatToCharacterBoundary(chinese, 9)).toBe(9);
    expect(new TextDecoder("utf-8", { fatal: true }).decode(chinese.subarray(0, retreatToCharacterBoundary(chinese, 11)))).toBe("你好世");
  });
});

describe("block editing", () => {
  it("requires unique matches", () => {
    expect(() => applyBlockEdits("same\nsame", [{ oldText: "same", newText: "new" }]))
      .toThrow(/matched 2 locations/);
  });

  it("applies edits and produces a diff", () => {
    const result = applyBlockEdits("const port = 3000;\n", [
      { oldText: "const port = 3000;", newText: "const port = 8080;" }
    ]);
    expect(result.replacements).toBe(1);
    expect(result.content).toContain("const port = 8080;");
    expect(result.diff).toContain("-const port = 3000;");
    expect(result.diff).toContain("+const port = 8080;");
  });

  it("handles CRLF multiline edits and literal $& replacement tokens", () => {
    const crlf = applyBlockEdits("line1\r\nline2\r\nline3\r\n", [
      { oldText: "line1\nline2", newText: "a\nb" }
    ]);
    expect(crlf.content).toBe("a\r\nb\r\nline3\r\n");

    const dollar = applyBlockEdits("const x = 1;", [
      { oldText: "1", newText: '"$&" + "$$"' }
    ]);
    expect(dollar.content).toBe('const x = "$&" + "$$";');
  });
});
