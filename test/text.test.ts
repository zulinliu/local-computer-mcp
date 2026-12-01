import { describe, expect, it } from "vitest";
import { advanceToCharacterBoundary, applyBlockEdits, strictDecodeUtf8 } from "../src/fs/text.js";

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
});
