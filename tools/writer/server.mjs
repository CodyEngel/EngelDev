// Local article editor. Start it with `npm run write` from the repo root.
// It only edits files in this clone: it never commits, pushes or deploys.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { formatChart } from "../../apps/web/lib/chart.mjs";
import { createStore, UserError } from "./articles.mjs";
import { startPreview } from "./preview.mjs";

const here = import.meta.dirname;
const webDir = path.join(here, "../../apps/web");
const port = Number(process.env.WRITER_PORT ?? 4321);
const MAX_BYTES = 30 * 1024 * 1024;

if (!fs.existsSync(path.join(webDir, "node_modules/@11ty/eleventy"))) {
  console.error("Dependencies are missing. Run `pnpm install` first, then try again.");
  process.exit(1);
}

const store = createStore({ webDir, trashDir: path.join(here, ".trash") });
let preview;

// The editor borrows the site's fonts and colors so it looks like the site.
const statics = {
  "/": [here, "public/index.html", "text/html"],
  "/app.js": [here, "public/app.js", "text/javascript"],
  "/style.css": [here, "public/style.css", "text/css"],
  "/css/tokens.css": [webDir, "css/tokens.css", "text/css"],
  "/css/fonts.css": [webDir, "css/fonts.css", "text/css"],
  "/assets/fonts/geist-sans.woff2": [webDir, "assets/fonts/geist-sans.woff2", "font/woff2"],
  "/assets/fonts/geist-mono.woff2": [webDir, "assets/fonts/geist-mono.woff2", "font/woff2"],
  "/favicon.ico": [webDir, "assets/favicon.svg", "image/svg+xml"],
};

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new UserError(413, "That file is too big. The limit is 30 MB.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJson(req) {
  try {
    return JSON.parse((await readBody(req)).toString("utf8"));
  } catch (error) {
    if (error instanceof UserError) throw error;
    throw new UserError(400, "The request wasn't valid JSON.");
  }
}

// Checks the data with the site's own chart code before it goes into an article.
function chartBlock(input) {
  try {
    return { block: formatChart(input) };
  } catch (error) {
    throw new UserError(400, error.message);
  }
}

async function api(req, url) {
  const [, , resource, file, action] = url.pathname.split("/").map(decodeURIComponent);
  const route = `${req.method} ${resource}${file ? "/file" : ""}${action ? `/${action}` : ""}`;
  switch (route) {
    case "GET preview": return preview.status(url.searchParams.get("slug"));
    case "POST chart": return chartBlock(await readJson(req));
    case "GET articles": return store.list();
    case "POST articles": return store.create(await readJson(req));
    case "GET articles/file": return store.read(file);
    case "PUT articles/file": return store.update(file, await readJson(req));
    case "POST articles/file/discard": return store.discard(file);
    case "POST articles/file/images": return store.addImage(file, req.headers["content-type"], await readBody(req));
    default: throw new UserError(404, "Not found.");
  }
}

const server = http.createServer(async (req, res) => {
  const send = (status, type, body) => {
    res.writeHead(status, { "content-type": `${type}; charset=utf-8`, "cache-control": "no-store" });
    res.end(body);
  };
  try {
    // Other websites open in the same browser must not be able to read or edit articles.
    const hosts = [`localhost:${port}`, `127.0.0.1:${port}`];
    if (!hosts.includes(req.headers.host)) throw new UserError(403, "Forbidden.");
    if (req.method !== "GET" && req.headers.origin !== `http://${req.headers.host}`) throw new UserError(403, "Forbidden.");

    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith("/api/")) {
      return send(200, "application/json", JSON.stringify(await api(req, url)));
    }
    const asset = Object.hasOwn(statics, url.pathname) && statics[url.pathname];
    if (!asset || req.method !== "GET") throw new UserError(404, "Not found.");
    send(200, asset[2], fs.readFileSync(path.join(asset[0], asset[1])));
  } catch (error) {
    if (!(error instanceof UserError)) console.error(error);
    send(error.status ?? 500, "application/json", JSON.stringify({ error: error.message, ...error.extra }));
  }
});

server.once("error", (error) => {
  if (error.code !== "EADDRINUSE") throw error;
  console.error(`Port ${port} is in use. The writer may already be open at http://localhost:${port}.`);
  console.error("To use another port: WRITER_PORT=4322 npm run write");
  process.exit(1);
});

server.listen(port, "127.0.0.1", async () => {
  preview = await startPreview(webDir);
  process.on("exit", preview.stop);
  const address = `http://localhost:${port}`;
  console.log(`Writer is open at ${address}\nPress Ctrl+C to stop.`);
  if (!process.argv.includes("--no-open")) {
    const opener = { darwin: "open", win32: "explorer" }[process.platform] ?? "xdg-open";
    spawn(opener, [address], { stdio: "ignore" }).on("error", () => {});
  }
});

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => process.exit(0));
