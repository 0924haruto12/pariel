import type { APIRoute } from "astro";
import { NOTES } from "../lib/notes";
import { TOOLS } from "../lib/tools";

export const GET: APIRoute = ({ site }) => {
  const origin = site?.origin ?? "https://pariel.0924h.com";
  const paths = [
    "/",
    ...NOTES.map((n) => `/notes/${n.slug}/`),
    "/tools/",
    ...TOOLS.map((t) => `/tools/${t.slug}/`),
    "/system/",
    "/about/",
  ];
  const urls = paths
    .map((p) => {
      const loc = new URL(p, origin).toString();
      return `  <url>\n    <loc>${loc}</loc>\n  </url>`;
    })
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
    },
  });
};
