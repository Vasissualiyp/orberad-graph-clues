// One graph's hint letters: the mode, what a key does, the list beside the map and what is drawn.
// Everything it adds while a mode is on goes again when the mode ends.

import { insertReference, newAgentAction } from './actions.js';
import { createBriefs } from './briefs.js';
import { draw, onPointer, paintChrome, placeChrome, setHot } from './chrome.js';
import { createPainter } from './draw.js';
import { createFilter } from './filter.js';
import {
  dropFilter,
  escapeFilter,
  finishFilter,
  openFilter,
  paintFilter,
  typeFilter,
} from './filtering.js';
import { createClues } from './keys.js';
import { createPanel } from './panel.js';
import { buildRows, refreshRows } from './rows.js';
import { createSearch } from './search.js';
import { inert, lacksSeams } from './seams.js';
import { groupTargets, memberTargets, orderedIds } from './targets.js';

export { seamsMissing } from './seams.js';

export const ID = 'graph-clues';
const PANEL_FROM = 560; // px of free graph below which there is no room for the list
const HINT_ROOM = 44; // px at the top that the hint takes while there is no list
const fleet = (self) => self.sdk.state.get().fleet;
const shown = (self) => ({ all: Boolean(self.sdk.state.get().ui?.all) });

function idsOf(self, gid) {
  self.source = () => groupTargets(self.ctx.model, fleet(self), gid, shown(self));
  self.targets = self.source();
  return orderedIds(self.targets);
}

function showPanel(self) {
  const { ctx, clues, panel } = self;
  const cover = placeChrome(self);
  if (!ctx.phone && ctx.size().w - cover < PANEL_FROM) return;
  const circle = ctx.model.circles.get(clues.state.gid);
  panel.show({
    group: { id: circle.id, name: circle.name, colour: circle.colour },
    rows: self.rows,
    typed: '',
    filter: null,
    phone: ctx.phone,
    newAgent: Boolean(newAgentAction(self.sdk, circle.id)),
  });
  ctx.inset(ID, ctx.phone ? { bottom: panel.height() + 8 } : { right: cover + panel.width() + 12 });
}

function showGroup(self) {
  const { mode, gid, labels } = self.clues.state;
  self.model = self.ctx.model;
  self.rows = mode === 'nodes' ? buildRows([...self.targets.values()], labels) : [];
  self.ctx.inset(ID, { top: HINT_ROOM });
  if (mode === 'nodes') showPanel(self);
  self.ctx.fit([gid]);
}

/** A folded project without a master: its members become what the letters are about. */
function showMembers(self, pid, gid) {
  self.source = () => memberTargets(fleet(self), pid, gid, shown(self));
  self.targets = self.source();
  if (!self.clues.nodes(gid, orderedIds(self.targets))) return end(self);
  self.rows = buildRows([...self.targets.values()], self.clues.state.labels);
  self.panel.update(self.rows, '');
  self.changed();
}

function pickNode(self, { id, gid }) {
  const target = self.targets.get(id);
  if (target.kind === 'project' && !target.ref) return showMembers(self, id, gid);
  end(self);
  self.ctx.open(target.ref);
}

function insertGroup(self, id) {
  const { pre, ctx, sdk } = self;
  const name = ctx.model.circles.get(id)?.name ?? id;
  end(self);
  ctx.setCamera(pre);
  insertReference(sdk, 'group', { id, name });
}

function insertAgent(self, id) {
  const { ref, card } = self.targets.get(id);
  end(self);
  self.ctx.fit();
  insertReference(self.sdk, 'agent', { ref, sid: card.sid });
}

/** Carry out what the state machine made of a key. */
function act(self, result) {
  if (result.action === 'pick-group') showGroup(self);
  else if (result.action === 'pick-node') return pickNode(self, result);
  else if (result.action === 'insert-group') return insertGroup(self, result.id);
  else if (result.action === 'insert-node') return insertAgent(self, result.id);
  else if (result.action === 'typed') self.panel.update(self.rows, result.typed);
  else return;
  self.changed();
}

/** Ungrouped and a whole project have no reference to insert. */
function refusesShift(self, id) {
  if (self.clues.state.mode === 'groups') return Boolean(self.ctx.model.circles.get(id)?.ungrouped);
  return self.targets.get(id)?.kind === 'project';
}

