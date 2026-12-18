// Reads Wikipedia's "List of Michelin-starred restaurants in …" and "List of Michelin Bib Gourmand
// restaurants in …" pages (their wikitext) into rows. Tables are read by their header names (Name,
// Location, and a column per guide year), not by position, so a column added or moved doesn't break
// it; anything it can't read is left out and counted, for build.mjs's checks.

export const STATES = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO',
  connecticut: 'CT', delaware: 'DE', 'district of columbia': 'DC', 'washington, d.c.': 'DC', 'washington dc': 'DC',
  'washington, dc': 'DC', florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN',
  iowa: 'IA', kansas: 'KS', kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA',
  michigan: 'MI', minnesota: 'MN', mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV',
  'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC',
  'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA', 'rhode island': 'RI',
  'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT',
  virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY',
};

/** A state's code from its name ("California", "Washington, D.C."); null if it isn't one. */
export function stateCode(name) {
  if (!name) return null;
  const key = name.toLowerCase().replace(/\s+/g, ' ').trim();
  return STATES[key] ?? null;
}

/** Wikitext without references and comments, which can hold anything (even table markup). */
export function stripNoise(text) {
  return text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<ref\b[^>]*\/>/gi, '')
    .replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, '');
}

/** Splits [text] at [sep] where it isn't inside [[links]] or {{templates}}. */
function splitTop(text, sep) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const two = text.substr(i, 2);
    if (two === '[[' || two === '{{') { depth++; i++; continue; }
    if ((two === ']]' || two === '}}') && depth > 0) { depth--; i++; continue; }
    if (depth === 0 && text.startsWith(sep, i)) {
      parts.push(text.slice(start, i));
      start = i + sep.length;
      i += sep.length - 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

// Cell attributes before its content: `colspan="5" style="…" |content`, or with no bar before a template.
const ATTRS = /^\s*!?\s*((?:[a-z-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s|{\[]+)\s*)+)(?:\|(?!\|))?/i;

/** One cell's attributes (colspan, rowspan) and content. */
function cell(raw) {
  let text = raw.replace(/^\s*!\s*/, '');
  let colspan = 1;
  let rowspan = 1;
  const m = text.match(ATTRS);
  if (m) {
    const attrs = m[1];
    const c = attrs.match(/colspan\s*=\s*["']?(\d+)/i);
    const r = attrs.match(/rowspan\s*=\s*["']?(\d+)/i);
    if (c) colspan = Math.max(1, parseInt(c[1], 10));
    if (r) rowspan = Math.max(1, parseInt(r[1], 10));
    text = text.slice(m[0].length);
  }
  // A stray third bar ("|||[[West Loop…") leaves one at the start.
  return { text: text.trim().replace(/^\|(?!\|)\s*/, ''), colspan, rowspan };
}

/** The tables in [wikitext], each with the section headings it's under (outermost first): rows of raw cells. */
export function tables(wikitext) {
  const out = [];
  const lines = stripNoise(wikitext).split('\n');
  let headings = []; // [level, text], outermost first
  let table = null;
  let row = null;
  const endRow = () => { if (table && row && row.length) table.rows.push(row); row = null; };
  for (const line of lines) {
    const h = line.match(/^(={2,})\s*(.*?)\s*\1\s*$/);
    if (!table && h) {
      const level = h[1].length;
      headings = headings.filter(([l]) => l < level).concat([[level, h[2].replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').trim()]]);
      continue;
    }
    if (!table) {
      if (/^\s*\{\|/.test(line)) { table = { headings: headings.map(([, t]) => t), rows: [] }; row = []; }
      continue;
    }
    if (/^\s*\|\}/.test(line)) { endRow(); out.push(table); table = null; continue; }
    if (/^\s*\|-/.test(line)) { endRow(); row = []; continue; }
    if (/^\s*\|\+/.test(line)) continue;
    const t = line.replace(/^\s+/, '');
    if (t.startsWith('!') || t.startsWith('|')) {
      row ??= [];
      const body = t.slice(1);
      const parts = t.startsWith('!') ? splitTop(body, '||').flatMap((p) => splitTop(p, '!!')) : splitTop(body, '||');
      for (const p of parts) row.push({ ...cell(p), header: t.startsWith('!') });
    } else if (row && row.length) {
      row[row.length - 1].text += '\n' + line; // a cell's text going on to the next line
    }
  }
  return out;
}

/** The plain text of a cell: links' shown text, templates' last plain argument, no markup. */
export function plain(text) {
  let t = text;
  t = t.replace(/\{\{\s*(?:sort|sortname|nowrap|center|small)\s*\|([^{}]*)\}\}/gi, (_, args) => args.split('|').pop());
  t = t.replace(/\{\{[^{}]*\}\}/g, '');
  t = t.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1');
  t = t.replace(/\[https?:\/\/[^\s\]]+\s*([^\]]*)\]/g, '$1');
  t = t.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '');
  t = t.replace(/'{2,}/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
  return t.replace(/\s+/g, ' ').trim();
}

/** The article a cell links first ("Benu (restaurant)"), or null. */
export function firstLink(text) {
  const m = text.match(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/);
  return m ? m[1].trim().replace(/_/g, ' ') : null;
}

/** A guide-year cell's value: 1–3 stars, 'bib', or null (none, closed, no guide, blank). */
export function award(text) {
  const t = text.trim();
  const tpl = t.match(/\{\{\s*Michelin stars? table cell\s*\|([^{}]*)\}\}/i);
  if (tpl) {
    const m = tpl[1].match(/stars\s*=\s*([^|}]*)/i);
    const v = (m ? m[1] : '').trim().toLowerCase();
    if (/^[123]$/.test(v)) return parseInt(v, 10);
    if (v === 'bib' || v === 'bib gourmand') return 'bib';
    return null;
  }
  if (/✅|✓|✔|\{\{\s*(?:yes|tick|check)\s*[|}]/i.test(t)) return 'bib';
  const p = plain(t);
  if (/^★{1,3}$/.test(p)) return p.length;
  if (/^[123]\s*(?:stars?|★)?$/i.test(p)) return parseInt(p, 10);
  return null;
}

/** A header cell's guide year (2026), or null for other columns and "no guide" ones. */
export function yearOf(text) {
  const p = plain(text);
  if (/no guide/i.test(p)) return null;
  const m = p.match(/^(\d{4})(?:\s*[–-]\s*(\d{4}))?$/);
  if (!m) return null;
  return m[2] ? null : parseInt(m[1], 10); // a span of years ("2010–2018") is a gap, never the current guide
}

/**
 * Where a row's Location cell says it is. Shown as "San Francisco – Japantown", "Georgia – Atlanta"
 * or "DC – Navy Yard" (a state first, then the city), linking "Japantown, San Francisco" or
 * "Atlanta, Georgia" (a link ending in a state names the city before it).
 */
export function location(shown, link) {
  let city = null;
  let state = null;
  const tail = link && link.includes(',') ? link.slice(link.lastIndexOf(',') + 1) : null;
  const linkState = stateCode(tail);
  if (linkState) {
    state = linkState;
    // "Brentwood, Austin, Texas": the city is the part before the state; "Elk, Mendocino County": the town.
    const before = link.slice(0, link.lastIndexOf(',')).split(/,\s*/).map((p) => p.replace(/\s*\(.*\)$/, '').trim());
    city = before.length > 1 && !/county$/i.test(before[before.length - 1]) ? before[before.length - 1] : before[0];
  }
  const parts = shown.split(/\s+[–—-]\s+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length) {
    const first = parts[0].split(/,\s*/)[0];
    const firstState = first === 'DC' || first === 'D.C.' ? 'DC' : stateCode(first);
    if (firstState) {
      state ??= firstState;
      city ??= firstState === 'DC' ? 'Washington' : (parts[1]?.split(/,\s*/)[0] ?? null);
    } else {
      city ??= first;
    }
  }
  if (!state && link && /\(Washington, D\.C\.\)|, Washington, D\.C\.$/.test(link)) { state = 'DC'; city ??= 'Washington'; }
  return { city: city || null, state, link };
}

/**
 * A table's rows on a grid: each cell placed in its column, colspans and rowspans filled in.
 * Returns the header (column names) and the data rows, or null for a table with no "Name" column.
 */
export function grid(table) {
  const headerAt = table.rows.findIndex((r) => r.some((c) => /^(name|restaurant)$/i.test(plain(c.text))));
  if (headerAt < 0) return null;
  const header = [];
  for (const c of table.rows[headerAt]) for (let k = 0; k < c.colspan; k++) header.push(c.text);
  const rows = [];
  const carry = new Map(); // column -> { text, left }
  for (const r of table.rows.slice(headerAt + 1)) {
    const out = [];
    let col = 0;
    const take = () => {
      while (carry.has(col)) {
        const c = carry.get(col);
        out[col] = c.text;
        if (--c.left <= 0) carry.delete(col);
        col++;
      }
    };
    for (const c of r) {
      take();
      for (let k = 0; k < c.colspan; k++) {
        out[col] = c.text;
        if (c.rowspan > 1) carry.set(col, { text: c.text, left: c.rowspan - 1 });
        col++;
      }
    }
    take();
    rows.push(out);
  }
  return { header, rows };
}

/**
 * The restaurants with an award in each table's newest guide year. [defaultState] is the page's
 * state when a location doesn't say; a table under a state's heading (the Bib Gourmand page) takes
 * that state. Returns { rows, skipped, tables: [{ heading, year, rows }] }.
 */
export function readPage(wikitext, { defaultState = null, headingStates = {} } = {}) {
  const result = { rows: [], skipped: 0, tables: [], year: 0 };
  const read = [];
  for (const table of tables(wikitext)) {
    const g = grid(table);
    if (!g) continue;
    const years = g.header.map(yearOf);
    const year = Math.max(...years.filter((y) => y != null), 0);
    if (year) read.push({ table, g, years, year });
  }
  // Each section's newest table (older years are further tables of the same section): its newest guide.
  const newest = new Map();
  for (const t of read) {
    const key = t.table.headings.filter((h) => !/^\d{4}/.test(h)).join(' / ');
    newest.set(key, Math.max(newest.get(key) ?? 0, t.year));
  }
  result.year = Math.max(0, ...read.map((t) => t.year));
  for (const { table, g, years, year } of read) {
    const key = table.headings.filter((h) => !/^\d{4}/.test(h)).join(' / ');
    // An older guide's table ("Atlanta (2023–2024)" beside "American South (2025–2026)") is history.
    if (year < newest.get(key) || year < result.year - 1) continue;
    const heading = table.headings.filter((h) => !/^\d{4}/.test(h)).pop() ?? null;
    const cols = g.header.map((h) => plain(h).toLowerCase());
    const nameCol = cols.findIndex((c) => c === 'name' || c === 'restaurant');
    const placeCol = cols.findIndex((c) => /^(location|city|town|neighbou?rhood)/.test(c));
    const yearCol = years.lastIndexOf(year);
    const headingState = [...table.headings].reverse().map((h) => stateCode(h) ?? headingStates[h] ?? null).find((s) => s) ?? null;
    let kept = 0;
    for (const r of g.rows) {
      const nameText = r[nameCol];
      if (!nameText) continue;
      const name = plain(nameText);
      if (!name || /^references?(\(s\))?$/i.test(name)) continue;
      const value = award(r[yearCol] ?? '');
      if (value == null) continue;
      // Markup left in a name means a row it couldn't read: left out, and counted.
      if (/[[\]{}|=<>]/.test(name) || name.length > 80) { result.skipped++; continue; }
      const placeText = placeCol >= 0 ? (r[placeCol] ?? '') : '';
      const where = location(plain(placeText), firstLink(placeText));
      result.rows.push({
        name,
        article: firstLink(nameText),
        city: where.city,
        place: where.link,
        state: where.state ?? headingState ?? defaultState,
        stars: typeof value === 'number' ? value : undefined,
        bib: value === 'bib' ? true : undefined,
        year,
      });
      kept++;
    }
    result.tables.push({ heading, year, rows: kept });
  }
  return result;
}
