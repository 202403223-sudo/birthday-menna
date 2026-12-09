const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const root = __dirname;
const publicAssets = path.resolve(root, "public", "assets");
const imageDirectory = path.resolve(root, "images");
const imageExtensions = new Set([".avif", ".gif", ".jpe", ".jpeg", ".jpg", ".png", ".webp"]);
const galleryCaptions = new Map([
  ["star.jpeg", "Together by the water"],
  ["manon.jpeg", "A little city adventure"],
  ["image2.jpeg", "One more laugh together"],
  ["imge1.jpeg", "Celebrating together"],
  ["image3.jpeg", "A favorite little moment"],
  ["image4.jpeg", "Smiles in the sunshine"]
]);
const mimeTypes = {
  ".avif": "image/avif",
  ".html": "text/html; charset=utf-8",
  ".gif": "image/gif",
  ".jpeg": "image/jpeg",
  ".jpe": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".mp3": "audio/mpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp"
};

function respond(res, status, message) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(message);
}

function resolveFile(pathname) {
  if (pathname === "/" || pathname === "/index.html") {
    return path.join(root, "index.html");
  }

  const assetRoot = pathname.startsWith("/assets/") ? publicAssets
    : pathname.startsWith("/images/") ? imageDirectory
      : null;
  if (!assetRoot) return null;

  const prefix = pathname.startsWith("/assets/") ? "/assets/" : "/images/";
  const file = path.resolve(assetRoot, pathname.slice(prefix.length));
  if (!file.startsWith(`${assetRoot}${path.sep}`)) return null;
  if (assetRoot === imageDirectory && !imageExtensions.has(path.extname(file).toLowerCase())) return null;
  return file;
}

function serveImageManifest(req, res) {
  fs.readdir(imageDirectory, { withFileTypes: true }, (error, entries) => {
    if (error) {
      console.error("Could not list gallery images.", error);
      respond(res, 500, "Could not read the images folder");
      return;
    }

    const photos = entries
      .filter((entry) => entry.isFile() && imageExtensions.has(path.extname(entry.name).toLowerCase()))
      .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: "base" }))
      .map((entry) => ({
        src: `/images/${encodeURIComponent(entry.name)}`,
        caption: galleryCaptions.get(entry.name.toLowerCase())
          || path.parse(entry.name).name.replace(/[_-]+/g, " ").trim()
      }));
    const body = JSON.stringify(photos);
    res.writeHead(200, {
      "Cache-Control": "no-store",
      "Content-Length": Buffer.byteLength(body),
      "Content-Type": "application/json; charset=utf-8"
    });
    res.end(req.method === "HEAD" ? "" : body);
  });
}

const server = http.createServer((req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    respond(res, 405, "Method not allowed");
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch (error) {
    respond(res, 400, "Invalid request URL");
    return;
  }

  if (pathname === "/api/images") {
    serveImageManifest(req, res);
    return;
  }

  const file = resolveFile(pathname);
  if (!file) {
    respond(res, 404, "Not found");
    return;
  }

  fs.stat(file, (statError, info) => {
    if (statError || !info.isFile()) {
      respond(res, 404, "Not found");
      return;
    }

    let start = 0;
    let end = info.size - 1;
    let status = 200;
    const range = req.headers.range;

    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match) {
        res.writeHead(416, { "Content-Range": `bytes */${info.size}` });
        res.end();
        return;
      }

      start = match[1] ? Number(match[1]) : Math.max(info.size - Number(match[2]), 0);
      end = match[2] ? Number(match[2]) : end;
      end = Math.min(end, info.size - 1);
      if (start > end || start >= info.size) {
        res.writeHead(416, { "Content-Range": `bytes */${info.size}` });
        res.end();
        return;
      }
      status = 206;
    }

    const headers = {
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-cache",
      "Content-Length": end - start + 1,
      "Content-Type": mimeTypes[path.extname(file).toLowerCase()] || "application/octet-stream"
    };
    if (status === 206) headers["Content-Range"] = `bytes ${start}-${end}/${info.size}`;
    res.writeHead(status, headers);
    if (req.method === "HEAD") {
      res.end();
      return;
    }

    const stream = fs.createReadStream(file, { start, end });
    stream.on("error", (error) => {
      console.error("Could not stream requested file.", error);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
    stream.pipe(res);
  });
});

const port = Number(process.env.PORT) || 8765;
server.listen(port, "127.0.0.1", () => {
  console.log(`Birthday website: http://127.0.0.1:${port}`);
});

server.on("error", (error) => {
  console.error("Could not start birthday website server.", error);
  process.exitCode = 1;
});