function letter(self, key, shift) {
  const { clues } = self;
  const wanted = clues.state.typed + key.toLowerCase();
  const found = [...clues.state.labels].find(([, label]) => label === wanted);
  if (shift && found && refusesShift(self, found[0])) return { action: 'none' };
  const result = clues.key(key, (gid) => idsOf(self, gid), shift);
  act(self, result);
  return { action: result.action };
}

function pickRow(self, id, shift) {
  if (shift && refusesShift(self, id)) return;
  dropFilter(self);
  act(
    self,
    self.clues.choose(id, (gid) => idsOf(self, gid), shift),
  );
}

/** Subscriptions of a running mode: what ends it, and the mouse over the rings. */
function listen(self) {
  const { el } = self.ctx;
  const doc = el.ownerDocument;
  const hidden = () => doc.hidden && end(self);
  const move = (event) => onPointer(self, event);
  const win = doc.defaultView;
  const resize = () => placeChrome(self);
  doc.addEventListener('visibilitychange', hidden);
  win?.addEventListener('resize', resize);
  el.addEventListener('pointermove', move);
  self.stops = [
    self.sdk.nav.onChange(() => end(self)),
    () => doc.removeEventListener('visibilitychange', hidden),
    () => win?.removeEventListener('resize', resize),
    () => el.removeEventListener('pointermove', move),
  ];
}

function start(self) {
  if (self.dead) return false;
  const { clues, ctx } = self;
  if (self.on) {
    if (clues.state.mode !== 'zoom' || !clues.start([], (gid) => idsOf(self, gid))) return false;
    showGroup(self);
    self.changed();
    return true;
  }
  const groups = [...ctx.model.circles.keys()];
  if (!clues.start(groups)) return false;
  self.on = true;
  self.pre = { ...ctx.camera };
  self.model = ctx.model;
  self.release = ctx.grabKeys((event) => onKey(self, event));
  listen(self);
  placeChrome(self);
  ctx.inset(ID, { top: HINT_ROOM });
  ctx.fit();
  self.changed();
  return true;
}

/** Leave the mode; the camera stays where it is. */
function end(self) {
  if (!self.on) return;
  self.on = false;
  const { release } = self;
  self.release = null;
  release?.();
  for (const stop of self.stops) stop();
  self.stops = [];
  self.clues.reset();
  self.filter.reset();
  self.search?.destroy();
  self.hits = new Map();
  self.panel.hide();
  self.ctx.inset(ID, null);
  self.shift = false;
  self.hot = null;
  self.rings = [];
  self.painter.clear();
  self.changed();
}

/** Escape: one level back. */
function back(self) {
  if (!self.on || escapeFilter(self)) return;
  const { pre, ctx } = self;
  const { restore } = self.clues.esc();
  end(self);
  if (restore) ctx.fit();
  else ctx.setCamera(pre);
}

function command(self, event) {
  const { clues, panel } = self;
  const { key, shiftKey } = event;
  const nodes = clues.state.mode === 'nodes';
  const scroll = { j: 1, ArrowDown: 1, k: -1, ArrowUp: -1 };
  if (key === 'Escape') back(self);
  else if (nodes && !shiftKey && Object.hasOwn(scroll, key)) panel.scroll(scroll[key]);
  else if (nodes && key === '/') openFilter(self);
  else if (clues.state.mode === 'zoom' && key === 'f') start(self);
  else if (key.length === 1 || key === 'Backspace') letter(self, key, shiftKey);
}

function setShift(self, held) {
  if (held === self.shift) return;
  self.shift = held;
  self.changed();
}

/** The base offers every key while the grab is held; null means the grab is over. */
function onKey(self, event) {
  if (!event) {
    self.release = null;
    end(self);
    return false;
  }
  const down = event.type !== 'keyup';
  // while the field is typed in, it owns the keyboard
  if (self.filter.state.phase === 'typing') {
    if (event.key !== 'Escape') return false;
    if (down) escapeFilter(self);
    return true;
  }
  setShift(self, event.key === 'Shift' ? down : event.shiftKey);
  if (down && event.key !== 'Shift' && self.on) command(self, event);
  return true;
}

