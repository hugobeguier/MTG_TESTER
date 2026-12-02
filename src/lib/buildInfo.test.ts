import { describe, expect, it } from "vitest";
import { buildMismatch, cleanBuildId, formatBuildLabel, guestVersionWarning, hostFriendWarning } from "./buildInfo";

describe("build stamp helpers", () => {
  it("cleans untrusted ids", () => {
    expect(cleanBuildId("abc123+dirty")).toBe("abc123+dirty");
    expect(cleanBuildId("<b>x</b> y")).toBe("bxby");
    expect(cleanBuildId("a".repeat(100))?.length).toBe(40);
    expect(cleanBuildId("")).toBeUndefined();
    expect(cleanBuildId(5)).toBeUndefined();
  });
  it("mismatch needs two known, different ids", () => {
    expect(buildMismatch("abc", "def")).toBe(true);
    expect(buildMismatch("abc", "abc")).toBe(false);
    expect(buildMismatch("abc", undefined)).toBe(false);
    expect(buildMismatch("unknown", "def")).toBe(false);
    expect(buildMismatch("abc", "abc+dirty")).toBe(true);
  });
  it("formats the label", () => {
    expect(formatBuildLabel("abc123", "2026-12-02T14:31:09.000Z")).toBe("build abc123 - 12-02 14:31Z");
    expect(formatBuildLabel("abc123", "")).toBe("build abc123");
  });
  it("guest and host warnings", () => {
    expect(guestVersionWarning("abc123", "def456")).toBe("You are running an older version of the game page than the host (yours: abc123, host: def456). Reload the page (Ctrl+Shift+R) to get the new version.");
    expect(guestVersionWarning("abc123", "abc123")).toBeUndefined();
    expect(guestVersionWarning("abc123", undefined)).toBeUndefined();
    expect(hostFriendWarning("Sam", "abc123", "def456")).toBe("Sam: old version abc123 - ask them to reload");
    expect(hostFriendWarning("Sam", "def456", "def456")).toBeUndefined();
    expect(hostFriendWarning("Sam", undefined, "def456")).toBeUndefined();
  });
});
