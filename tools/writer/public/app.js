const $ = (id) => document.getElementById(id);
const AUTOSAVE_MS = 900;

let articles = [];
let current = null; // The open article as it was last read from or written to disk.
let form = { slug: "", date: "", tags: [] }; // Fields that only change once an edit is finished.
let saving = null;
let timer = 0;
let shownUrl = "";

// ---------- Server ----------

async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(`/api/${path}`, options);
  } catch {
    throw new Error("Can't reach the writer. Check that it's still running.");
  }
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error), { status: response.status, data });
  return data;
}
const send = (method, path, body) =>
  api(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const filePath = (file) => `articles/${encodeURIComponent(file)}`;

// ---------- Small helpers ----------

const slugify = (text) =>
  text.normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f'’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

// Local calendar date. toISOString() would give tomorrow's date on US evenings.
function today() {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
}

const showDate = (date) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });

function setStatus(text, isError = false) {
  $("status").textContent = text;
  $("status").classList.toggle("error", isError);
}

// Resolves to { choice, values }. Escape gives choice "".
function ask({ title, text = "", fields = [], buttons }) {
  const dialog = $("dialog");
  $("dialog-title").textContent = title;
  $("dialog-text").textContent = text;
  $("dialog-fields").replaceChildren(...fields.map(({ id, label, value = "", type = "text", options = [], placeholder = "", onInput }) => {
    const row = document.createElement("div");
    const labelEl = Object.assign(document.createElement("label"), { htmlFor: `ask-${id}`, textContent: label });
    const isInput = !["select", "textarea"].includes(type);
    const input = Object.assign(document.createElement(isInput ? "input" : type), { id: `ask-${id}` });
    if (isInput) input.type = type;
    if (type === "select") input.append(...options.map(([v, text]) => new Option(text, v)));
    else input.placeholder = placeholder;
    input.value = value;
    if (onInput) input.addEventListener("input", onInput);
    row.append(labelEl, input);
    return row;
  }));
  // The first button is the one Enter presses.
  $("dialog-buttons").replaceChildren(...buttons.map(([value, label], i) =>
    Object.assign(document.createElement("button"), { value, textContent: label, className: i ? "" : "primary" })));
  dialog.returnValue = "";
  dialog.showModal();
  (dialog.querySelector("input, select, textarea") ?? dialog.querySelector("button")).focus();
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => {
      const values = Object.fromEntries(fields.map(({ id }) => [id, $(`ask-${id}`).value]));
      resolve({ choice: dialog.returnValue, values });
    }, { once: true });
  });
}

const tell = (title, text) => ask({ title, text, buttons: [["ok", "OK"]] });

// ---------- Article list ----------

function renderList() {
  const query = $("search").value.trim().toLowerCase();
  const matches = articles.filter((a) => [a.title, ...a.tags].some((t) => t.toLowerCase().includes(query)));
  const nodes = [];
  for (const [heading, group] of [["Drafts", matches.filter((a) => a.draft)], ["Ready", matches.filter((a) => !a.draft)]]) {
    if (!group.length) continue;
    nodes.push(Object.assign(document.createElement("h2"), { textContent: heading }));
    for (const article of group) {
      const button = Object.assign(document.createElement("button"), { type: "button", textContent: article.title });
      button.append(Object.assign(document.createElement("small"), { textContent: showDate(article.date) }));
      button.setAttribute("aria-current", article.file === current?.file);
      button.addEventListener("click", () => open(article.file));
      nodes.push(button);
    }
  }
  if (!nodes.length) nodes.push(Object.assign(document.createElement("p"), { textContent: "No matching articles." }));
  $("list").replaceChildren(...nodes);
}

