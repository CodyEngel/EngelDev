// Turns a {% chart %} block into static HTML. The page needs no JavaScript to show it:
// js/chart.js only adds the tooltip. Usage is described in the repo README.

const TYPES = { bar: "Bar chart", line: "Line chart", scatter: "Scatter plot" };
const TREND = "bar trend"; // A bar chart with a straight line of best fit over each series.
const MIN_TREND_ROWS = 3;
const MAX_SERIES = 8; // One per --chart-N color in css/tokens.css.

const escape = (text) =>
    String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const percent = (fraction) => `${Number((fraction * 100).toFixed(3))}%`;
const fullNumber = new Intl.NumberFormat("en-US", { maximumFractionDigits: 10 });
const shortNumber = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 10 });

// Splits comma-separated text, or tab-separated text as pasted from a spreadsheet.
function splitRow(line, separator) {
    const cells = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (quoted && c === '"' && line[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"' && (quoted || !cell.trim())) { quoted = !quoted; if (quoted) cell = ""; }
        else if (c === separator && !quoted) { cells.push(cell.trim()); cell = ""; }
        else cell += c;
    }
    return [...cells, cell.trim()];
}

function toNumber(text) {
    const plain = /^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(text) ? text.replaceAll(",", "") : text;
    return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(plain) ? Number(plain) : NaN;
}

export function parseChart(type, title, unit, data) {
    const name = title ? `Chart "${title}"` : "A chart";
    const fail = (message) => { throw new Error(`${name}: ${message}`); };

    const trend = type === TREND;
    if (trend) type = "bar";
    if (!Object.hasOwn(TYPES, type)) fail(`"${type ?? ""}" isn't a chart type. Use bar, ${TREND}, line or scatter.`);
    if (!String(title ?? "").trim()) fail("add a title after the type.");

    const lines = String(data).split(/\r?\n/).filter((line) => line.trim());
    if (lines.length < 2) fail("add a row of column names, then at least one row of data.");
    const separator = lines[0].includes("\t") ? "\t" : ",";
    const [columns, ...rows] = lines.map((line) => splitRow(line, separator));

    if (columns.slice(1).some((c) => !c)) fail("every column after the first needs a name.");
    if (type === "scatter" && columns.length !== 3) fail("a scatter plot needs exactly three columns: a label, x and y.");
    if (trend && rows.length < MIN_TREND_ROWS) fail(`a trendline needs at least ${MIN_TREND_ROWS} rows of data.`);
    if (columns.length < 2) fail("add at least one column of numbers.");
    if (columns.length - 1 > MAX_SERIES) fail(`it has ${columns.length - 1} data columns. The most that stay readable is ${MAX_SERIES}.`);

    return {
        type,
        trend,
        title: String(title).trim(),
        unit: String(unit ?? "").trim(),
        columns,
        rows: rows.map(([label, ...cells]) => {
            if (cells.length !== columns.length - 1) {
                fail(`the "${label}" row has ${cells.length + 1} values, but there are ${columns.length} columns. Put quotes around numbers like "1,200".`);
            }
            const values = cells.map((cell, i) => {
                const value = toNumber(cell);
                if (!Number.isFinite(value)) fail(`"${cell}" in the "${label}" row, "${columns[i + 1]}" column, isn't a number.`);
                return value;
            });
            return { label, values };
        }),
    };
}

// Round axis values covering the data. Bars always start at zero.
function makeScale(values, fromZero) {
    let min = values.reduce((a, b) => Math.min(a, b));
    let max = values.reduce((a, b) => Math.max(a, b));
    if (fromZero || (min > 0 && min < max / 2)) min = Math.min(0, min);
    if (fromZero || (max < 0 && max > min / 2)) max = Math.max(0, max);
    if (min === max) {
        const pad = Math.abs(min) / 2 || 1;
        max += pad;
        if (!fromZero) min -= pad;
    }
    const rough = (max - min) / 4;
    const power = 10 ** Math.floor(Math.log10(rough));
    const step = [1, 2, 2.5, 5, 10].find((s) => s * power >= rough * 0.999) * power;
    const low = Math.floor(min / step + 1e-9);
    const high = Math.ceil(max / step - 1e-9);
    const ticks = Array.from({ length: high - low + 1 }, (_, i) => Number(((low + i) * step).toPrecision(12)));
    // Shorten big numbers (10K, 1.5M), but never by rounding: close ticks would look the same.
    const compact = ticks.some((t) => Math.abs(t) >= 10000) && ticks.every((t) => shortNumber.format(t).length <= 7);
    return {
        ticks,
        at: (value) => (value - low * step) / ((high - low) * step),
        format: (tick) => (compact ? shortNumber : fullNumber).format(tick),
    };
}

// Least-squares line through the values, as [row, value] ends. It stops at zero when
// the data never crosses zero, so a steep trend can't suggest impossible values.
function trendEnds(values) {
    const last = values.length - 1;
    const middle = last / 2;
    const mean = values.reduce((a, b) => a + b) / values.length;
    const spread = values.reduce((sum, _, i) => sum + (i - middle) ** 2, 0);
    const slope = values.reduce((sum, v, i) => sum + (i - middle) * (v - mean), 0) / spread;
    const at = (i) => mean + slope * (i - middle);
    return [0, last].map((i) => {
        const crosses = values.every((v) => v >= 0) ? at(i) < 0 : values.every((v) => v <= 0) && at(i) > 0;
        return crosses ? [middle - mean / slope, 0] : [i, at(i)];
    });
}

// What to do when the longest word is wider than its slot. The numbers are rough plot
// widths, in pixels, for the four container sizes in css/chart.css. Every bar keeps its
// name, turned on its side if needed. A line's labels are a sequence, so some can go.
const PLOT_WIDTHS = { full: 920, wide: 640, medium: 400, narrow: 215 };
const SIDEWAYS = 16;

function labelClasses(rows, type) {
    const longest = Math.max(...rows.map((r) => Math.max(...r.label.split(/\s+/).map((w) => w.length))));
    const needed = longest * 7.7 + 6;
    return (i) => Object.entries(PLOT_WIDTHS).map(([size, width]) => {
        const slot = width / rows.length;
        if (needed <= slot) return "";
        const sideways = type === "bar";
        const hide = i % Math.ceil((sideways ? SIDEWAYS : needed) / slot) ? ` hide-${size}` : "";
        return (sideways ? ` sideways-${size}` : "") + hide;
    }).join("");
}

export function renderChart(type, title, unit, data) {
    const chart = parseChart(type, title, unit, data);
    const { columns, rows, trend } = chart;
    type = chart.type;
    const scatter = type === "scatter";
    const trends = trend ? columns.slice(1).map((_, s) => trendEnds(rows.map((r) => r.values[s]))) : [];
    const plotted = rows.flatMap((r) => (scatter ? [r.values[1]] : r.values));
    // A trend can end above the tallest bar, so the axis makes room for it too.
    const y = makeScale([...plotted, ...trends.flat().map(([, value]) => value)], type === "bar");
    const top = (value) => percent(1 - y.at(value));
    const band = (i) => (i + 0.5) / rows.length;

    const polyline = (points, className) =>
        `<polyline class="${className}" points="${points.map((p) => p.map((n) => Number((n * 100).toFixed(3))).join(",")).join(" ")}" vector-effect="non-scaling-stroke"></polyline>`;
    const svg = (lines) => `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${lines}</svg>`;

    let marks;
    let xAxis;
    if (scatter) {
        const x = makeScale(rows.map((r) => r.values[0]), false);
        marks = rows.map((r) => `<i class="chart-dot chart-s1" style="left:${percent(x.at(r.values[0]))};top:${top(r.values[1])}"></i>`).join("");
        xAxis = x.ticks.map((t) => `<span class="chart-x-tick" style="left:${percent(x.at(t))}">${escape(x.format(t))}</span>`).join("");
    } else {
        const hidden = labelClasses(rows, type);
        xAxis = rows.map((r, i) => `<span class="chart-x-label${hidden(i)}"><span>${escape(r.label)}</span></span>`).join("");
        if (type === "bar") {
            marks = rows.map((r) => `<span class="chart-band">${r.values.map((v, s) => {
                const size = Math.abs(y.at(v) - y.at(0));
                return `<span><i class="chart-bar chart-s${s + 1}${v < 0 ? " chart-negative" : ""}" style="top:${top(Math.max(v, 0))};height:${percent(size)}"></i></span>`;
            }).join("")}</span>`).join("");
            if (trend) {
                const lines = trends.map((ends) => ends.map(([i, v]) => [band(i), 1 - y.at(v)]));
                // Every outline goes under every line, so crossing trends don't erase each other.
                marks += svg(lines.map((ends) => polyline(ends, "chart-halo")).join("")
                    + lines.map((ends, s) => polyline(ends, `chart-trend chart-s${s + 1}`)).join(""));
            }
        } else {
            const series = columns.slice(1).map((_, s) => rows.map((r, i) => [band(i), 1 - y.at(r.values[s])]));
            const lines = series.map((points, s) => polyline(points, `chart-s${s + 1}`)).join("");
            const dots = series.map((points, s) => points.map(([left, down], i) =>
                `<i class="chart-dot chart-s${s + 1}${rows.length === 1 ? " chart-lone" : ""}" data-row="${i}" style="left:${percent(left)};top:${percent(down)}"></i>`).join("")).join("");
            marks = svg(lines) + dots;
        }
    }

    const grid = y.ticks.map((t) =>
        `<span class="chart-grid${t === 0 ? " chart-zero" : ""}" style="top:${top(t)}"><span>${escape(y.format(t))}</span></span>`).join("");
    const gutter = Math.max(...y.ticks.map((t) => y.format(t).length));
    const legend = !scatter && (columns.length > 2 || trend)
        ? `<div class="chart-legend">${columns.slice(1).map((c, s) => `<span><i class="chart-s${s + 1}"></i>${escape(c)}</span>`).join("")}${trend ? '<span><i class="chart-trend-key"></i>Linear trend</span>' : ""}</div>` : "";
    const option = (value, label, icon, checked) =>
        `<label title="${label}"><input type="radio" name="view" value="${value}"${checked ? " checked" : ""}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="${icon}"></path></svg><span class="chart-hidden">${label}</span></label>`;
    const row = (r) => `<tr><th scope="row">${escape(r.label)}</th>${r.values.map((v) => `<td>${fullNumber.format(v)}</td>`).join("")}</tr>`;

    // One line with blank lines around it, so Markdown passes it through untouched.
    return "\n\n" + [
        `<figure class="chart" data-chart="${type}">`,
        `<figcaption class="chart-head"><span class="chart-title">${escape(chart.title)}</span>${chart.unit ? `<span class="chart-unit">${escape(chart.unit)}</span>` : ""}</figcaption>`,
        // Radio buttons in their own form switch views without JavaScript or page-wide ids.
        `<form class="chart-switch" role="radiogroup" aria-label="View">${option("chart", "Chart", "M3 3v14h14M6 12l4-4 3 2 4-5", true)}${option("table", "Table", "M3 4h14v12H3zM3 8h14M3 12h14M8 4v12", false)}</form>`,
        `<div class="chart-view" style="--gutter:${gutter}ch">`,
        scatter ? `<div class="chart-y-name">${escape(columns[2])}</div>` : "",
        `<div class="chart-plot" role="img" aria-label="${escape(`${TYPES[type]}${trend ? " with trendline" : ""}: ${chart.title}. The table view lists every value.`)}">${grid}<div class="chart-marks">${marks}</div></div>`,
        `<div class="chart-x" aria-hidden="true">${xAxis}</div>`,
        scatter ? `<div class="chart-x-name">${escape(columns[1])}</div>` : "",
        `${legend}</div>`,
        `<div class="chart-table"><table><thead><tr>${columns.map((c) => `<th scope="col">${escape(c)}</th>`).join("")}</tr></thead><tbody>${rows.map(row).join("")}</tbody></table></div>`,
        "</figure>",
    ].join("") + "\n\n";
}

// The block to paste into an article. Throws the same errors as a site build.
export function formatChart({ type, title, unit, data }) {
    const chart = parseChart(type, title, unit, data);
    for (const text of [chart.title, chart.unit, data]) {
        if (/\{%|%\}|\{\{|\}\}/.test(text)) throw new Error("Charts can't contain {{, }}, {% or %}.");
    }
    // Block settings can't hold both kinds of straight quote, so use curly ones if needed.
    const quote = (text) => (text.includes('"') ? `'${text.replaceAll("'", "’")}'` : `"${text}"`);
    const cell = (text) => (/[",]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);
    const line = (cells) => cells.map(cell).join(", ");
    const settings = [chart.trend ? TREND : chart.type, chart.title, chart.unit].filter(Boolean).map((s) => quote(s.replace(/\s+/g, " ").replaceAll("\\", "")));
    return [
        `{% chart ${settings.join(", ")} %}`,
        line(chart.columns),
        ...chart.rows.map((r) => line([r.label, ...r.values.map(String)])),
        "{% endchart %}",
    ].join("\n");
}
