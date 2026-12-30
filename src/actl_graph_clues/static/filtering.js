// The `/` filter of one graph: it joins the query language to the field, the search, the labels and
// the list. `self` is the graph instance's state (layer.js).

import { filterIds, hintText, parseQuery, searchWords } from './filter.js';
import { buildRows } from './rows.js';

/** Give `ids` fresh labels, in their order, and build their rows. */
export function relabel(self, ids) {
  if (!self.clues.nodes(self.clues.state.gid, ids)) return false;
  self.rows = buildRows([...self.targets.values()], self.clues.state.labels);
  return true;
}

function matched(self) {
  const { sdk, filter, targets, briefs, clues } = self;
  const context = {
    groupName: self.ctx.model.circles.get(clues.state.gid)?.name ?? '',
    briefOf: (ref) => briefs.of(ref).brief,
    fields: new Map(sdk.points.items('core.filter_fields').map((field) => [field.name, field])),
    hits: self.hits,
    state: () => sdk.state.get(),
  };
  return filterIds(filter.state.all, targets, parseQuery(filter.state.q), context);
}

/** Show the field and what it keeps, as the query now stands. */
export function paintFilter(self) {
  const { filter, search, panel } = self;
  if (filter.state.phase !== 'typing') return;
  const { q, all } = filter.state;
  const found = q.trim() ? matched(self) : all;
  filter.input(q, found);
  const searching = search?.state() === 'searching';
  const hint = q.trim() ? hintText('typing', found.length, all.length, searching) : '';
  const bad = Boolean(q.trim()) && !found.length;
  panel.setFilter({ phase: 'typing', q, hint, bad, shown: filter.state.shown });
}

export function openFilter(self) {
  if (!self.panel.shown()) return;
  self.opener = self.ctx.el.ownerDocument.activeElement;
  const result = self.filter.open(self.rows.map((row) => row.id));
  if (result.action === 'none') return;
  if (result.action === 'reopen' && relabel(self, result.ids)) {
    self.panel.update(self.rows, '');
  }
  paintFilter(self);
  self.changed();
}

export function typeFilter(self, q) {
  if (self.filter.state.phase !== 'typing') return;
  self.filter.state.q = q;
  const words = searchWords(parseQuery(q));
  self.search.query(words);
  if (!words.length) self.hits = new Map();
  paintFilter(self);
  self.changed();
}

/** Key focus back to where it was before the field, so that the pane keeps it. */
function refocus(self) {
  const { el } = self.ctx;
  const back = self.opener?.isConnected ? self.opener : el.querySelector('[tabindex="0"]');
  back?.focus();
}

function forget(self) {
  self.search.destroy();
  self.hits = new Map();
}

function apply(self, result) {
  const { panel, filter } = self;
  if (result.action === 'apply') {
    // the list first learns that it is applied, while it still holds every row
    panel.setFilter({ phase: 'applied', q: filter.state.q, hint: '', bad: false, shown: null });
    relabel(self, result.ids);
    panel.update(self.rows, '');
  } else if (result.action === 'clear') {
    panel.setFilter({ phase: 'off', q: '', hint: '', bad: false, shown: null });
    if (result.relabel && relabel(self, result.ids)) panel.update(self.rows, '');
    forget(self);
  }
  self.changed();
}

/** Enter keeps the matches; leaving the field (`left`) does too, but gives up on no match. */
export function finishFilter(self, { left = false } = {}) {
  if (self.filter.state.phase !== 'typing') return;
  const found = matched(self);
  const result = left ? self.filter.blur(found) : self.filter.enter(found);
  if (result.action === 'empty') return;
  if (!left) refocus(self);
  apply(self, result);
}

/** Escape while a filter is on. False when there is none, and Escape is the mode's. */
export function escapeFilter(self) {
  const result = self.filter.esc();
  if (result.action === 'pass') return false;
  refocus(self);
  apply(self, result);
  return true;
}

/** A row picked while typing: the filter goes, the labels are those the row had. */
export function dropFilter(self) {
  if (self.filter.state.phase !== 'typing') return;
  self.filter.reset();
  refocus(self);
  self.panel.setFilter({ phase: 'off', q: '', hint: '', bad: false, shown: null });
  forget(self);
}
