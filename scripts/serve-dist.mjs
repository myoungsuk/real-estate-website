import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { gzipSync } from "node:zlib";

const portIndex = process.argv.indexOf("--port");
const port = Number(portIndex >= 0 ? process.argv[portIndex + 1] : 4321);
const host = "127.0.0.1";
const root = resolve("dist");
const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".webp": "image/webp",
  ".xml": "application/xml; charset=utf-8",
};

// 운영(Cloudflare)은 글자 파일을 압축해서 보낸다. 시험 서버도 받는 쪽이 gzip을 받으면 압축해 보내
// Lighthouse가 운영과 같은 조건으로 잰다(2026-11-30 사용자 결정 "C로 해"). 운영은 br이라 gzip이 조금 더 커서
// 재는 값은 운영보다 약간 불리한 쪽이다. 사진은 이미 압축된 형식이라 그대로 보낸다.
const compressibleTypes = new Set([".css", ".html", ".js", ".json", ".svg", ".txt", ".xml"]);
const gzipCache = new Map();

function gzipBody(file, mtimeMs, body) {
  const cached = gzipCache.get(file);
  if (cached && cached.mtimeMs === mtimeMs) return cached.body;
  const compressed = gzipSync(body);
  gzipCache.set(file, { mtimeMs, body: compressed });
  return compressed;
}

function acceptsGzip(request) {
  return String(request.headers["accept-encoding"] ?? "")
    .split(",")
    .some((part) => {
      const [coding, ...params] = part.trim().toLowerCase().split(";");
      if (coding.trim() !== "gzip") return false;
      const q = params.map((param) => param.trim()).find((param) => param.startsWith("q="));
      return q === undefined || Number(q.slice(2)) > 0;
    });
}

if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error("--port에는 유효한 포트 번호가 필요합니다.");
}

async function existingFile(pathname) {
  const candidates = pathname.endsWith("/")
    ? [`${pathname}index.html`]
    : [pathname, `${pathname}/index.html`];

  for (const candidate of candidates) {
    const file = resolve(root, `.${candidate}`);
    if (file !== root && !file.startsWith(`${root}${sep}`)) continue;
    try {
      if ((await stat(file)).isFile()) return file;
    } catch {
      // 다음 후보 또는 404 문서를 사용합니다.
    }
  }
  return null;
}

const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url ?? "/", `http://${host}`).pathname);
    const file = await existingFile(pathname);
    const status = file ? 200 : 404;
    const responseFile = file ?? resolve(root, "404.html");
    const extension = extname(responseFile);
    let body = await readFile(responseFile);
    const headers = { "Content-Type": contentTypes[extension] ?? "application/octet-stream" };
    if (compressibleTypes.has(extension)) {
      headers.Vary = "Accept-Encoding";
      if (acceptsGzip(request)) {
        body = gzipBody(responseFile, (await stat(responseFile)).mtimeMs, body);
        headers["Content-Encoding"] = "gzip";
      }
    }
    headers["Content-Length"] = body.byteLength;
    response.writeHead(status, headers);
    response.end(request.method === "HEAD" ? undefined : body);
  } catch (error) {
    response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    response.end(error instanceof Error ? error.message : "Internal Server Error");
  }
});

server.listen(port, host, () => {
  console.log(`dist server listening at http://${host}:${port}`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    server.closeAllConnections();
    setTimeout(() => process.exit(0), 1_000);
  });
}
