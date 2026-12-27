import { describe, expect, it } from "vitest";
import { isAllowedLearningUrl, learningStatusLabel } from "../src/lib/learningBrowser";

describe("learning browser UI helpers", () => {
  const allow = ["example.com", "wikipedia.org", "simple.wikipedia.org"];

  it("accepts allowlisted hosts and subdomains", () => {
    expect(isAllowedLearningUrl("https://simple.wikipedia.org/wiki/Honey_bee", allow)).toBe(true);
    expect(isAllowedLearningUrl("https://en.wikipedia.org/wiki/Bee", allow)).toBe(true);
    expect(isAllowedLearningUrl("https://example.com", allow)).toBe(true);
  });

  it("rejects unlisted hosts, private hosts and non-http URLs", () => {
    expect(isAllowedLearningUrl("https://facebook.com/page", allow)).toBe(false);
    expect(isAllowedLearningUrl("http://127.0.0.1:8787/", allow)).toBe(false);
    expect(isAllowedLearningUrl("file:///etc/passwd", allow)).toBe(false);
    expect(isAllowedLearningUrl("not a url", allow)).toBe(false);
  });

  it("has clear English labels for every request status", () => {
    expect(learningStatusLabel("pending")).toBe("Waiting for approval");
    expect(learningStatusLabel("approved")).toBe("Approved for reading");
    expect(learningStatusLabel("learned")).toBe("Learned");
    expect(learningStatusLabel("rejected")).toBe("Declined");
    expect(learningStatusLabel("failed")).toBe("Reading failed");
  });
});
