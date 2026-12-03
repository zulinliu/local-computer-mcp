import { promises as fs } from "node:fs";
import { AppError } from "../utils/errors.js";

const BOM = Buffer.from([0xef, 0xbb, 0xbf]);

export interface TextFile {
  hasBom: boolean;
  content: string;
  bytes: number;
}

export function strictDecodeUtf8(buffer: Buffer): { hasBom: boolean; content: string } {
  const hasBom = buffer.subarray(0, 3).equals(BOM);
  const payload = hasBom ? buffer.subarray(3) : buffer;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  try {
    return {
      hasBom,
      content: decoder.decode(payload)
    };
  } catch (error) {
    throw new AppError("FILE_NOT_TEXT", "File is not valid UTF-8 text", error);
  }
}

function isUtf8Continuation(byte: number | undefined): boolean {
  return byte !== undefined && (byte & 0xc0) === 0x80;
}

export function advanceToCharacterBoundary(buffer: Buffer, offset: number): number {
  let next = Math.max(0, Math.min(offset, buffer.length));
  while (next < buffer.length && isUtf8Continuation(buffer[next])) next += 1;
  return next;
}

export function retreatToCharacterBoundary(buffer: Buffer, offset: number): number {
  const clamped = Math.max(0, Math.min(offset, buffer.length));
  if (clamped === 0 || clamped === buffer.length) return clamped;
  if (!isUtf8Continuation(buffer[clamped])) return clamped;
  let start = clamped - 1;
  while (start > 0 && isUtf8Continuation(buffer[start])) start -= 1;
  return start;
}

export async function readUtf8File(target: string): Promise<TextFile> {
  const buffer = await fs.readFile(target);
  const decoded = strictDecodeUtf8(buffer);
  return {
    hasBom: decoded.hasBom,
    content: decoded.content,
    bytes: buffer.length
  };
}

export function normalizeLineEndings(value: string): string {
  return value.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

export function detectLineEnding(value: string): "\r\n" | "\n" {
  return value.includes("\r\n") ? "\r\n" : "\n";
}

export interface EditOperation {
  oldText: string;
  newText: string;
}

export interface EditResult {
  content: string;
  diff: string;
  replacements: number;
}

export function applyBlockEdits(original: string, operations: EditOperation[]): EditResult {
  let content = original;
  const originalForDiff = original;
  const lineEnding = detectLineEnding(original);
  let replacements = 0;

  for (const [index, operation] of operations.entries()) {
    const oldText = normalizeLineEndings(operation.oldText).replace(/\n/g, lineEnding);
    if (oldText.length === 0) {
      throw new AppError("PATH_INVALID", `Edit ${index + 1}: oldText cannot be empty`);
    }
    const newText = normalizeLineEndings(operation.newText).replace(/\n/g, lineEnding);
    const matches = content.split(oldText).length - 1;
    if (matches === 0) {
      throw new AppError("EDIT_NOT_FOUND", `Edit ${index + 1}: oldText was not found`);
    }
    if (matches > 1) {
      throw new AppError("EDIT_AMBIGUOUS_MATCH", `Edit ${index + 1}: oldText matched ${matches} locations; add more surrounding context`);
    }
    content = content.replace(oldText, () => newText);
    replacements += 1;
  }

  return {
    content,
    diff: simpleUnifiedDiff(originalForDiff, content),
    replacements
  };
}

function unifiedLines(label: string, lines: string[]): string[] {
  return lines.map((line) => `${label}${line}`);
}

export function simpleUnifiedDiff(before: string, after: string, context = 3): string {
  const beforeLines = before.split(/\r\n|\r|\n/);
  const afterLines = after.split(/\r\n|\r|\n/);
  const commonPrefix = [];
  const commonSuffix = [];
  let start = 0;
  while (start < beforeLines.length && start < afterLines.length && beforeLines[start] === afterLines[start]) {
    commonPrefix.push(beforeLines[start]!);
    start += 1;
  }
  let endBefore = beforeLines.length;
  let endAfter = afterLines.length;
  while (endBefore > start && endAfter > start && beforeLines[endBefore - 1] === afterLines[endAfter - 1]) {
    commonSuffix.unshift(beforeLines[endBefore - 1]!);
    endBefore -= 1;
    endAfter -= 1;
  }
  const removed = beforeLines.slice(start, endBefore);
  const added = afterLines.slice(start, endAfter);
  if (removed.length === 0 && added.length === 0) return "";
  const output = [
    `--- before`,
    `+++ after`,
    `@@ -${start + 1},${removed.length} +${start + 1},${added.length} @@`
  ];
  output.push(...unifiedLines(" ", beforeLines.slice(Math.max(0, start - context), start)));
  output.push(...unifiedLines("-", removed));
  output.push(...unifiedLines("+", added));
  output.push(...unifiedLines(" ", afterLines.slice(start + added.length, start + added.length + context)));
  return output.join("\n");
}
