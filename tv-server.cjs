/**
 * Production entry: serve /api/media/* with real Content-Length (Smart-TV safe),
 * proxy everything else to the Next standalone server on an internal port.
 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const PUBLIC_PORT = Number(process.env.PORT || 3000);
const INTERNAL_PORT = Number(process.env.INTERNAL_PORT || 3001);
const HOSTNAME = process.env.HOSTNAME || "0.0.0.0";

function readItem(id) {
  for (const screen of ["1", "2"]) {
    const file = path.join(DATA_DIR, `playlist-${screen}.json`);
    if (!fs.existsSync(file)) continue;
    try {
      const playlist = JSON.parse(fs.readFileSync(file, "utf8"));
      const item = (playlist.items || []).find((entry) => entry.id === id);
      if (item) return item;
    } catch {
      // ignore bad playlist
    }
  }
  return null;
}

/** Pipe a file to the client; release the fd on client abort and never throw. */
function streamFile(res, filePath, options) {
  const stream = fs.createReadStream(filePath, options);
  const cleanup = () => stream.destroy();
  res.on("close", cleanup);
  stream.on("error", () => {
    if (!res.headersSent) res.writeHead(500);
    res.destroy();
  });
  stream.pipe(res);
}

function sendVideo(req, res, filePath, mime) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    res.writeHead(404);
    res.end("not found");
    return;
  }

  const total = stat.size;
  const type = mime || "video/mp4";
  const range = req.headers.range;

  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Content-Type", type);

  if (req.method === "HEAD") {
    res.writeHead(200, { "Content-Length": total });
    res.end();
    return;
  }

  if (range) {
    const match = /bytes=(\d+)-(\d*)/.exec(range);
    if (!match) {
      res.writeHead(416);
      res.end();
      return;
    }
    const start = Number(match[1]);
    const end = match[2]
      ? Number(match[2])
      : Math.min(start + 4 * 1024 * 1024 - 1, total - 1);
    if (Number.isNaN(start) || start >= total || start > end) {
      res.writeHead(416, { "Content-Range": `bytes */${total}` });
      res.end();
      return;
    }
    const safeEnd = Math.min(end, total - 1);
    res.writeHead(206, {
      "Content-Range": `bytes ${start}-${safeEnd}/${total}`,
      "Content-Length": safeEnd - start + 1,
    });
    streamFile(res, filePath, { start, end: safeEnd });
    return;
  }

  res.writeHead(200, { "Content-Length": total });
  streamFile(res, filePath);
}

function proxy(req, res) {
  const headers = { ...req.headers, host: `127.0.0.1:${INTERNAL_PORT}` };
  const upstream = http.request(
    {
      hostname: "127.0.0.1",
      port: INTERNAL_PORT,
      path: req.url,
      method: req.method,
      headers,
    },
    (up) => {
      res.writeHead(up.statusCode || 502, up.headers);
      up.pipe(res);
    },
  );
  upstream.setTimeout(15_000, () => upstream.destroy(new Error("timeout")));
  upstream.on("error", () => {
    if (!res.headersSent) res.writeHead(502, { "Cache-Control": "no-store" });
    res.end("bad gateway");
  });
  res.on("close", () => upstream.destroy());
  req.pipe(upstream);
}

function handleMedia(req, res) {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const parts = url.pathname.split("/").filter(Boolean);
  // /api/media/:id
  const id = parts[2] ? parts[2].split("?")[0] : "";
  if (!id) {
    res.writeHead(400);
    res.end("id required");
    return;
  }
  const item = readItem(id);
  if (!item) {
    res.writeHead(404);
    res.end("not found");
    return;
  }
  const filePath = path.join(DATA_DIR, "videos", item.filename);
  sendVideo(req, res, filePath, item.mimeType || "video/mp4");
}

const publicServer = http.createServer((req, res) => {
  const pathname = (req.url || "/").split("?")[0];
  if (
    (req.method === "GET" || req.method === "HEAD") &&
    pathname.startsWith("/api/media/")
  ) {
    handleMedia(req, res);
    return;
  }
  proxy(req, res);
});

// A single bad request must never take both TVs down.
process.on("uncaughtException", (err) => {
  console.error("[tv-server] uncaughtException", err);
});
process.on("unhandledRejection", (err) => {
  console.error("[tv-server] unhandledRejection", err);
});

publicServer.keepAliveTimeout = 65_000;
publicServer.headersTimeout = 70_000;

/** Restart the container if Next stops answering (hung but not exited). */
function startWatchdog() {
  let failures = 0;
  setInterval(() => {
    const probe = http.get(
      {
        hostname: "127.0.0.1",
        port: INTERNAL_PORT,
        path: "/api/kiosk",
        timeout: 5000,
      },
      (r) => {
        r.resume();
        failures = r.statusCode && r.statusCode < 500 ? 0 : failures + 1;
        if (failures >= 4) process.exit(1);
      },
    );
    const fail = () => {
      failures += 1;
      probe.destroy();
      if (failures >= 4) {
        console.error("[tv-server] next unresponsive, exiting for restart");
        process.exit(1);
      }
    };
    probe.on("timeout", fail);
    probe.on("error", fail);
  }, 30_000);
}

function startNext() {
  const env = {
    ...process.env,
    PORT: String(INTERNAL_PORT),
    HOSTNAME: "127.0.0.1",
  };
  const child = spawn(process.execPath, ["server.js"], {
    cwd: __dirname,
    env,
    stdio: ["ignore", "inherit", "inherit"],
  });
  child.on("exit", (code) => {
    console.error("[tv-server] next exited", code);
    process.exit(code || 1);
  });
  return child;
}

startNext();

// Give Next a moment, then bind public port
setTimeout(() => {
  startWatchdog();
  publicServer.listen(PUBLIC_PORT, HOSTNAME, () => {
    console.log(
      `[tv-server] public :${PUBLIC_PORT} → next :${INTERNAL_PORT} (media direct)`,
    );
  });
}, 800);
