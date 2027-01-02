// scripts/post_instagraph.mjs
import fs from "node:fs/promises";
import sharp from "sharp";
import { execFileSync } from "node:child_process";

const EVENT_FILE = "event.json";
const GRAPH_VERSION = "v25.0";

// We'll generate this file in the data branch
const OUTPUT_IMAGE_FILE = "ig_post.png";

// Base template image lives in main branch checkout
const BASE_IMAGE_PATH = "../main/CypressIGPost.png";

const RAW_REPO = "https://raw.githubusercontent.com/harrmony/cypress-status-map";
const TIME_ZONE = "America/Vancouver";
const STORY_WIDTH = 1080;
const STORY_HEIGHT = 1920;
const MAP_TILE_WIDTH = 1080;

const FILES = {
  change: "ig_post.jpg",
  changeStory: "ig_story.jpg",
  left: "ig_map_left.jpg",
  right: "ig_map_right.jpg",
  storyLeft: "ig_map_story_left.jpg",
  storyRight: "ig_map_story_right.jpg"
};

const IG_USER_ID = process.env.IG_USER_ID;
const ACCESS_TOKEN = process.env.IG_ACCESS_TOKEN;

function requiredEnv() {
  const missing = [];
  if (!IG_USER_ID) missing.push("IG_USER_ID");
  if (!ACCESS_TOKEN) missing.push("IG_ACCESS_TOKEN");
  if (missing.length) throw new Error(`Missing env: ${missing.join(", ")}`);
}

async function readJson(p) {
  return JSON.parse(await fs.readFile(p, "utf8"));
}

async function writeJson(p, obj) {
  await fs.writeFile(p, JSON.stringify(obj, null, 2));
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function escapeXml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

// Basic line wrapping by character count (good enough for captions like yours).
// If you want “true” width-based wrapping later, we can upgrade.
function wrapLines(text, maxChars = 34, maxLines = 10) {
  const words = String(text).replace(/\r/g, "").split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";

  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (next.length <= maxChars) {
      line = next;
    } else {
      if (line) lines.push(line);
      line = w;
      if (lines.length >= maxLines) break;
    }
  }
  if (lines.length < maxLines && line) lines.push(line);

  // If truncated, add ellipsis
  if (words.length && lines.length === maxLines) {
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = last.length > 3 ? last.slice(0, Math.max(0, last.length - 3)) + "..." : "...";
  }

  return lines;
}

