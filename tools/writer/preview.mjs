// Runs the real site, drafts included, so the preview matches what will be published.
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createServer } from "node:net";
import path from "node:path";

const OUTPUT = ".cache/writer-preview"; // Never _site: that folder is what gets deployed.

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = createServer().once("error", reject);
    probe.listen(0, () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

export async function startPreview(webDir) {
  const status = { state: "starting", origin: null, error: null };
  fs.rmSync(path.join(webDir, OUTPUT), { recursive: true, force: true });

  const child = spawn(
    process.execPath,
    ["node_modules/@11ty/eleventy/cmd.cjs", "--serve", `--port=${await freePort()}`, `--output=${OUTPUT}`],
    { cwd: webDir, env: { ...process.env, SHOW_DRAFTS: "1", NO_COLOR: "1" }, stdio: ["ignore", "pipe", "pipe"] },
  );

  let problem = [];
  let failed = false;
  const onLine = (raw) => {
    const line = raw.replace(/\x1b\[[0-9;]*m/g, "").replace(/^\[11ty\]\s?/, "");
    const server = line.match(/Server at (http:\/\/localhost:\d+)/);
    if (server) {
      status.origin = server[1];
      if (!failed) status.state = "ready";
    } else if (/^File (changed|added|deleted)/.test(line)) {
      failed = false;
      problem = [];
    } else if (/^Problem writing|^Eleventy .*error/i.test(line)) {
      failed = true;
      problem = [];
    } else if (failed && /^\d+\. /.test(line)) {
      problem.push(line.replace(/^\d+\. /, ""));
      Object.assign(status, { state: "failed", error: problem.join("\n") });
    } else if (!failed && /^(Copied .*)?Wrote \d+ files?/.test(line)) {
      Object.assign(status, { state: status.origin ? "ready" : "starting", error: null });
    }
  };

  for (const stream of [child.stdout, child.stderr]) {
    let rest = "";
    stream.setEncoding("utf8").on("data", (chunk) => {
      const lines = (rest + chunk).split("\n");
      rest = lines.pop();
      lines.forEach(onLine);
    });
  }
  child.on("exit", () => Object.assign(status, { state: "stopped", origin: null, error: "The preview stopped. Restart the writer to bring it back." }));

  return {
    stop: () => child.kill(),
    async status(slug) {
      let url = null;
      if (status.origin && slug) {
        const page = `${status.origin}/blog/${encodeURIComponent(slug)}/`;
        const found = await fetch(page).then((r) => r.ok, () => false);
        if (found) url = page;
      }
      return { state: status.state, error: status.error, url };
    },
  };
}
