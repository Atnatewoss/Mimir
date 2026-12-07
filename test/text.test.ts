import { describe, expect, test } from "bun:test";
import { oneLine, stripControl } from "../src/core/text";

describe("terminal text", () => {
  test("removes escape and control characters from one-line text", () => {
    expect(oneLine("Hello\u001b]52;c;clip\u0007 world")).toBe("Hello]52;c;clip world");
    expect(oneLine("  a\tb\nc  ")).toBe("a b c");
    expect(oneLine("x".repeat(10), 4)).toBe("xxxx");
  });

  test("keeps newlines and tabs in body text", () => {
    expect(stripControl("one\ntwo\tthree\u001b[0m")).toBe("one\ntwo\tthree[0m");
  });
});
