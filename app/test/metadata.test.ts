import { describe, expect, it } from "vitest";
import { sniffImage } from "../lib/util/sniffImage";
import { cleanMeta } from "../lib/util/tokenMeta";

const bytes = (s: string) => new TextEncoder().encode(s);

describe("token image rule (upload + logo proxy)", () => {
  it("accepts PNG / JPEG / WebP / GIF by magic bytes", () => {
    expect(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe("image/png");
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImage(bytes("RIFF\0\0\0\0WEBPVP8 "))).toBe("image/webp");
    expect(sniffImage(bytes("GIF89a...."))).toBe("image/gif");
  });
  it("refuses SVG, HTML and anything else, whatever the content-type says", () => {
    expect(sniffImage(bytes('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).toBeNull();
    expect(sniffImage(bytes("<!doctype html><script>alert(1)</script>"))).toBeNull();
    expect(sniffImage(bytes('<?xml version="1.0"?><svg/>'))).toBeNull();
    expect(sniffImage(new Uint8Array([]))).toBeNull();
  });
});

describe("token metadata (untrusted JSON)", () => {
  it("keeps https links on known keys only", () => {
    const m = cleanMeta({
      description: "hello",
      links: { website: "https://example.com/x", x: "javascript:alert(1)", telegram: "http://t.me/a", discord: "https://discord.gg/abc", evil: "https://e.com" },
    });
    expect(m.links).toEqual({ website: "https://example.com/x", discord: "https://discord.gg/abc" });
    expect(m.description).toBe("hello");
  });
  it("caps the description and survives junk", () => {
    expect(cleanMeta({ description: "a".repeat(5000) }).description).toHaveLength(600);
    expect(cleanMeta(null)).toEqual({ description: null, links: null });
    expect(cleanMeta({ links: "nope", description: 42 })).toEqual({ description: null, links: null });
  });
});
