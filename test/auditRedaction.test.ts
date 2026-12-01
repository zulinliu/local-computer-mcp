import { describe, expect, it } from "vitest";
import { redact } from "../src/audit/auditLogger.js";

describe("audit redaction", () => {
  it("redacts common credential shapes", () => {
    const value = redact({
      jwt: "eyJabcdefghijklmnopqrstuvwxyz123456.abcdefghijklmnopqrstuvwxyz123456.abcdefghijklmnopqrstuvwxyz123456",
      aws: "AKIAIOSFODNN7EXAMPLE",
      google: "AIzaABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890",
      slack: "xoxb-abcdefghijklmnopqrstuvwxyz",
      url: "postgres://alice:super-secret@example.com/db",
      urlUsernameOnly: "postgres://token@example.com/db",
      plain: "task-abcdefghijklmnopqrstuvwxyz",
      nested: { token: "raw-token" }
    });
    const serialized = JSON.stringify(value);
    expect(serialized).not.toContain("super-secret");
    expect(serialized).not.toContain("token@example.com");
    expect(serialized).not.toContain("AKIAIOSFODNN7EXAMPLE");
    expect(serialized).not.toContain("eyJabcdefghijklmnopqrstuvwxyz");
    expect(redact("task-abcdefghijklmnopqrstuvwxyz")).toBe("task-abcdefghijklmnopqrstuvwxyz");
    expect(redact(`${"x".repeat(9000)} AKIAIOSFODNN7EXAMPLE`)).not.toContain("AKIAIOSFODNN7EXAMPLE");
    expect(serialized).toContain("[REDACTED]");
  });
});