async function generateCaptionedImage({ caption }) {
  const base = sharp(BASE_IMAGE_PATH);
  const meta = await base.metadata();

  const width = meta.width ?? 1080;
  const height = meta.height ?? 1080;

  // Layout + typography
  const rawLines = String(caption || "").replace(/\r/g, "").split("\n");
  const bulletCount = rawLines.filter(line => line.trim().startsWith("•")).length;
  const compactMode = bulletCount > 11;

  const padding = Math.round(width * (compactMode ? 0.045 : 0.06));
  const x = padding;
  let y = padding;

  const headerSize = compactMode    ? Math.max(82, Math.round(width * 0.06))    : Math.max(110, Math.round(width * 0.08));
  const dateSize = compactMode    ? Math.max(46, Math.round(width * 0.036))    : Math.max(63, Math.round(width * 0.049));
  const mainSize = compactMode    ? Math.max(56, Math.round(width * 0.04))    : Math.max(85, Math.round(width * 0.056));
  const itemSize = compactMode    ? Math.max(46, Math.round(width * 0.034))    : Math.max(68, Math.round(width * 0.049));
  const headerLH = Math.round(headerSize * (compactMode ? 1.08 : 1.15));
  const dateLH   = Math.round(dateSize * (compactMode ? 1.08 : 1.15));
  const mainLH   = Math.round(mainSize * (compactMode ? 1.12 : 1.22));
  const itemLH   = Math.round(itemSize * (compactMode ? 1.1 : 1.22));

  const headerColor = "#0B2D5C"; // dark blue
  const black = "#000000";

  // Simple wrapping for super-long lines (keeps within image width)
  function wrapLine(line, maxChars) {
    const words = String(line).split(/\s+/).filter(Boolean);
    const out = [];
    let cur = "";
    for (const w of words) {
      const next = cur ? `${cur} ${w}` : w;
      if (next.length <= maxChars) {
        cur = next;
      } else {
        if (cur) out.push(cur);
        cur = w;
      }
    }
    if (cur) out.push(cur);
    return out;
  }

  // Build SVG text elements line-by-line
  const elements = [];
  let nonEmptyIndex = 0;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      y += Math.round(mainLH * 0.8);
      continue;
    }

    // 1) First non-empty line = main header
    if (nonEmptyIndex === 0) {
      elements.push(`
        <text x="${x}" y="${y + headerSize}"
              font-family="system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif"
              font-size="${headerSize}"
              font-weight="800"
              fill="${headerColor}">
          ${escapeXml(trimmed)}
        </text>
      `);

      y += headerLH;
      nonEmptyIndex++;
      continue;
    }

    // 2) Second non-empty line = date, smaller
    if (nonEmptyIndex === 1) {
      elements.push(`
        <text x="${x}" y="${y + dateSize}"
              font-family="system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif"
              font-size="${dateSize}"
              font-weight="600"
              fill="${headerColor}">
          ${escapeXml(trimmed)}
        </text>
      `);

      y += dateLH;
      nonEmptyIndex++;
      continue;
    }

    // 3) Bracket lines
    const isBracket = trimmed.startsWith("•");

    if (isBracket) {
      const wrapped = wrapLine(trimmed, compactMode ? 38 : 28);

      for (const w of wrapped) {
        elements.push(`
          <text x="${x}" y="${y + itemSize}"
                font-family="system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif"
                font-size="${itemSize}"
                font-weight="800"
                fill="${black}">
            ${escapeXml(w)}
          </text>
        `);
        y += itemLH;
      }

      nonEmptyIndex++;
      continue;
    }

    // 4) Main lines
    const wrapped = wrapLine(trimmed, compactMode ? 40 : 30);

    for (const w of wrapped) {
      elements.push(`
        <text x="${x}" y="${y + mainSize}"
              font-family="system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif"
              font-size="${mainSize}"
              font-weight="700"
              fill="${black}">
            ${escapeXml(w)}
          </text>
        `);
        y += mainLH;
      }

    nonEmptyIndex++;
  }

  const svg = `
    <svg width="${width}" height="${height}">
            ${elements.join("\n")}
    </svg>
  `;

  await base
    .composite([{ input: Buffer.from(svg), top: 0, left: 0 }])
    .png()
    .toFile(OUTPUT_IMAGE_FILE);

  console.log(`[image] Wrote ${OUTPUT_IMAGE_FILE}`);
}

// A native 9:16 canvas prevents Instagram from zooming/cropping the original.
async function generateStory(input, output, widthFraction = 0.80) {
  const image = await sharp(input)
    .resize({
      width: Math.round(STORY_WIDTH * widthFraction),
      height: 1400,
      fit: "inside"
    })
    .toBuffer();

  await sharp({
    create: {
      width: STORY_WIDTH, height: STORY_HEIGHT, channels: 3,
      background: "#EAF0F5"
    }
  })
    .composite([{ input: image, gravity: "centre" }])
    .jpeg({ quality: 94, chromaSubsampling: "4:4:4" })
    .toFile(output);
  console.log(`[image] Wrote ${output}`);
}

function localDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(date);
  const get = type => parts.find(p => p.type === type).value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function reportTime(snapshot) {
  const date = new Date(snapshot.source_updated || snapshot.fetched_at);
  if (!Number.isFinite(date.getTime())) return "Report time unknown";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE, weekday: "short", month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit", hour12: true
  }).format(date) + " PT";
}

