// What one graph shows while a mode is on: letters and rings on the map, the hint, and the mouse
// linking a ring with its row. `self` is the graph instance's state (layer.js).

import { letterItems, markItems, screenRings } from './draw.js';
import { hitRing } from './rows.js';

const HINTS = {
  groups: 'Pick a group · Shift inserts @group · Esc cancels',
  nodes: 'Pick an agent: letter or row · / filters · Shift inserts @agent · Esc back',
  zoom: 'Nothing to pick here · f looks again · Esc back',
  folded: 'This group is folded · unfold it to pick an agent · Esc back',
  shift: 'Insert: the letter puts @group: / @agent: in the message box',
};

/**
 * How many px on the graph's right side are taken (the chat drawer, a panel of another layer), told
 * to the style sheet, which keeps the list and the hint clear of it. Call it while no inset of the
 * list's own is set at that side.
 */
export function placeChrome(self) {
  const cover = Math.max(0, Math.round(self.ctx.size().w - self.ctx.free().right));
  self.ctx.el.style.setProperty('--clue-cover', `${cover}px`);
  return cover;
}

function pillText(self) {
  const { mode, gid } = self.clues.state;
  if (self.shift) return HINTS.shift;
  return mode === 'zoom' && self.ctx.model.circles.get(gid)?.folded ? HINTS.folded : HINTS[mode];
}

/** The attributes the style sheet reads, and the hint where there is no list. */
export function paintChrome(self) {
  const { el } = self.ctx;
  el.toggleAttribute('data-shift', self.on && self.shift);
  if (self.filter.state.phase === 'typing') el.setAttribute('data-filter', 'typing');
  else el.removeAttribute('data-filter');
  if (!self.on || self.panel.shown()) {
    self.pill?.remove();
    self.pill = null;
    return;
  }
  if (!self.pill) {
    self.pill = el.ownerDocument.createElement('div');
    self.pill.className = 'clue-hint';
    el.append(self.pill);
  }
  self.pill.textContent = pillText(self);
}

export function setHot(self, id, scroll) {
  if (id === self.hot) return;
  self.hot = id;
  self.panel.hot(id, scroll && id !== null);
  self.ctx.paint();
}

export function onPointer(self, event) {
  if (event.pointerType !== 'mouse' || event.target.closest?.('.clue-brief')) return;
  const svg = self.ctx.g.ownerSVGElement;
  if (!svg) return;
  const box = svg.getBoundingClientRect();
  setHot(self, hitRing(self.rings, event.clientX - box.x, event.clientY - box.y), true);
}

export function draw(self) {
  const { ctx, clues, filter } = self;
  const { model, camera } = ctx;
  const { mode, typed } = clues.state;
  let items = [];
  if (mode === 'groups') {
    items = letterItems(clues.visible(), model, (gid) => ctx.groupBox(gid), camera.k);
  } else if (mode === 'nodes') {
    const options = { typed, shown: filter.visibleIds(), k: camera.k };
    items = markItems(self.rows, model, options);
  }
  self.rings = screenRings(items, camera);
  self.painter.paint(items, self.hot);
}
