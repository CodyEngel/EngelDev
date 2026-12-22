// Reads and writes the markdown files in apps/web/blog/posts.
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const FILE = /^(\d{4}-\d{2}-\d{2})-([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FRONTMATTER = /^---\n([\s\S]*?\n)---[ \t]*(?:\n|$)/;
const RESERVED_SLUGS = ["index", "tags"];
const IMAGE_EXTENSIONS = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };

export class UserError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export function createStore({ webDir, trashDir }) {
  const postsDir = path.join(webDir, "blog/posts");
  const imagesDir = path.join(webDir, "assets/images/source");

  // Use the YAML parser Eleventy itself uses, so both read a file the same way.
  const eleventy = fs.realpathSync(path.join(webDir, "node_modules/@11ty/eleventy/package.json"));
  const yaml = createRequire(eleventy)("js-yaml");

  const files = () => fs.readdirSync(postsDir).filter((f) => FILE.test(f));

  function parse(file, raw) {
    const text = raw.replaceAll("\r\n", "\n");
    const match = text.match(FRONTMATTER);
    if (!match) throw new UserError(422, `${file} has no frontmatter, so the writer can't open it.`);
    let data;
    try {
      // JSON_SCHEMA leaves dates as the text that was typed.
      data = yaml.load(match[1], { schema: yaml.JSON_SCHEMA }) ?? {};
    } catch (error) {
      throw new UserError(422, `${file} has frontmatter that can't be read: ${error.reason ?? error.message}`);
    }
    const rest = text.slice(match[0].length);
    const body = rest.replace(/^\n+/, "");
    return {
      frontmatter: match[1],
      gap: rest.slice(0, rest.length - body.length),
      article: {
        file,
        slug: file.match(FILE)[2],
        title: String(data.title ?? ""),
        description: String(data.description ?? ""),
        date: String(data.date ?? "").slice(0, 10),
        tags: [data.tags ?? []].flat().map(String),
        draft: data.draft === true,
        body,
        version: createHash("sha256").update(raw).digest("hex"),
      },
    };
  }

  function load(file) {
    if (!FILE.test(file)) throw new UserError(400, "That isn't an article file name.");
    let raw;
    try {
      raw = fs.readFileSync(path.join(postsDir, file), "utf8");
    } catch (error) {
      if (error.code === "ENOENT") throw new UserError(404, `${file} no longer exists.`);
      throw error;
    }
    return { raw, ...parse(file, raw) };
  }

  const tagLine = (tag) => {
    const plain = /^[a-z0-9][a-z0-9 -]*$/i.test(tag) && yaml.load(tag) === tag;
    return `  - ${plain ? tag : JSON.stringify(tag)}\n`;
  };

  const serialize = {
    title: (v) => `title: ${JSON.stringify(v)}\n`,
    date: (v) => `date: ${v}\n`,
    description: (v) => `description: ${JSON.stringify(v)}\n`,
    tags: (v) => (v.length ? `tags:\n${v.map(tagLine).join("")}` : "tags: []\n"),
    draft: (v) => (v ? "draft: true\n" : ""),
  };

  // Replace one key and its indented or "- item" lines. Everything else stays as it was typed.
  function setKey(frontmatter, key, value) {
    const block = new RegExp(`^${key}:.*\\n(?:(?:[ \\t]+.*|- .*|)\\n)*`, "m");
    const next = serialize[key](value);
    return block.test(frontmatter) ? frontmatter.replace(block, () => next) : frontmatter + next;
  }

  function clean(input) {
    const line = (v) => String(v ?? "").replace(/\s+/g, " ").trim();
    const fields = {
      title: line(input.title),
      description: line(input.description),
      date: line(input.date),
      tags: [...new Set((input.tags ?? []).map((t) => line(t)).filter(Boolean))],
      draft: input.draft === true,
    };
    if (!fields.title) throw new UserError(400, "Add a title to save this.");
    const parsed = new Date(`${fields.date}T00:00:00Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== fields.date) {
      throw new UserError(400, "Pick a valid date to save this.");
    }
    return fields;
  }

  function checkSlug(slug, ownFile) {
    if (!SLUG.test(slug)) throw new UserError(400, "The web address can only use lowercase letters, numbers and single hyphens.");
    if (RESERVED_SLUGS.includes(slug)) throw new UserError(400, `The site already uses /blog/${slug}/. Pick another address.`);
    // The date isn't part of the URL, so two dates with one slug would still collide.
    const taken = files().find((f) => f !== ownFile && f.match(FILE)[2] === slug);
    if (taken) throw new UserError(400, `${taken} already uses that web address. Pick another one.`);
  }

  function assertReadsBack(file, text, fields, body) {
    const { article } = parse(file, text);
    for (const key of Object.keys(fields)) {
      if (JSON.stringify(article[key]) !== JSON.stringify(fields[key])) {
        throw new Error(`Refusing to write ${file}: "${key}" would not read back correctly.`);
      }
    }
    if (article.body !== body) throw new Error(`Refusing to write ${file}: the text would not read back correctly.`);
  }

  return {
    list() {
      return files()
        .map((file) => {
          try {
            const { body, version, ...summary } = load(file).article;
            return summary;
          } catch (error) {
            if (!(error instanceof UserError)) throw error;
            return { file, slug: file.match(FILE)[2], title: file, description: "", date: file.slice(0, 10), tags: [], draft: false };
          }
        })
        .sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
    },

    read: (file) => load(file).article,

    create(input) {
      const fields = clean({ ...input, description: "", tags: [], draft: true });
      checkSlug(input.slug);
      const file = `${fields.date}-${input.slug}.md`;
      const text = `---\n${Object.keys(serialize).map((k) => serialize[k](fields[k])).join("")}---\n\n`;
      assertReadsBack(file, text, fields, "");
      fs.writeFileSync(path.join(postsDir, file), text, { flag: "wx" });
      return load(file).article;
    },

    update(file, input) {
      const current = load(file);
      if (input.version !== current.article.version) {
        throw new UserError(409, "This file was changed outside the writer.", { article: current.article });
      }
      const fields = clean(input);
      const body = String(input.body ?? "").replaceAll("\r\n", "\n").replace(/^\n+/, "");

      let { frontmatter } = current;
      for (const key of Object.keys(fields)) {
        if (JSON.stringify(fields[key]) !== JSON.stringify(current.article[key])) {
          frontmatter = setKey(frontmatter, key, fields[key]);
        }
      }

      // Renaming changes the URL, so only drafts can be renamed.
      let target = file;
      if (current.article.draft) {
        checkSlug(input.slug, file);
        target = `${fields.date}-${input.slug}.md`;
      }

      let text = `---\n${frontmatter}---\n${current.gap || "\n"}${body}`;
      assertReadsBack(target, text, fields, body);
      if (current.raw.includes("\r\n")) text = text.replaceAll("\n", "\r\n");
      if (text !== current.raw) fs.writeFileSync(path.join(postsDir, file), text);
      if (target !== file) fs.renameSync(path.join(postsDir, file), path.join(postsDir, target));
      return load(target).article;
    },

    discard(file) {
      if (!load(file).article.draft) throw new UserError(400, "Only drafts can be discarded.");
      fs.mkdirSync(trashDir, { recursive: true });
      const name = `${Date.now()}-${file}`;
      fs.renameSync(path.join(postsDir, file), path.join(trashDir, name));
      return { trashed: path.join(trashDir, name) };
    },

    addImage(file, type, bytes) {
      load(file);
      const extension = IMAGE_EXTENSIONS[type];
      if (!extension) throw new UserError(415, "Use a PNG, JPEG, GIF or WebP image.");
      if (!bytes.length) throw new UserError(400, "That image is empty.");
      const base = file.replace(/\.md$/, "");
      const numbers = fs.readdirSync(imagesDir)
        .filter((f) => f.startsWith(`${base}-`))
        .map((f) => Number(f.slice(base.length + 1).match(/^(\d+)\./)?.[1] ?? 0));
      const name = `${base}-${Math.max(0, ...numbers) + 1}.${extension}`;
      fs.writeFileSync(path.join(imagesDir, name), bytes, { flag: "wx" });
      return { path: `../../assets/images/source/${name}` };
    },
  };
}