// Match the status colours, opacity, weight and dashes on the Leaflet map.
function statusStyle(status, kind) {
  const weight = kind === "lift" ? 7 : 4;
  const styles = {
    open: { color: "#2ecc71", opacity: 0.45 },
    "on-hold": { color: "#f1c40f", opacity: 0.35, dash: "8 10" },
    closed: { color: "#ff6447", opacity: 0.70 },
    unknown: { color: "#9b59b6", opacity: 0.50, dash: "2 8" }
  };
  return { weight, ...(styles[status] || styles.unknown) };
}

function pathElement(d, kind, name, snapshot) {
  const status = kind === "lift" ? snapshot.lifts?.[name] : snapshot.trails?.[name];
  const { color, opacity, weight, dash } = statusStyle(status, kind);
  return `<path d="${d}" fill="none" stroke="${color}" stroke-opacity="${opacity}"
    stroke-width="${weight}" stroke-linecap="round" stroke-linejoin="round"
    ${dash ? `stroke-dasharray="${dash}"` : ""}/>`;
}

function straightPath(points) {
  if (!Array.isArray(points) || points.length < 2) return "";
  return points.map(([x, y], i) => `${i ? "L" : "M"} ${x} ${y}`).join(" ");
}

function curvedPath(points, tension = 0.8) {
  if (!Array.isArray(points) || points.length < 2) return "";
  // Identical Catmull-Rom to Bezier conversion to the website.
  const p = [points[0], ...points, points.at(-1)];
  const k = tension / 6;
  let path = `M ${p[1][0]} ${p[1][1]}`;
  for (let i = 1; i < p.length - 2; i++) {
    const [a, b, c, d] = p.slice(i - 1, i + 3);
    const cp1 = [b[0] + (c[0] - a[0]) * k, b[1] + (c[1] - a[1]) * k];
    const cp2 = [c[0] - (d[0] - b[0]) * k, c[1] - (d[1] - b[1]) * k];
    path += ` C ${cp1.join(" ")} ${cp2.join(" ")} ${c.join(" ")}`;
  }
  return path;
}

async function generateMapImages(snapshot) {
  if (!snapshot?.lifts || !snapshot?.trails) throw new Error("Missing frozen map snapshot");
  const [curves, overlays] = await Promise.all([
    readJson("../main/curves.json"), readJson("../main/overlays.geojson")
  ]);
  const source = sharp("../main/map.jpg");
  const { width, height } = await source.metadata();
  if (width !== 2000 || height !== 857) {
    throw new Error(`Map dimension changed: ${width}x${height}; expected 2000x857. Check geometry alignment.`);
  }

  const paths = [];
  for (const f of overlays.features || []) {
    if (f.geometry?.type !== "LineString") continue;
    paths.push(pathElement(straightPath(f.geometry.coordinates), f.properties.kind, f.properties.name, snapshot));
  }
  for (const f of curves.curves || []) {
    paths.push(pathElement(curvedPath(f.points, f.tension ?? 0.8), f.kind, f.name, snapshot));
  }

  // Leaflet CRS.Simple uses y measured from bottom; SVG y goes down.
  const overlay = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <g transform="translate(0 ${height}) scale(1 -1)">${paths.join("")}</g></svg>`);
  const rendered = await source.composite([{ input: overlay }]).png().toBuffer();

  // Render and resize ONCE, before cutting the two slides. No overlap or gap.
  const masterWidth = MAP_TILE_WIDTH * 2;
  const map = await sharp(rendered).resize({ width: masterWidth }).png().toBuffer();
  const { height: mapHeight } = await sharp(map).metadata();
  const top = 96;
  const masterHeight = 1080;
  const footerTop = top + mapHeight;
  if (footerTop >= masterHeight) throw new Error("Map is too tall for the current feed canvas");

  // Each tile gets its own timestamp and status key; map itself is continuous.
  const timestamp = escapeXml(reportTime(snapshot));
  const legend = [
    ["#2ecc71", "Open", 28], ["#f1c40f", "On hold", 245],
    ["#ff6447", "Closed", 505], ["#9b59b6", "Unknown", 755]
  ];
  const labels = ["Black Mountain", "Mount Strachan"].map((name, i) => {
    const x = i * MAP_TILE_WIDTH;
    return `<g transform="translate(${x} 0)" font-family="Arial, sans-serif" fill="#0B2D5C">
      <text x="28" y="39" font-weight="700" font-size="34">${name}</text>
      <text x="28" y="76" font-size="24">Report: ${timestamp}</text>
      <text x="1052" y="39" text-anchor="end" font-size="23" font-weight="700">Unofficial • ${i+1}/2</text>
      ${legend.map(([color, label, lx]) => `<circle cx="${lx+10}" cy="${footerTop+29}" r="10" fill="${color}"/>
      <text x="${lx+28}" y="${footerTop+37}" font-size="24" font-weight="600">${label}</text>`).join("")}
    </g>`;
  }).join("");
  const master = await sharp({
    create: { width: masterWidth, height: masterHeight, channels: 3, background: "#FFFFFF" }
  }).composite([
    { input: map, left: 0, top },
    { input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${masterWidth}" height="${masterHeight}">${labels}</svg>`), top: 0, left: 0 }
  ]).png().toBuffer();

  for (const [i, filename] of [FILES.left, FILES.right].entries()) {
    await sharp(master).extract({
      left: i * MAP_TILE_WIDTH, top: 0, width: MAP_TILE_WIDTH, height: masterHeight
    }).jpeg({ quality: 96, chromaSubsampling: "4:4:4" }).toFile(filename);
    console.log(`[image] Wrote ${filename}`);
  }
  await generateStory(FILES.left, FILES.storyLeft, 0.96);
  await generateStory(FILES.right, FILES.storyRight, 0.96);
}

