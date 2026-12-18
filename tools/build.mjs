// Builds awards.json: the US restaurants with a Michelin star or Bib Gourmand in the newest guide,
// from Wikipedia's lists (sources.json), for the Foodie Notes app. See the README.
//
//   node tools/build.mjs              # build, check, write awards.json if anything changed
//   node tools/build.mjs --dry-run    # build and check only
//   node tools/build.mjs --cache .cache/http   # keep downloads (for trying changes without asking Wikipedia again)
//
// Node 24 (node:sqlite for the OpenStreetMap files), no packages.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readPage } from './parse.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = path.join(ROOT, 'awards.json');
const USER_AGENT = 'FoodieNotesAwards/1.0 (https://github.com/blightfang52/foodie-notes-awards)';
const OSM_MANIFEST = 'https://raw.githubusercontent.com/blightfang52/foodie-notes-osm/main/manifest.json';
const FORMAT = 1;
const CREDIT = "Michelin stars and Bib Gourmands from Wikipedia's lists of Michelin restaurants (CC BY-SA 4.0); positions from OpenStreetMap (ODbL) and Wikipedia";

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const cacheAt = args.indexOf('--cache');
const cacheDir = cacheAt >= 0 ? path.resolve(args[cacheAt + 1]) : null;
const osmDir = path.join(ROOT, '.cache', 'osm');

const warnings = [];
const warn = (text) => { warnings.push(text); console.log(`::warning::${text}`); };
const fail = (text) => { console.log(`::error::${text}`); process.exit(1); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- Fetching, one request at a time and politely (Wikipedia rate-limits bursts).

let last = 0;
async function get(url, { binary = false } = {}) {
  const key = cacheDir ? path.join(cacheDir, crypto.createHash('sha1').update(url).digest('hex')) : null;
  if (key && fs.existsSync(key)) return binary ? fs.readFileSync(key) : fs.readFileSync(key, 'utf8');
  for (let attempt = 1; ; attempt++) {
    const wait = last + 1000 - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    let res;
    try {
      res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, 'Accept-Encoding': 'gzip' } });
    } catch (e) {
      if (attempt >= 5) throw e;
      await sleep(5000 * attempt);
      continue;
    }
    const body = binary ? Buffer.from(await res.arrayBuffer()) : await res.text();
    const busy = res.status === 429 || res.status >= 500 || (!binary && /maxlag|too many requests/i.test(body.slice(0, 400)));
    if (busy && attempt < 6) {
      const after = parseInt(res.headers.get('retry-after') ?? '', 10);
      await sleep((Number.isFinite(after) ? after : 10 * attempt) * 1000);
      continue;
    }
    if (!res.ok) throw new Error(`${res.status} for ${url}`);
    // The API says it's busy with an ordinary 200: never kept, never used.
    if (busy) throw new Error(`still busy after ${attempt} tries: ${url}`);
    if (key) { fs.mkdirSync(cacheDir, { recursive: true }); fs.writeFileSync(key, body); }
    return body;
  }
}

// maxlag only for Wikipedia: Wikidata's counts its query service's lag, often minutes, which doesn't matter for reading.
const api = (host, params) => `https://${host}/w/api.php?` + new URLSearchParams({ format: 'json', formatversion: '2', ...(host.startsWith('www.wikidata') ? {} : { maxlag: '5' }), ...params });
async function getJson(url) {
  const j = JSON.parse(await get(url));
  if (j.error) throw new Error(`${j.error.code}: ${j.error.info}`);
  return j;
}

// ---- Names and distances.

/** A name to compare by: no accents, case, punctuation, leading "the" or trailing "restaurant". */
export function nameKey(name) {
  return nameWords(name).join('');
}

/** A name's words, compared the same way as [nameKey]. */
export function nameWords(name) {
  return name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim()
    .replace(/^the /, '').replace(/ (restaurant|restaurante|ristorante)$/, '')
    .split(' ').filter(Boolean);
}

