import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { defineConfig } from "astro/config";

function collectSrcCodePoints(dir, out = new Set()) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      collectSrcCodePoints(full, out);
    } else if (/\.(astro|ts)$/.test(entry.name)) {
      for (const ch of readFileSync(full, "utf8")) {
        const cp = ch.codePointAt(0);
        if (cp !== undefined) out.add(cp);
      }
    }
  }
  return out;
}

function matchesUnicodeRange(block, chars) {
  const match = block.match(/unicode-range:\s*([^;]+);/i);
  if (!match) return true;
  for (const part of match[1].split(",")) {
    const token = part.trim().replace(/^U\+/i, "");
    let lo;
    let hi;
    if (token.includes("?")) {
      lo = Number.parseInt(token.replaceAll("?", "0"), 16);
      hi = Number.parseInt(token.replaceAll("?", "f"), 16);
    } else {
      const [startHex, endHex] = token.split("-");
      lo = Number.parseInt(startHex, 16);
      hi = endHex ? Number.parseInt(endHex, 16) : lo;
    }
    if (Number.isNaN(lo) || Number.isNaN(hi)) return true;
    for (let cp = lo; cp <= hi; cp++) {
      if (chars.has(cp)) return true;
    }
  }
  return false;
}

function trimJpDisplayFont() {
  const chars = collectSrcCodePoints(resolve(process.cwd(), "src"));
  return {
    name: "trim-jp-display-font",
    enforce: "pre",
    transform(code, id) {
      const cleanId = id.replaceAll("\\", "/").split("?")[0];
      if (!cleanId.endsWith("@fontsource/ibm-plex-sans-jp/700.css")) return null;
      const blocks = code
        .split(/(?=@font-face)/)
        .filter((block) => block.includes("@font-face"));
      const kept = blocks.filter((block) => matchesUnicodeRange(block, chars));
      return { code: kept.join("\n"), map: null };
    },
  };
}

export default defineConfig({
  site: process.env.PUBLIC_SITE_URL || "https://pariel.0924h.com",
  trailingSlash: "always",
  build: {
    format: "directory",
  },
  vite: {
    plugins: [trimJpDisplayFont()],
    build: {
      // CSP の font-src 'self' は data: を許可しないので、小さなフォントも CSS に埋め込まない
      assetsInlineLimit: (file) => (file.endsWith(".woff2") ? false : undefined),
    },
  },
});