async function graph(pathPart, { method = "GET", params = {} } = {}) {
  const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${pathPart}`);
  url.searchParams.set("access_token", ACCESS_TOKEN);

  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    url.searchParams.set(k, String(v));
  }

  const res = await fetch(url, { method });
  const text = await res.text();

  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}

  if (!res.ok) {
    const detail = json?.error ? JSON.stringify(json.error) : text;
    throw new Error(
      `Graph API ${method} ${pathPart} failed: HTTP ${res.status} ${detail}`
    );
  }

  return json ?? {};
}

async function createContainer(params) {
  const result = await graph(`${IG_USER_ID}/media`, { method: "POST", params });
  if (!result.id) throw new Error("Graph did not return a container ID");
  return result.id;
}

async function getContainerStatus(id) {
  const result = await graph(id, { params: { fields: "status_code" } });
  return result.status_code;
}

async function waitUntilFinished(id, maxWaitMs = 120000) {
  const start = Date.now();
  while (true) {
    const status = await getContainerStatus(id);
    console.log(`[post] Container ${id}: ${status}`);
    if (status === "FINISHED" || status === "PUBLISHED") return status;
    if (status === "ERROR" || status === "EXPIRED") {
      const err = new Error(`Container ${status}: ${id}`);
      err.containerStatus = status;
      throw err;
    }
    if (Date.now() - start > maxWaitMs) throw new Error(`Container timed out: ${id}`);
    await sleep(5000);
  }
}

async function waitForImageUrl(url) {
  const start = Date.now();
  while (true) {
    try {
      const res = await fetch(url);
      if (res.ok && (res.headers.get("content-type") || "").includes("image")) {
        await res.arrayBuffer();
        return;
      }
    } catch (err) {
      console.warn("[image-url]", err.message);
    }
    if (Date.now() - start > 90000) throw new Error(`Public image unavailable: ${url}`);
    await sleep(3000);
  }
}

function committedImageUrl(filename) {
  // Main workflow has already committed and pushed generated images.
  // Use immutable Git SHA paths, not a mutable CDN-cached branch URL.
  const commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  execFileSync("git", ["cat-file", "-e", `HEAD:${filename}`]);
  return `${RAW_REPO}/${commit}/${filename}`;
}

async function saveEvent(event) {
  await writeJson(EVENT_FILE, event);
}

// Store each individual container and result so failed stories/carousels can retry
// without repeating a successfully published feed post.
async function publishOnce(event, prefix, makeContainer) {
  const p = event.placeholders;
  const postedKey = prefix + "_posted";
  const idKey = ["instagram", "instagram_map"].includes(prefix) ? prefix + "_post_id" : prefix + "_id";
  const containerKey = prefix + "_container_id";
  if (p[postedKey]) return;

  if (!p[containerKey]) {
    p[containerKey] = await makeContainer();
    await saveEvent(event);
  }
  const creationId = p[containerKey];
  const markPublished = async id => {
    p[postedKey] = true;
    // If Meta published despite a lost response, its media ID may be unknown.
    p[idKey] = id || null;
    await saveEvent(event);
    console.log(`[done] ${prefix} published: ${id || "confirmed by container status"}`);
  };

  for (let attempt = 1; attempt <= 4; attempt++) {
    let status;
    try {
      status = await waitUntilFinished(creationId);
    } catch (err) {
      if (["ERROR", "EXPIRED"].includes(err.containerStatus)) {
        // A terminal failed/expired container can be replaced on the next run.
        p[containerKey] = null;
        await saveEvent(event);
      }
      throw err;
    }
    if (status === "PUBLISHED") {
      await markPublished(null);
      return;
    }
    try {
      const result = await graph(`${IG_USER_ID}/media_publish`, {
        method: "POST", params: { creation_id: creationId }
      });
      if (!result.id) throw new Error("Publish response missing media ID");
      await markPublished(result.id);
      return;
    } catch (err) {
      // Always check the existing container before a retry; never create a
      // replacement automatically after an ambiguous publication response.
      console.warn(`[post] Publish attempt ${attempt} for ${prefix} failed: ${err.message}`);
      if (await getContainerStatus(creationId) === "PUBLISHED") {
        await markPublished(null);
        return;
      }
      const transient = /"is_transient":true|HTTP 5\d\d|"code":2[,}]/.test(err.message);
      if (!transient || attempt === 4) throw err;
      await sleep(15000);
    }
  }
}

async function photoContainer(filename, params = {}) {
  const imageUrl = committedImageUrl(filename);
  await waitForImageUrl(imageUrl);
  return createContainer({ image_url: imageUrl, ...params });
}

function mapCaption(snapshot) {
  const countOpen = statuses => Object.values(statuses || {}).filter(s => s === "open").length;
  return [
    "Cypress Mountain • Daily status map",
    `Report: ${reportTime(snapshot)}`, "",
    `${countOpen(snapshot.lifts)}/${Object.keys(snapshot.lifts).length} mapped lifts open`,
    `${countOpen(snapshot.trails)}/${Object.keys(snapshot.trails).length} mapped runs open`, "",
    "Swipe for both mountains. Green = open • Yellow = on hold • Red = closed • Purple = unknown.",
    "Unofficial snapshot; conditions can change. Check the live map via the link in bio and Cypress Mountain's official report."
  ].join("\n");
}

async function renderChanges(caption) {
  await generateCaptionedImage({ caption });
  // Square cover matches the two map panels; contain, never crop the artwork.
  await sharp(OUTPUT_IMAGE_FILE)
    .resize({ width: 1080, height: 1080, fit: "contain", background: "#EAF0F5" })
    .jpeg({ quality: 94, chromaSubsampling: "4:4:4" }).toFile(FILES.change);
  await generateStory(OUTPUT_IMAGE_FILE, FILES.changeStory);
}

async function main() {
  const preview = process.argv.includes("--preview");
  const generateOnly = preview || process.argv.includes("--generate-only");

  // Preview is local only: uses the supplied status.json and existing caption,
  // ignores posting flags and NEVER calls Meta or changes event.json.
  if (preview) {
    const snapshot = await readJson("status.json");
    const event = await readJson(EVENT_FILE).catch(() => null);
    const caption = event?.placeholders?.caption_image ?? event?.placeholders?.caption;
    if (caption) await renderChanges(caption);
    await generateMapImages(snapshot);
    console.log("[preview] Images generated; nothing published or marked posted.");
    return;
  }

  let event;
  try {
    event = await readJson(EVENT_FILE);
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
    console.log("[skip] No event.json");
    return;
  }

  if (!event?.map_snapshot || !event?.placeholders || event.date !== localDate()) {
    console.log("[skip] No new daily map event for today in Vancouver");
    return;
  }
  const p = event.placeholders;
  const changeRequired = p.change_post_required === true;
  const snapshot = event.map_snapshot;
  if (!generateOnly && p.instagram_map_posted && p.instagram_map_includes_change === true && !p.instagram_posted) {
    p.instagram_posted = true;
    p.instagram_post_id = p.instagram_map_post_id ?? null;
    await saveEvent(event);
  }
  const changePending = changeRequired && (
    (!p.instagram_map_posted && !p.instagram_posted) || !p.instagram_story_posted
  );
  const mapPending = !p.instagram_map_posted || !p.instagram_map_story_left_posted || !p.instagram_map_story_right_posted;

  if (!changePending && !mapPending) {
    console.log("[skip] All required media already published today.");
    return;
  }
  if (generateOnly) {
    if (changePending) await renderChanges(p.caption_image);
    if (mapPending) await generateMapImages(snapshot);
    console.log("[image] Generate-only mode; no Meta calls.");
    return;
  }

  requiredEnv();
  // Each logical operation has independent fields in event.json.
  // Continue other posts if one fails; workflow still saves results.
  const failures = [];
  async function attempt(label, action) {
    try { await action(); }
    catch (err) {
      failures.push(label);
      console.error(`[${label}] ${err.message}`);
    }
  }

  // One parent carousel: the update cover (if there are significant changes),
  // followed by the continuous left and right map tiles. No separate feed post.
  await attempt("daily carousel", () => publishOnce(event, "instagram_map", async () => {
    // Do not repeat the update cover if an old version already posted it today.
    const includeChange = changeRequired && !p.instagram_posted;
    const children = [];
    if (includeChange) {
      children.push(await photoContainer(FILES.change, { is_carousel_item: true }));
    }
    children.push(await photoContainer(FILES.left, { is_carousel_item: true }));
    children.push(await photoContainer(FILES.right, { is_carousel_item: true }));
    for (const id of children) await waitUntilFinished(id);

    const caption = includeChange
      ? p.caption_image + "\n\n" + mapCaption(snapshot)
      : mapCaption(snapshot);

    const containerId = await createContainer({
      media_type: "CAROUSEL",
      children: children.join(","),
      caption: caption.slice(0, 2200)
    });
    // Stored alongside the parent container ID by publishOnce. This allows
    // retries to reconcile the legacy change-post flags without reposting.
    p.instagram_map_includes_change = includeChange;
    return containerId;
  }));

  if (p.instagram_map_posted) {
    // Preserve the old event.json fields for consumers of the update status.
    // Both feed flags point at the single combined carousel if it has a cover.
    if (p.instagram_map_includes_change === true && !p.instagram_posted) {
      p.instagram_posted = true;
      p.instagram_post_id = p.instagram_map_post_id ?? null;
      await saveEvent(event);
    }

    if (changeRequired) {
      await attempt("change story", () => publishOnce(event, "instagram_story", () =>
        photoContainer(FILES.changeStory, { media_type: "STORIES" })
      ));
    }
  }

  // Only publish the pair of map stories after the carousel has published.
  if (p.instagram_map_posted) {
    await attempt("map story left", () => publishOnce(event, "instagram_map_story_left", () =>
      photoContainer(FILES.storyLeft, { media_type: "STORIES" })
    ));
    if (p.instagram_map_story_left_posted) {
      await attempt("map story right", () => publishOnce(event, "instagram_map_story_right", () =>
        photoContainer(FILES.storyRight, { media_type: "STORIES" })
      ));
    }
  }
  if (failures.length) throw new Error("Pending Instagram items: " + failures.join(", "));
}

main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
