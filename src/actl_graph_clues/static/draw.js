// The letters, rings and tags on the map: where each goes (pure), and the SVG elements for them.

import { dimmed, letterSize } from './rows.js';
import { thingOf } from './targets.js';

const SVG = 'http://www.w3.org/2000/svg';
const TAG_HEIGHT = 18;
const TAG_LETTER = 8;

/** One big letter on each group circle that is still reachable with what has been typed. */
export function letterItems(labels, model, groupBox, k) {
  const items = [];
  for (const { id, label, typed } of labels) {
    const circle = model.circles.get(id);
    const box = circle && groupBox(id);
    if (!box) continue;
    items.push({
      key: `letter ${id}`,
      kind: 'letter',
      x: box.x,
      y: box.y,
      size: letterSize(box, k, label.length) / k,
      colour: circle.colour ?? 'var(--muted)',
      label,
      typed,
    });
  }
  return items;
}

function tagItem(row, thing, rad, typed, k) {
  const width = TAG_LETTER * row.label.length + 10;
  return {
    key: `tag ${row.id}`,
    kind: 'tag',
    x: thing.x + Math.max(10 / k, rad * 0.75),
    y: thing.y - Math.max(14 / k, rad * 0.75),
    scale: 1 / k,
    width,
    colour: `var(--clue-${row.ci + 1})`,
    label: row.label,
    typed,
  };
}

/**
 * A ring round each listed agent that is drawn, and its letter. `shown` is the ids the filter
 * keeps (null: all); a label that no longer matches what has been typed loses its letter only.
 */
export function markItems(rows, model, { typed, shown, k }) {
  const rings = [];
  const tags = [];
  for (const row of rows) {
    if (shown && !shown.includes(row.id)) continue;
    const thing = thingOf(model, row.id);
    if (!thing || thing.x === undefined) continue;
    const { rad } = thing;
    const colour = `var(--clue-${row.ci + 1})`;
    rings.push({
      key: `ring ${row.id}`,
      kind: 'ring',
      id: row.id,
      x: thing.x,
      y: thing.y,
      r: rad + 6 / k,
      colour,
    });
    if (!dimmed(row.label, typed)) tags.push(tagItem(row, thing, rad, typed, k));
  }
  // letters over every ring
  return [...rings, ...tags];
}

/** Where the rings are on the screen, for the mouse. */
export const screenRings = (items, camera) =>
  items
    .filter((item) => item.kind === 'ring')
    .map((ring) => ({
      id: ring.id,
      x: ring.x * camera.k + camera.x,
      y: ring.y * camera.k + camera.y,
      r: ring.r * camera.k,
    }));

function set(el, values) {
  for (const [name, value] of Object.entries(values)) el.setAttribute(name, value);
}

/** A typed part and the rest of a label inside `text`; returns what writes them. */
function labelled(make, text) {
  const typed = make('tspan', 'clue-typed');
  const rest = make('tspan');
  text.append(typed, rest);
  return (label, done) => {
    const n = label.startsWith(done) ? done.length : 0;
    typed.textContent = label.slice(0, n);
    rest.textContent = label.slice(n);
  };
}

// one builder for each kind of item: its element, and what brings it up to date
const KINDS = {
  letter(make) {
    const el = make('text', 'clue-letter');
    const write = labelled(make, el);
    return {
      el,
      update(item) {
        set(el, { x: item.x, y: item.y, 'font-size': item.size });
        write(item.label, item.typed);
      },
    };
  },
  ring(make) {
    const el = make('g');
    const halo = make('circle', 'clue-halo');
    const ring = make('circle', 'clue-ring');
    el.append(halo, ring);
    return {
      el,
      parts: [halo, ring],
      update(item) {
        el.setAttribute('data-id', item.id);
        for (const circle of [halo, ring]) set(circle, { cx: item.x, cy: item.y, r: item.r });
      },
    };
  },
  tag(make) {
    const el = make('g', 'clue-tag');
    const rect = make('rect');
    const text = make('text');
    const write = labelled(make, text);
    el.append(rect, text);
    return {
      el,
      update(item) {
        set(el, { transform: `translate(${item.x} ${item.y}) scale(${item.scale})` });
        const at = { x: -item.width / 2, y: -TAG_HEIGHT / 2 };
        set(rect, { ...at, width: item.width, height: TAG_HEIGHT, rx: 4 });
        write(item.label, item.typed);
      },
    };
  },
};

export function createPainter(layer) {
  const doc = layer.ownerDocument;
  const held = new Map(); // key -> {el, parts, update}

  const make = (tag, className) => {
    const el = doc.createElementNS(SVG, tag);
    if (className) el.setAttribute('class', className);
    return el;
  };

  return {
    paint(items, hot = null) {
      const wanted = new Set(items.map((item) => item.key));
      for (const [key, entry] of held) {
        if (wanted.has(key)) continue;
        entry.el.remove();
        held.delete(key);
      }
      for (const item of items) {
        let entry = held.get(item.key);
        if (!entry) {
          entry = KINDS[item.kind](make);
          held.set(item.key, entry);
          layer.append(entry.el);
        }
        entry.el.style.setProperty('--rc', item.colour);
        entry.update(item);
        for (const part of entry.parts ?? []) {
          part.style.setProperty('--rc', item.colour);
          part.classList.toggle('hot', item.id === hot);
        }
      }
    },
    clear() {
      for (const { el } of held.values()) el.remove();
      held.clear();
    },
  };
}
