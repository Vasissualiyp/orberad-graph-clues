// Target rows of the list beside the map: order, row data, text rules and small geometry.
//
// Target: {id, kind: 'agent'|'project', ref, card, cards, name, colour, gid}
//   cards   an agent's own card, or a project's members
//   name    the project's name: the target itself, or the one the agent is in ('' for none)
//   colour  of the icon: the host's for an agent, the project's for a project

export const RING_N = 8;

export const sinceMs = (card) =>
  Date.parse(card?.state_since) || Date.parse(card?.last_event_at) || 0;

function newestCard(cards) {
  let newest = null;
  for (const card of cards) {
    if (!newest || sinceMs(card) > sinceMs(newest)) newest = card;
  }
  return newest;
}

const targetSince = (target) => sinceMs(newestCard(target.cards));

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Newest change first; a project counts as its newest member. */
export function orderTargets(targets) {
  return [...targets].sort((a, b) => targetSince(b) - targetSince(a) || compare(a.id, b.id));
}

export const BG_RE =
  /^\d+ (shell|monitor|background agent|bash)s?( · \d+ (shell|monitor|background agent|bash)s?)*$/;

/** Without markup tags, on one line. */
export const clean = (value) =>
  String(value ?? '')
    .replace(/<\/?[A-Za-z][^>]{0,200}>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const clip = (text, n) => (text.length > n ? `${text.slice(0, n - 1)}…` : text);

/** Loose equality: case and end punctuation aside; a prefix of 20 characters or more counts. */
export function same(a, b) {
  const norm = (value) =>
    String(value ?? '')
      .toLowerCase()
      .trim()
      .replace(/[\s.…,;:]+$/, '');
  const x = norm(a);
  const y = norm(b);
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length >= 20 && long.startsWith(short);
}

/** The first candidate that says something, preferring one of 12 characters or more. */
function pickText(candidates) {
  const values = candidates.map(clean).filter((v) => v && !BG_RE.test(v));
  return clip(values.find((v) => v.length >= 12) ?? values[0] ?? '', 240);
}

const agentCount = (n) => `${n} agent${n === 1 ? '' : 's'}`;

function memberWords(cards) {
  const counts = new Map();
  for (const card of cards) {
    const word = card.word || card.state || 'idle';
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  // the sort is stable, so ties stay in the order first seen
  return [...counts].map(([word, n]) => ({ word, n })).sort((a, b) => b.n - a.n);
}

function rowData(target) {
  const project = target.kind === 'project';
  const card = (project ? newestCard(target.cards) : target.card) ?? {};
  const state = card.state || 'idle';
  return {
    id: target.id,
    kind: target.kind,
    ref: target.ref,
    sid: (project ? target.name : card.sid) || '',
    word: card.word || state,
    state,
    since: sinceMs(card),
    title: project ? pickText([card.title, card.attention]) : clean(card.title),
    attention: project ? '' : clean(card.attention),
    place: card.place || '',
    host: project ? '' : card.host || '',
    hostColour: target.colour,
    kindName: project ? '' : card.kind || '',
    model: project ? '' : card.model || '',
    name: target.name || '',
    members: project ? memberWords(target.cards) : null,
    count: project ? target.cards.length : 1,
  };
}

/** Rows in the order of the labels; `ci` is the ring colour's index. */
export function buildRows(targets, labels) {
  const byId = new Map(targets.map((target) => [target.id, target]));
  const rows = [];
  for (const [id, label] of labels) {
    const target = byId.get(id);
    if (target) rows.push({ ...rowData(target), label, ci: rows.length % RING_N });
  }
  return rows;
}

/** New data in the same order, labels and colours; ids without a target are listed in `gone`. */
export function refreshRows(rows, targets) {
  const kept = [];
  const gone = [];
  for (const row of rows) {
    const target = targets.get(row.id);
    if (target) kept.push({ ...rowData(target), label: row.label, ci: row.ci });
    else gone.push(row.id);
  }
  return { rows: kept, gone };
}

export function headline(row, brief) {
  if (row.kind === 'project') {
    return clip([agentCount(row.count), row.title].filter(Boolean).join(' · '), 240);
  }
  return pickText([row.title, brief?.task, brief?.last_prompt, brief?.now, row.attention]);
}

/** The attention chip: '' when the headline already says it. */
export function attnText(row, head) {
  const text = clip(clean(row.attention), 60);
  return text && !same(text, head) ? text : '';
}

const BLOCKED_KEYS = {
  permission: 'ALLOW?',
  question: 'ASKS',
  limit: 'LIMIT',
  error: 'ERROR',
  background: 'BG',
};

function toolLine(tools) {
  const recent = (tools ?? []).slice(-2).reverse();
  return {
    k: 'LAST',
    text: recent
      .map((tool) => clean(tool?.summary))
      .filter(Boolean)
      .join(' · '),
    cls: recent[0]?.is_error ? 'bad' : '',
  };
}

function filesLine(files) {
  const edits = (files ?? []).filter((file) => file && file.op !== 'read');
  const shown = edits.slice(0, 3).map((file) =>
    String(file.path || '')
      .split('/')
      .slice(-2)
      .join('/'),
  );
  const more = edits.length > 3 ? ` +${edits.length - 3}` : '';
  return { k: 'FILES', text: shown.join(', ') + more, cls: '' };
}

/** Up to four labelled lines under the headline, none repeating it or each other. */
export function detailLines(_row, brief, head) {
  if (!brief) return [];
  const blocked = brief.blocked_on ?? {};
  const out = [];
  const take = ({ k, text: raw, cls = '' }) => {
    const text = clip(clean(raw), 240);
    if (!text || same(text, head) || out.some((line) => same(line.text, text))) return false;
    out.push({ k, text, cls });
    return true;
  };
  const key = BLOCKED_KEYS[blocked.type];
  const asked = key && take({ k: key, text: blocked.text, cls: key === 'BG' ? '' : 'blk' });
  const waiting = /^waiting for (permission|your answer):/.test(clean(brief.now));
  // "waiting for ..." only repeats the line that says what is being asked
  if (!(asked && key !== 'BG' && waiting)) take({ k: 'NOW', text: brief.now });
  take({ k: 'TASK', text: brief.task });
  take({ k: 'YOU', text: brief.last_prompt });
  take(toolLine(brief.last_tools));
  take(filesLine(brief.files_touched));
  return out.slice(0, 4);
}

/** 'vendor/claude-name-1' -> 'name-1'. */
export function modelShort(model) {
  if (!model) return '';
  const last = String(model).split('/').pop();
  return last.startsWith('claude-') ? last.slice(7) : last;
}

export const metaLine = (row) =>
  [row.place, modelShort(row.model), row.host].filter(Boolean).join(' · ');

const DARK_INK = '#0a0c11';

/** Text colour for a disc of this colour, by its relative luminance. */
export function inkOn(hex) {
  const found = /^#([0-9a-f]{6})$/i.exec(String(hex ?? ''));
  if (!found) return DARK_INK;
  const value = parseInt(found[1], 16);
  const [r, g, b] = [16, 8, 0].map((shift) => {
    const c = ((value >> shift) & 255) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.36 ? DARK_INK : '#ffffff';
}

const SYSTEM_COLOURS = (
  '000000 800000 008000 808000 000080 800080 008080 c0c0c0 ' +
  '808080 ff0000 00ff00 ffff00 0000ff ff00ff 00ffff ffffff'
).split(' ');
const CUBE = [0, 95, 135, 175, 215, 255];
const hexPair = (value) => value.toString(16).padStart(2, '0');

export function xterm(index) {
  if (!Number.isInteger(index) || index < 0 || index > 255) return '#8b93a3';
  if (index < 16) return `#${SYSTEM_COLOURS[index]}`;
  if (index >= 232) return `#${hexPair(8 + 10 * (index - 232)).repeat(3)}`;
  const cube = index - 16;
  return `#${[36, 6, 1].map((step) => hexPair(CUBE[Math.floor(cube / step) % 6])).join('')}`;
}

/** A brief is fetched again when this changes. */
export const briefKey = (row) => `${row.state}|${row.since}`;
export const BRIEF = { CONC: 3, CAP: 24, FRESH_MS: 60000, TTL_MS: 600000 };

/** The id of the nearest ring under the point (screen coordinates), else null. */
export function hitRing(rings, x, y, slop = 4) {
  let best = null;
  let bestDistance = Infinity;
  for (const ring of rings) {
    const distance = Math.hypot(x - ring.x, y - ring.y);
    if (distance <= ring.r + slop && distance < bestDistance) {
      best = ring.id;
      bestDistance = distance;
    }
  }
  return best;
}

export const dimmed = (label, typed) => !!typed && !label.startsWith(typed);

/** Screen size of a group's letters: as large as the circle holds, within 18 to 320 px. */
export function letterSize(box, k, len) {
  const fit = Math.min((box.w * k) / (0.62 * len * 1.05), (box.h * k) / 0.9);
  return Math.max(18, Math.min(fit, 320));
}