/**
 * Whether one name is the other with words added at the end ("Langer's" and "Langer's Deli"). Near
 * only a city, the shorter must say enough on its own (two words, or eight letters): "Union" isn't
 * "Union Dumpling House".
 */
export function startsAs(a, b, loose) {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length === long.length || !short.every((w, i) => long[i] === w)) return false;
  return loose || short.length >= 2 || short.join('').length >= 8;
}

function miles(aLat, aLng, bLat, bLng) {
  const r = Math.PI / 180;
  const h = Math.sin(((bLat - aLat) * r) / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(((bLng - aLng) * r) / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.sqrt(h));
}

// ---- Wikipedia and Wikidata.

async function readPages(sources) {
  const out = [];
  for (const page of sources.pages) {
    try {
      const j = await getJson(api('en.wikipedia.org', { action: 'parse', page: page.title, prop: 'wikitext|revid', redirects: '1' }));
      if (!j.parse) throw new Error(j.error?.info ?? 'no page');
      const read = readPage(j.parse.wikitext, { defaultState: page.state ?? null, headingStates: page.headingStates ?? {} });
      console.log(`${page.id}: ${read.rows.length} (${read.year} guide; revision ${j.parse.revid})${read.skipped ? `, ${read.skipped} rows not read` : ''}`);
      out.push({ page, rows: read.rows, skipped: read.skipped, year: read.year });
    } catch (e) {
      warn(`${page.id}: couldn't read "${page.title}": ${e.message}`);
      out.push({ page, rows: null });
    }
  }
  return out;
}

/** Coordinates and Wikidata items of articles, by title as written in the lists (redirects followed). */
async function articles(titles) {
  const found = new Map();
  const list = [...new Set(titles.filter(Boolean))];
  for (let i = 0; i < list.length; i += 50) {
    const batch = list.slice(i, i + 50);
    const j = await getJson(api('en.wikipedia.org', {
      action: 'query', prop: 'coordinates|pageprops', ppprop: 'wikibase_item', redirects: '1', colimit: 'max', titles: batch.join('|'),
    }));
    const q = j.query ?? {};
    const to = new Map();
    for (const n of q.normalized ?? []) to.set(n.from, n.to);
    for (const r of q.redirects ?? []) to.set(r.from, r.to);
    const byTitle = new Map((q.pages ?? []).map((p) => [p.title, p]));
    for (const t of batch) {
      let title = t;
      for (let k = 0; k < 3 && to.has(title); k++) title = to.get(title);
      const p = byTitle.get(title);
      if (!p || p.missing) continue;
      const c = p.coordinates?.[0];
      found.set(t, { lat: c?.lat ?? null, lng: c?.lon ?? null, item: p.pageprops?.wikibase_item ?? null });
    }
  }
  return found;
}

/** Each Wikidata item's Michelin Guide path (P4160) and position (P625). */
async function wikidata(items) {
  const found = new Map();
  const list = [...new Set(items.filter(Boolean))];
  for (let i = 0; i < list.length; i += 50) {
    let j;
    try {
      j = await getJson(api('www.wikidata.org', { action: 'wbgetentities', props: 'claims', ids: list.slice(i, i + 50).join('|') }));
    } catch (e) {
      warn(`Wikidata: ${e.message} (Guide links left out for ${Math.min(50, list.length - i)} restaurants)`);
      continue;
    }
    for (const [id, e] of Object.entries(j.entities ?? {})) {
      const value = (p) => e.claims?.[p]?.find((c) => c.rank !== 'deprecated')?.mainsnak?.datavalue?.value;
      const coord = value('P625');
      found.set(id, { guide: value('P4160') ?? null, lat: coord?.latitude ?? null, lng: coord?.longitude ?? null });
    }
  }
  return found;
}

// ---- OpenStreetMap: each state's file from foodie-notes-osm, for exact positions.

async function osmPlaces(states) {
  const { DatabaseSync } = await import('node:sqlite');
  const manifest = JSON.parse(await get(OSM_MANIFEST + '?t=' + Math.floor(Date.now() / 3600000)));
  const byState = new Map();
  fs.mkdirSync(osmDir, { recursive: true });
  for (const st of states) {
    const e = manifest.states.find((s) => s.state === st);
    if (!e) { warn(`${st}: no OpenStreetMap file`); continue; }
    const release = e.release ?? manifest.release;
    const file = path.join(osmDir, `${st}-${release}.sqlite`);
    if (!fs.existsSync(file)) {
      for (const old of fs.readdirSync(osmDir).filter((f) => f.startsWith(`${st}-`))) fs.rmSync(path.join(osmDir, old));
      const gz = await get((e.filesUrl ?? manifest.filesUrl) + e.file, { binary: true });
      if (crypto.createHash('sha256').update(gz).digest('hex') !== e.sha256) { warn(`${st}: OpenStreetMap file's checksum doesn't match`); continue; }
      fs.writeFileSync(file, zlib.gunzipSync(gz));
    }
    const db = new DatabaseSync(file, { readOnly: true });
    const places = db.prepare('SELECT id, name, lat, lng FROM places WHERE name IS NOT NULL').all().map((p) => ({ ...p, key: nameKey(p.name) }));
    db.close();
    const index = new Map();
    for (const p of places) {
      if (!p.key) continue;
      if (!index.has(p.key)) index.set(p.key, []);
      index.get(p.key).push(p);
    }
    byState.set(st, { places, index });
  }
  return byState;
}

/**
 * The OpenStreetMap place an award is: the same name (or one name holding the other, for longer
 * names) nearest its article's position (within a mile), else its neighbourhood's or city's (10
 * miles); with neither, only a name no other place in the state has.
 */
export function matchOsm(award, osm, anchor) {
  if (!osm) return null;
  const key = nameKey(award.name);
  if (key.length < 2) return null;
  const exact = osm.index.get(key) ?? [];
  if (!anchor) {
    return exact.length === 1 && key.length >= 6 ? exact[0] : null;
  }
  const radius = anchor.exact ? 1 : 10;
  const near = (p) => miles(anchor.lat, anchor.lng, p.lat, p.lng) <= radius;
  let pool = exact.filter(near);
  if (!pool.length && key.length >= 5) {
    const words = nameWords(award.name);
    pool = osm.places.filter((p) => p.key.length >= 5 && near(p) && startsAs(words, nameWords(p.name), anchor.exact));
  }
  if (!pool.length) return null;
  pool.sort((a, b) => miles(anchor.lat, anchor.lng, a.lat, a.lng) - miles(anchor.lat, anchor.lng, b.lat, b.lng));
  return pool[0];
}

// ---- Putting it together.

function previous() {
  try {
    return JSON.parse(fs.readFileSync(OUT, 'utf8'));
  } catch {
    return null;
  }
}

async function main() {
  const sources = JSON.parse(fs.readFileSync(path.join(ROOT, 'sources.json'), 'utf8'));
  const before = previous();
  const pages = await readPages(sources);

  // Checks, per page: one that can't be read, or lost more than a third of its rows, keeps last time's.
  const rows = [];
  for (const { page, rows: read } of pages) {
    const had = (before?.awards ?? []).filter((a) => a.src === page.id);
    if (read == null || (had.length >= 6 && read.length < had.length * 2 / 3)) {
      if (read != null) warn(`${page.id}: ${read.length} rows, was ${had.length}: keeping last time's`);
      if (!had.length) fail(`${page.id}: nothing read and nothing from before`);
      rows.push(...had.map((a) => ({ ...a, kept: true })));
      continue;
    }
    if (!read.length) fail(`${page.id}: no restaurants read`);
    for (const r of read) {
      if (r.stars != null && ![1, 2, 3].includes(r.stars)) fail(`${page.id}: ${r.name} has ${r.stars} stars`);
      if (!/^[A-Z]{2}$/.test(r.state ?? '')) fail(`${page.id}: ${r.name} has no state`);
      rows.push({ ...r, src: page.id });
    }
  }

  // One row per award: a restaurant listed twice (a page and the Bib Gourmand list) is one.
  const seen = new Map();
  for (const r of rows) {
    const k = `${nameKey(r.name)}|${r.state}|${r.stars ? 'star' : 'bib'}`;
    const old = seen.get(k);
    if (!old || (r.stars ?? 0) > (old.stars ?? 0)) seen.set(k, r);
  }
  const awards = [...seen.values()];

  // Positions: the restaurant's article, else Wikidata's; its location's article for matching only.
  const fresh = awards.filter((a) => !a.kept);
  const arts = await articles(fresh.flatMap((a) => [a.article, a.place]));
  const items = await wikidata(fresh.map((a) => arts.get(a.article)?.item));
  const osm = await osmPlaces([...new Set(fresh.map((a) => a.state))].sort());
  let matched = 0;
  let placed = 0;
  for (const a of fresh) {
    const art = arts.get(a.article);
    const wd = items.get(art?.item);
    const lat = art?.lat ?? wd?.lat ?? null;
    const lng = art?.lng ?? wd?.lng ?? null;
    const area = arts.get(a.place);
    const anchor = lat != null ? { lat, lng, exact: true } : area?.lat != null ? { lat: area.lat, lng: area.lon ?? area.lng, exact: false } : null;
    const hit = matchOsm(a, osm.get(a.state), anchor);
    if (hit) {
      // Matched by one name holding the other: listed, to look over.
      if (hit.key !== nameKey(a.name)) console.log(`  close name: ${a.name} (${a.city}, ${a.state}) = ${hit.name} [${hit.id}]`);
      a.osm = hit.id;
      a.lat = hit.lat;
      a.lng = hit.lng;
      matched++;
    } else if (lat != null) {
      a.lat = lat;
      a.lng = lng;
    }
    if (a.lat != null) placed++;
    if (wd?.guide) a.guide = `https://guide.michelin.com/us/en/${wd.guide.replace(/^\/+/, '')}`;
  }

  const total = awards.length;
  const had = before?.awards?.length ?? 0;
  if (had && total < had / 2) fail(`only ${total} awards, was ${had}`);
  console.log(`${total} awards (${awards.filter((a) => a.stars).length} starred, ${awards.filter((a) => a.bib).length} Bib Gourmand); ` +
    `${placed} with a position, ${matched} of ${fresh.length} matched to OpenStreetMap`);

  const clean = awards
    .map((a) => {
      const o = { name: a.name, city: a.city, state: a.state };
      if (a.stars) o.stars = a.stars; else o.bib = true;
      o.year = a.year;
      if (a.lat != null) { o.lat = Math.round(a.lat * 1e6) / 1e6; o.lng = Math.round(a.lng * 1e6) / 1e6; }
      if (a.osm) o.osm = a.osm;
      if (a.guide) o.guide = a.guide;
      if (a.article) o.wiki = a.article;
      o.src = a.src;
      return o;
    })
    .sort((x, y) => x.state.localeCompare(y.state) || x.name.localeCompare(y.name) || (x.stars ?? 0) - (y.stars ?? 0));

  const same = before && JSON.stringify(before.awards) === JSON.stringify(clean);
  const today = new Date().toISOString().slice(0, 10);
  const file = { format: FORMAT, updated: same ? before.updated : today, credit: CREDIT, licence: 'CC BY-SA 4.0', awards: clean };
  const summary = [`${total} awards: ${clean.filter((a) => a.stars).length} starred, ${clean.filter((a) => a.bib).length} Bib Gourmand.`,
    `${placed} with a position; ${matched} matched to OpenStreetMap.`, ...warnings.map((w) => `Warning: ${w}`)].join('\n');
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
  if (same) { console.log('No change.'); return; }
  if (dryRun) { console.log('Dry run: awards.json not written.'); return; }
  fs.writeFileSync(OUT, JSON.stringify(file, null, 1) + '\n');
  console.log(`awards.json written (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB).`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((e) => fail(e.stack ?? String(e)));
}
