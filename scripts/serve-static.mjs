import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import http from "node:http";
import path from "node:path";

const PORT = Number(process.env.PORT || 3000);
const ROOT = path.resolve(process.cwd(), "out");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

async function resolveFile(urlPath) {
  const clean = decodeURIComponent(urlPath.split("?")[0]).replace(/^\/+/, "");
  const candidate = path.resolve(ROOT, clean);
  if (!candidate.startsWith(ROOT)) return null;
  try {
    const st = await stat(candidate);
    if (st.isDirectory()) {
      const idx = path.join(candidate, "index.html");
      await stat(idx);
      return idx;
    }
    return candidate;
  } catch {
    try {
      const html = `${candidate}.html`;
      await stat(html);
      return html;
    } catch {
      return null;
    }
  }
}

http
  .createServer(async (req, res) => {
    const file = (await resolveFile(req.url || "/")) || path.join(ROOT, "404.html");
    const ext = path.extname(file).toLowerCase();
    const status = file.endsWith("404.html") && !(req.url || "").includes("404") ? 404 : 200;
    res.writeHead(status, { "Content-Type": MIME[ext] || "application/octet-stream" });
    createReadStream(file).on("error", () => res.end()).pipe(res);
  })
  .listen(PORT, "0.0.0.0", () => {
    console.log(`Static Arena Debat AI serving out/ on http://0.0.0.0:${PORT}`);
  });