async function refreshList() {
  articles = await api("articles");
  const counts = new Map();
  for (const tag of articles.flatMap((a) => a.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  $("tag-options").replaceChildren(...[...counts].sort((a, b) => b[1] - a[1]).map(([value]) =>
    Object.assign(document.createElement("option"), { value })));
  renderList();
}

// ---------- Editor ----------

const edited = () => ({
  title: $("title").value,
  description: $("description").value,
  body: $("body").value.replace(/^\n+/, ""), // Files don't keep blank lines above the text.
  ...form,
});

function isDirty() {
  if (!current) return false;
  const now = edited();
  return Object.keys(now).some((key) => JSON.stringify(now[key]) !== JSON.stringify(current[key]));
}

function renderTags() {
  const chips = form.tags.map((tag) => {
    const chip = Object.assign(document.createElement("button"), { type: "button", textContent: `${tag} ×` });
    chip.setAttribute("aria-label", `Remove tag ${tag}`);
    chip.addEventListener("click", () => {
      form.tags = form.tags.filter((t) => t !== tag);
      renderTags();
      changed();
      $("tag-input").focus();
    });
    return chip;
  });
  $("tags").replaceChildren(...chips, $("tag-input"));
}

function renderCounts() {
  const words = $("body").value.match(/\S+/g)?.length ?? 0;
  $("words").textContent = `${words.toLocaleString()} ${words === 1 ? "word" : "words"}`;
  const length = $("description").value.length;
  $("description-count").textContent = length ? `(${length} characters)` : "";
}

function renderStage() {
  $("stage").textContent = current.draft ? "Draft" : "Ready";
  $("toggle-stage").textContent = current.draft ? "Mark as ready" : "Back to draft";
  $("discard").hidden = !current.draft;
  $("save").hidden = current.draft; // Drafts save themselves.
  $("slug").disabled = !current.draft;
  $("slug").title = current.draft ? "" : "Locked, so existing links keep working";
  document.title = `${current.title} · Writer`;
}

function fill(article) {
  current = article;
  form = { slug: article.slug, date: article.date, tags: [...article.tags] };
  for (const key of ["title", "description", "body", "slug", "date"]) $(key).value = article[key];
  $("tag-input").value = "";
  $("empty").hidden = true;
  $("editor").hidden = false;
  document.body.classList.add("editing");
  document.body.classList.remove("menu");
  history.replaceState(null, "", `#${article.file}`);
  setStatus("");
  renderTags();
  renderCounts();
  renderStage();
  renderList();
  updatePreview();
}

function close() {
  current = null;
  shownUrl = "";
  $("frame").removeAttribute("src");
  $("editor").hidden = true;
  $("empty").hidden = false;
  document.body.classList.remove("editing");
  document.title = "Writer";
  history.replaceState(null, "", location.pathname);
  renderList();
  updatePreview();
}

async function open(file) {
  if (file === current?.file) return document.body.classList.remove("menu");
  if (!(await settle())) return;
  try {
    fill(await api(filePath(file)));
    $("body").setSelectionRange(0, 0);
    $("body").scrollTop = 0;
  } catch (error) {
    await tell("This article can't be opened", error.message);
  }
}

// ---------- Saving ----------

function changed() {
  renderCounts();
  if (!current) return;
  clearTimeout(timer);
  if (!isDirty()) return setStatus("Saved");
  if (current.draft) {
    setStatus("Saving…");
    timer = setTimeout(save, AUTOSAVE_MS);
  } else {
    // A ready article may already be live, so it only changes on an explicit save.
    setStatus("Unsaved changes");
  }
}

// Returns true once everything on screen is on disk.
async function save(overrides = {}) {
  clearTimeout(timer);
  while (saving) await saving;
  if (!current) return true;
  if (!isDirty() && !Object.keys(overrides).length) {
    setStatus("Saved");
    return true;
  }
  saving = write(overrides);
  try {
    return await saving;
  } finally {
    saving = null;
  }
}

async function write(overrides) {
  const { file, version, draft } = current;
  const sent = { ...edited(), draft, version, ...overrides };
  setStatus("Saving…");
  try {
    const saved = await send("PUT", filePath(file), sent);
    current = saved;
    if (form.date === sent.date || overrides.date) form.date = $("date").value = saved.date;
    // The server trims these. Take its version unless they were edited again meanwhile.
    for (const key of ["title", "description"]) {
      if ($(key).value === sent[key] && document.activeElement !== $(key)) $(key).value = saved[key];
    }
    history.replaceState(null, "", `#${saved.file}`);
    renderStage();
    await refreshList();
    updatePreview();
    if (isDirty() && !onlySpacingDiffers()) changed();
    else setStatus("Saved");
    return true;
  } catch (error) {
    if (error.status === 409) return resolveConflict(error.data.article, overrides);
    setStatus(error.message, true);
    return false;
  }
}

// True while a trailing space is still being typed in a single-line field.
function onlySpacingDiffers() {
  const now = edited();
  const tidy = (v) => v.replace(/\s+/g, " ").trim();
  return ["body", "slug", "date"].every((k) => now[k] === current[k])
    && JSON.stringify(now.tags) === JSON.stringify(current.tags)
    && ["title", "description"].every((k) => tidy(now[k]) === current[k]);
}

async function resolveConflict(onDisk, overrides) {
  setStatus("Changed outside the writer", true);
  const { choice } = await ask({
    title: "This file was changed somewhere else",
    text: "Another app edited it after you opened it here. Which version do you want?",
    buttons: [["mine", "Keep what's on screen"], ["disk", "Load the other version"]],
  });
  if (choice === "mine") {
    current = { ...current, version: onDisk.version };
    return write(overrides);
  }
  if (choice === "disk") {
    fill(onDisk);
    return true;
  }
  return false;
}

// Before leaving an article: save a draft, or ask about a ready one.
async function settle() {
  commitFields();
  while (saving) await saving;
  if (!current || !isDirty() || onlySpacingDiffers()) return true;
  if (!current.draft) {
    const { choice } = await ask({
      title: "Save your changes?",
      text: `“${current.title}” has changes that aren't saved yet.`,
      buttons: [["save", "Save"], ["drop", "Don't save"], ["", "Cancel"]],
    });
    if (choice === "drop") return true;
    if (choice !== "save") return false;
    return save();
  }
  if (await save()) return true;
  const { choice } = await ask({
    title: "This draft couldn't be saved",
    text: $("status").textContent,
    buttons: [["", "Go back to it"], ["drop", "Leave without saving"]],
  });
  return choice === "drop";
}

// Address, date and tags take effect when you finish editing them, not on each key.
function commitFields() {
  if (!current) return;
  form.slug = $("slug").value = slugify($("slug").value) || current.slug;
  if ($("date").value) form.date = $("date").value;
  else $("date").value = form.date;
  addTags($("tag-input").value);
}

function addTags(text) {
  const next = text.split(",").map((t) => t.trim().toLowerCase()).filter((t) => t && !form.tags.includes(t));
  $("tag-input").value = "";
  if (!next.length) return;
  form.tags = [...new Set([...form.tags, ...next])];
  renderTags();
}

// ---------- Actions ----------

async function newArticle() {
  if (!(await settle())) return;
  let ownSlug = false;
  let values = { title: "", slug: "" };
  let text = "It starts as a draft, which the site leaves out.";
  for (;;) {
    const answer = ask({
      title: "New article",
      text,
      fields: [
        { id: "title", label: "Title", value: values.title, onInput: (e) => { if (!ownSlug) $("ask-slug").value = slugify(e.target.value); } },
        { id: "slug", label: "Web address, after /blog/", value: values.slug, onInput: (e) => { ownSlug = e.target.value !== ""; } },
      ],
      buttons: [["create", "Create draft"], ["", "Cancel"]],
    });
    const result = await answer;
    if (result.choice !== "create") return;
    values = { title: result.values.title, slug: slugify(result.values.slug || result.values.title) };
    try {
      const article = await send("POST", "articles", { ...values, date: today() });
      $("search").value = "";
      fill(article);
      await refreshList();
      $("body").focus();
      return;
    } catch (error) {
      text = error.message;
    }
  }
}

async function toggleStage() {
  commitFields();
  if (current.draft) {
    const { choice, values } = await ask({
      title: "Mark as ready?",
      text: `${$("description").value.trim() ? "" : "There's no description yet. The blog list and search results use it.\n\n"}The site will include this article the next time it's built and deployed. Nothing is published from here.`,
      fields: [{ id: "date", label: "Date shown on the article", type: "date", value: today() }],
      buttons: [["ready", "Mark as ready"], ["", "Cancel"]],
    });
    if (choice === "ready") await save({ draft: false, date: values.date || form.date });
  } else {
    const { choice } = await ask({
      title: "Move back to draft?",
      text: "If this article is already on the site, the next deploy will take it down. When deploying from this computer, run npm run clean in apps/web before you build, or the old page stays.",
      buttons: [["draft", "Move to draft"], ["", "Cancel"]],
    });
    if (choice === "draft") await save({ draft: true });
  }
}

async function discard() {
  const { choice } = await ask({
    title: `Discard “${current.title}”?`,
    text: "The file moves to tools/writer/.trash, so you can still get it back. Its images stay where they are.",
    buttons: [["discard", "Discard draft"], ["", "Cancel"]],
  });
  if (choice !== "discard") return;
  clearTimeout(timer);
  while (saving) await saving;
  try {
    await send("POST", `${filePath(current.file)}/discard`, {});
    close();
    await refreshList();
  } catch (error) {
    setStatus(error.message, true);
  }
}

// ---------- Text formatting ----------

// insertText keeps the browser's own undo history working.
function replaceText(start, end, text, selectFrom = start + text.length, selectTo = selectFrom) {
  const body = $("body");
  body.focus();
  body.setSelectionRange(start, end);
  document.execCommand(text ? "insertText" : "delete", false, text);
  body.setSelectionRange(selectFrom, selectTo);
}

function wrap(mark, placeholder) {
  const { value, selectionStart: start, selectionEnd: end } = $("body");
  const n = mark.length;
  if (start !== end && value.slice(start - n, start) === mark && value.slice(end, end + n) === mark) {
    return replaceText(start - n, end + n, value.slice(start, end), start - n, end - n);
  }
  const text = value.slice(start, end) || placeholder;
  replaceText(start, end, mark + text + mark, start + n, start + n + text.length);
}

function prefixLines(prefix) {
  const { value, selectionStart, selectionEnd } = $("body");
  const start = value.lastIndexOf("\n", selectionStart - 1) + 1;
  const newline = value.indexOf("\n", selectionEnd);
  const end = newline < 0 ? value.length : newline;
  const lines = value.slice(start, end).split("\n");
  const remove = lines.every((l) => l.startsWith(prefix));
  const text = lines.map((l) => (remove ? l.slice(prefix.length) : prefix + l)).join("\n");
  replaceText(start, end, text);
}

const formats = {
  heading: () => prefixLines("## "),
  quote: () => prefixLines("> "),
  list: () => prefixLines("- "),
  bold: () => wrap("**", "bold text"),
  italic: () => wrap("*", "italic text"),
  link() {
    const { value, selectionStart: start, selectionEnd: end } = $("body");
    const text = value.slice(start, end) || "link text";
    const at = start + text.length + 3;
    replaceText(start, end, `[${text}](https://)`, at, at + 8);
  },
  code() {
    const { value, selectionStart: start, selectionEnd: end } = $("body");
    const text = value.slice(start, end);
    if (text && !text.includes("\n")) return wrap("`", "");
    const before = start && value[start - 1] !== "\n" ? "\n\n" : "";
    replaceText(start, end, `${before}\`\`\`\n${text}\n\`\`\`\n`, start + before.length + 3);
  },
};

// Inserts text as its own paragraph and returns the position after it.
function insertBlock(at, block) {
  const { value } = $("body");
  const before = at && !value.slice(0, at).endsWith("\n\n") ? (value[at - 1] === "\n" ? "\n" : "\n\n") : "";
  const rest = value.slice(at);
  const after = rest.startsWith("\n\n") ? "" : rest.startsWith("\n") ? "\n" : "\n\n";
  const text = before + block + after;
  replaceText(at, at, text);
  return at + text.length;
}

const chartExample = "Month, Merged PRs, Lines changed\nOct, 116, 262\nNov, 316, 463.5";
const chartHints = {
  bar: "Data: a label, then one column of numbers per series",
  "bar trend": "Data: a label, then one column of numbers per series (3 rows or more)",
  line: "Data: a label, then one column of numbers per series",
  scatter: "Data: a label, then the x and y values",
};

async function addChart() {
  const at = $("body").selectionEnd;
  let values = { type: "bar", title: "", unit: "", data: "" };
  let text = "Paste rows from a spreadsheet, or type them with commas. The first row names the columns.";
  for (;;) {
    const answer = ask({
      title: "Add chart",
      text,
      fields: [
        { id: "type", label: "Type", type: "select", value: values.type, options: [["bar", "Bar"], ["bar trend", "Bar with trendline"], ["line", "Line"], ["scatter", "Scatter plot"]],
          onInput: (e) => { document.querySelector("label[for=ask-data]").textContent = chartHints[e.target.value]; } },
        { id: "title", label: "Title", value: values.title },
        { id: "unit", label: "Unit, shown under the title (optional)", value: values.unit },
        { id: "data", label: chartHints[values.type], type: "textarea", value: values.data, placeholder: chartExample },
      ],
      buttons: [["add", "Add chart"], ["", "Cancel"]],
    });
    const result = await answer;
    if (result.choice !== "add") return;
    values = result.values;
    try {
      const { block } = await send("POST", "chart", values);
      insertBlock(at, block);
      return;
    } catch (error) {
      text = error.message;
    }
  }
}

async function addImages(files) {
  const images = [...files].filter((f) => f.type.startsWith("image/"));
  let at = $("body").selectionEnd;
  for (const image of images) {
    const { choice, values } = await ask({
      title: images.length > 1 ? `Add ${image.name}` : "Add image",
      fields: [
        { id: "alt", label: "Description, for people who can't see it" },
        { id: "caption", label: "Caption shown under the image (optional)" },
      ],
      buttons: [["add", "Add image"], ["", "Cancel"]],
    });
    if (choice !== "add") continue;
    try {
      const { path } = await api(`${filePath(current.file)}/images`, { method: "POST", headers: { "content-type": image.type }, body: image });
      const alt = values.alt.replace(/[\\[\]]/g, "\\$&");
      const caption = values.caption ? ` "${values.caption.replace(/[\\"]/g, "\\$&")}"` : "";
      at = insertBlock(at, `![${alt}](${path}${caption})`);
    } catch (error) {
      await tell("That image wasn't added", error.message);
    }
  }
}

// ---------- Preview ----------

const previewOpen = () => !$("preview").hidden;

function setPreview(isOpen) {
  $("preview").hidden = !isOpen;
  document.body.classList.toggle("previewing", isOpen && !!current);
  $("toggle-preview").setAttribute("aria-pressed", isOpen);
  updatePreview();
}

// The frame is the site's own dev server, which reloads itself after each save.
// This only picks the page to show and passes on build errors.
async function updatePreview() {
  document.body.classList.toggle("previewing", previewOpen() && !!current);
  if (!previewOpen() || !current) return;
  const { slug } = current;
  let result;
  try {
    result = await api(`preview?slug=${encodeURIComponent(slug)}`);
  } catch (error) {
    $("preview-note").textContent = error.message;
    return;
  }
  if (slug !== current?.slug) return;
  if (result.url && result.url !== shownUrl) $("frame").src = shownUrl = result.url;
  $("preview-note").textContent =
    result.state === "failed" ? `The site can't build this yet:\n${result.error}`
    : result.state === "stopped" ? result.error
    : result.url ? "" : "Building the preview…";
}
setInterval(() => { if (!document.hidden) updatePreview(); }, 1500);

// ---------- Events ----------

$("new").addEventListener("click", newArticle);
$("search").addEventListener("input", renderList);
$("menu").addEventListener("click", () => document.body.classList.toggle("menu"));
$("main").addEventListener("pointerdown", (e) => { if (e.target !== $("menu")) document.body.classList.remove("menu"); });
$("save").addEventListener("click", () => { commitFields(); save(); });
$("toggle-stage").addEventListener("click", toggleStage);
$("discard").addEventListener("click", discard);
$("toggle-preview").addEventListener("click", () => {
  setPreview(!previewOpen());
  localStorage.setItem("preview", previewOpen() ? "open" : "closed");
});
$("editor").addEventListener("submit", (e) => e.preventDefault());

for (const id of ["title", "description", "body"]) $(id).addEventListener("input", changed);
for (const id of ["slug", "date", "tag-input"]) $(id).addEventListener("change", () => { commitFields(); changed(); });
$("title").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("body").focus(); } });
$("tag-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === ",") {
    e.preventDefault();
    addTags(e.target.value);
    changed();
    $("tag-input").focus();
  } else if (e.key === "Backspace" && !e.target.value && form.tags.length) {
    form.tags = form.tags.slice(0, -1);
    renderTags();
    changed();
    $("tag-input").focus();
  }
});