/** The fleet moved: rows follow, agents that left lose their row, ring and letter. */
function refresh(self) {
  const { clues, filter, panel } = self;
  const { gid, mode, typed } = clues.state;
  if (gid && !self.ctx.model.circles.has(gid)) return end(self);
  if (mode !== 'nodes') return;
  self.targets = self.source();
  for (const id of [...filter.state.all]) if (!self.targets.has(id)) filter.drop(id);
  const { rows, gone } = refreshRows(self.rows, self.targets);
  self.rows = rows;
  for (const id of gone) clues.drop(id);
  if (clues.state.mode === 'zoom') {
    filter.reset();
    panel.hide();
    self.ctx.inset(ID, { top: HINT_ROOM });
  } else {
    panel.update(rows, typed);
    paintFilter(self);
  }
  self.changed();
}

function frame(self, ctx) {
  self.ctx = ctx;
  if (!self.on) return;
  if (ctx.model !== self.model) {
    self.model = ctx.model;
    refresh(self);
  }
  if (self.on) draw(self);
}

function state(self) {
  const { mode, typed, gid, labels } = self.clues.state;
  const kind = (id) => (mode === 'groups' ? 'group' : (self.targets.get(id)?.kind ?? 'agent'));
  return {
    mode,
    typed,
    gid,
    labels: [...labels].map(([id, label]) => ({ id, label, kind: kind(id) })),
    filter: self.filter.state.phase,
  };
}

function press(self, text, { shift = false } = {}) {
  if (text === 'Escape') {
    back(self);
    return { action: 'back' };
  }
  let result = { action: 'none' };
  for (const key of String(text)) {
    if (!self.on || self.filter.state.phase === 'typing') break;
    result = letter(self, key, shift);
  }
  return result;
}

function handlersOf(self) {
  return {
    pick: (id, shift) => pickRow(self, id, shift),
    hover: (id) => setHot(self, id, false),
    close: () => back(self),
    filterInput: (q) => typeFilter(self, q),
    filterEnter: () => finishFilter(self),
    filterEsc: () => escapeFilter(self),
    filterBlur: () => finishFilter(self, { left: true }),
    newAgent: () => {
      const run = newAgentAction(self.sdk, self.clues.state.gid);
      end(self);
      run?.();
    },
  };
}

function createState(ctx, sdk, { panelFactory = createPanel, onChange = () => {} }) {
  const get = (path, query) => sdk.api.get(path, query);
  const briefs = createBriefs({ get: (ref) => get(`/api/agents/${encodeURIComponent(ref)}`) });
  const self = {
    ctx,
    sdk,
    briefs,
    clues: createClues(),
    filter: createFilter(),
    painter: createPainter(ctx.g),
    targets: new Map(),
    source: null,
    rows: [],
    hits: new Map(),
    stops: [],
    rings: [],
    on: false,
    shift: false,
    hot: null,
  };
  self.panel = panelFactory(ctx.el, sdk, handlersOf(self), briefs);
  self.search = createSearch({
    get,
    off: !sdk.state.get().session?.features?.search,
    onResult: (hits) => {
      self.hits = hits;
      paintFilter(self);
      self.changed();
    },
  });
  self.changed = () => {
    paintChrome(self);
    self.ctx.paint();
    onChange();
  };
  return self;
}

/**
 * @param {object} ctx the graph layer's context
 * @param {object} sdk
 * @param {{panelFactory?: typeof createPanel, onChange?: () => void, onFocus?: () => void}} [options]
 */
export function createInstance(ctx, sdk, options = {}) {
  if (lacksSeams(ctx)) return inert(ctx.el ?? null);
  const self = createState(ctx, sdk, options);
  const focused = () => options.onFocus?.();
  ctx.el.addEventListener('focusin', focused);
  return {
    inert: false,
    el: ctx.el,
    start: () => start(self),
    press: (text, opts) => press(self, text, opts),
    back: () => back(self),
    state: () => state(self),
    frame: (next) => frame(self, next),
    destroy() {
      end(self);
      self.dead = true;
      ctx.el.removeEventListener('focusin', focused);
    },
  };
}
