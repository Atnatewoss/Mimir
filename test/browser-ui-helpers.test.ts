import { describe, expect, test } from "bun:test";
import type { BrowserBookmark } from "../src/core/config";
import {
  findBookmark,
  groupBookmarks,
  hostOf,
  siteMonogram,
  urlSecurity,
  visibleTabWindow,
} from "../src/modules/browser/browser-ui";
import { targetKind } from "../src/services/integrations/url";

describe("browser interface helpers", () => {
  test("groups bookmarks in configuration order", () => {
    const bookmarks: BrowserBookmark[] = [
      { title: "A", url: "https://a.example", group: "One" },
      { title: "B", url: "https://b.example", group: "One" },
      { title: "C", url: "https://c.example" },
      { title: "D", url: "https://d.example", group: "Two" },
    ];
    const groups = groupBookmarks(bookmarks);
    expect(groups.map((group) => group.label)).toEqual(["One", "", "Two"]);
    expect(groups[0]?.entries.map((entry) => entry.index)).toEqual([0, 1]);
    expect(groups[1]?.entries[0]?.bookmark.title).toBe("C");
  });

  test("rejoins a label used again later without moving entries", () => {
    const bookmarks: BrowserBookmark[] = [
      { title: "A", url: "https://a.example", group: "Read" },
      { title: "B", url: "https://b.example", group: "Social" },
      { title: "C", url: "https://c.example", group: "Read" },
    ];
    const groups = groupBookmarks(bookmarks);
    expect(groups.map((group) => group.label)).toEqual(["Read", "Social"]);
    expect(groups[0]?.entries.map((entry) => entry.bookmark.title)).toEqual(["A", "C"]);
  });

  test("finds a bookmark without trailing slashes or hashes", () => {
    const bookmarks: BrowserBookmark[] = [{ title: "Site", url: "https://example.com/" }];
    expect(findBookmark(bookmarks, "https://example.com")?.title).toBe("Site");
    expect(findBookmark(bookmarks, "https://example.com/#section")?.title).toBe("Site");
    expect(findBookmark(bookmarks, "https://example.com/other")).toBeUndefined();
  });

  test("keeps the active tab inside a sliding window", () => {
    const items = ["a", "b", "c", "d", "e"];
    expect(visibleTabWindow(items, 0, 3).items.map((item) => item.index)).toEqual([0, 1, 2]);
    expect(visibleTabWindow(items, 2, 3).items.map((item) => item.index)).toEqual([1, 2, 3]);
    expect(visibleTabWindow(items, 4, 3).items.map((item) => item.index)).toEqual([2, 3, 4]);
    expect(visibleTabWindow(items, 4, 3)).toMatchObject({ hiddenBefore: 2, hiddenAfter: 0 });
  });

  test("marks https, http, local and blank addresses", () => {
    expect(urlSecurity("https://example.com")).toBe("secure");
    expect(urlSecurity("http://example.com")).toBe("insecure");
    expect(urlSecurity("file:///tmp/page.html")).toBe("local");
    expect(urlSecurity("about:blank")).toBe("blank");
  });

  test("derives a stable site marker and host", () => {
    expect(siteMonogram("https://www.github.com")).toBe("G");
    expect(siteMonogram("about:blank")).toBe("○");
    expect(siteMonogram("http://127.0.0.1:3000")).toBe("◍");
    expect(hostOf("https://www.github.com/a")).toBe("github.com");
    expect(hostOf("about:blank")).toBe("new tab");
  });

  test("labels addresses and searches for the address bar", () => {
    expect(targetKind("")).toBe("empty");
    expect(targetKind("github.com")).toBe("url");
    expect(targetKind("https://example.com/a")).toBe("url");
    expect(targetKind("how do loops work")).toBe("search");
  });
});