// Keep the text selected when a toolbar button is pressed.
$("tools").addEventListener("mousedown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
$("tools").addEventListener("click", (e) => formats[e.target.closest("[data-format]")?.dataset.format]?.());
$("chart").addEventListener("click", addChart);
$("image").addEventListener("click", () => $("image-file").click());
$("image-file").addEventListener("change", async (e) => { const files = [...e.target.files]; e.target.value = ""; await addImages(files); });

$("body").addEventListener("paste", (e) => {
  const files = [...e.clipboardData.files];
  const text = e.clipboardData.getData("text/plain");
  if (files.some((f) => f.type.startsWith("image/")) && !text) {
    e.preventDefault();
    return addImages(files);
  }
  const { value, selectionStart: start, selectionEnd: end } = $("body");
  if (start !== end && /^https?:\/\/\S+$/.test(text.trim()) && !/^https?:\/\//.test(value.slice(start, end))) {
    e.preventDefault();
    replaceText(start, end, `[${value.slice(start, end)}](${text.trim()})`);
  }
});
$("body").addEventListener("dragover", (e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); $("body").classList.add("dropping"); } });
$("body").addEventListener("dragleave", () => $("body").classList.remove("dropping"));
$("body").addEventListener("drop", (e) => {
  $("body").classList.remove("dropping");
  if (!e.dataTransfer.files.length) return;
  e.preventDefault();
  addImages(e.dataTransfer.files);
});
// A file dropped anywhere else would otherwise replace this page.
for (const type of ["dragover", "drop"]) addEventListener(type, (e) => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); });

addEventListener("keydown", (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || $("dialog").open || !current) return;
  const key = e.key.toLowerCase();
  if (key === "s") {
    e.preventDefault();
    commitFields();
    save();
  } else if (document.activeElement === $("body") && { b: 1, i: 1, k: 1 }[key]) {
    e.preventDefault();
    formats[{ b: "bold", i: "italic", k: "link" }[key]]();
  }
});
addEventListener("beforeunload", (e) => { if (isDirty() && !onlySpacingDiffers()) e.preventDefault(); });

// ---------- Start ----------

$("details").open = localStorage.getItem("details") !== "closed";
$("details").addEventListener("toggle", () => localStorage.setItem("details", $("details").open ? "open" : "closed"));
setPreview(localStorage.getItem("preview") !== "closed" && innerWidth > 1200);
try {
  await refreshList();
  const file = decodeURIComponent(location.hash.slice(1));
  if (articles.some((a) => a.file === file)) await open(file);
} catch (error) {
  await tell("The articles couldn't be loaded", error.message);
}
