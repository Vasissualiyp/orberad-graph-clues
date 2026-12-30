// The brief list of the picked group, beside the map. It draws what it is given; picking, filtering
// and closing are the caller's. Text reaches the page as text nodes only.

import { createBriefs } from './briefs.js';
import { attnText, detailLines, dimmed, headline, inkOn, metaLine, xterm } from './rows.js';

const HINT = 'Pick an agent: letter or row · / filters · Shift inserts @agent · Esc back';
const HINT_SHIFT = 'Insert: the letter puts @group: / @agent: in the message box';
const HINT_TYPING = 'Words, host:, kind:, state: … · Enter keeps the matches · Esc clears';
const HINT_APPLIED = 'Filtered · / edits · Esc shows all';

const countText = (n) => `${n} agent${n === 1 ? '' : 's'}`;

const SVG = 'http://www.w3.org/2000/svg';
const WORDS = {
  working: 'Working',
  needs_permission: 'Needs permission',
  waiting_input: 'Waiting for you',
  done: 'Done',
  idle: 'Idle',
  error: 'Error',
  limited: 'Limited',
  background: 'Background work',
  dead: 'Ended',
};
const wordLabel = (word) => WORDS[word] ?? word ?? '';

function ageText(since, now = Date.now()) {
  if (!since) return '';
  const seconds = Math.max(0, (now - since) / 1000);
  if (seconds < 60) return 'now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86400)}d`;
}

function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children.filter(Boolean));
  return node;
}

function shape(tag, attributes) {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

const colourOf = (value) => (typeof value === 'number' ? xterm(value) : value || null);

/** The host's disc in the ring of its state; for a project its rhombus with the member count. */
function icon(row) {
  const project = row.kind === 'project';
  const svg = shape('svg', {
    class: `clue-icon s-${row.word}`,
    viewBox: '-20 -20 40 40',
    'aria-hidden': 'true',
  });
  const text = shape('text', { class: 'clue-icon-text' });
  const colour = colourOf(row.hostColour);
  if (project) {
    const rhombus = shape('path', { class: 'clue-icon-rhombus', d: 'M0-19 19 0 0 19-19 0Z' });
    if (colour) rhombus.style.setProperty('--pc', colour);
    text.textContent = String(row.count);
    svg.append(rhombus, text);
    return svg;
  }
  const disc = shape('circle', { class: 'clue-icon-disc', r: '11' });
  if (colour) {
    disc.style.setProperty('fill', colour);
    text.style.setProperty('fill', inkOn(colour));
  }
  text.textContent = (row.kindName || '?').charAt(0).toUpperCase();
  svg.append(shape('circle', { class: 'clue-icon-ring', r: '14.5' }), disc, text);
  return svg;
}

function patchIcon(li, row) {
  const sign = [row.kind, row.word, row.kindName, row.hostColour, row.count].join('|');
  if (li.dataset.icon === sign) return;
  li.dataset.icon = sign;
  const side = li.querySelector('.clue-side');
  side.querySelector('.clue-icon')?.remove();
  side.append(icon(row));
}

function createRow(id) {
  const key = el('button', 'clue-key', el('b'), el('i'));
  key.type = 'button';
  const parts = (tag, names) => names.map((name) => el(tag, `clue-${name}`));
  const first = el('div', 'clue-l1', ...parts('span', ['sid', 'word', 'pj', 'attn', 'age']));
  const main = el('div', 'clue-main', first, ...parts('div', ['title', 'more', 'meta']));
  const li = el('li', 'clue-row', el('div', 'clue-side', key), main);
  li.dataset.id = id;
  return li;
}

function detailLine({ k, text, cls }, sdk) {
  const [key, value] = [el('span', 'clue-k'), el('span', 'clue-v')];
  sdk.ui.text(key, k);
  sdk.ui.text(value, text);
  const node = el('div', `clue-line${cls ? ` ${cls}` : ''}`, key, value);
  node.dataset.k = k;
  return node;
}

/** What the row says below its first line, from the row and the brief as far as it has arrived. */
function content(row, { brief, err, state }) {
  if (row.kind === 'project') {
    const members = (row.members ?? []).map((m) => `${m.n} ${wordLabel(m.word)}`).join(' · ');
    return {
      title: headline(row, null),
      attention: '',
      lines: members ? [{ k: 'MEMBERS', text: members }] : [],
    };
  }
  const head = headline(row, brief);
  let lines = [];
  if (brief) lines = detailLines(row, brief, head);
  else if (state === 'loading') lines = [{ k: '…', text: 'loading brief', cls: 'ld' }];
  // a new agent has no brief yet: that is no fault to report
  else if (state === 'err' && err !== 'no brief') {
    lines = [{ k: 'ERROR', text: `brief unavailable: ${err}`, cls: 'err' }];
  }
  return { title: head, attention: attnText(row, head), lines };
}

function patchRow(li, sdk, row, entry, typed) {
  const project = row.kind === 'project';
  const put = (selector, value) => sdk.ui.text(li.querySelector(selector), value);
  const length = row.label.startsWith(typed) ? typed.length : 0;
  li.dataset.label = row.label;
  li.dataset.ci = row.ci;
  li.dataset.since = row.since;
  li.style.setProperty('--rc', `var(--clue-${row.ci + 1})`);
  li.classList.toggle('pj', project);
  li.classList.toggle('dim', dimmed(row.label, typed));
  li.querySelector('.clue-key').setAttribute('aria-label', `Open ${row.sid} (${row.label})`);
  put('.clue-key b', row.label.slice(0, length));
  put('.clue-key i', row.label.slice(length));
  patchIcon(li, row);
  put('.clue-sid', row.sid);
  li.querySelector('.clue-word').className = `clue-word s-${row.word}`;
  put('.clue-word', wordLabel(row.word));
  const mark = project ? 'project' : row.name;
  put('.clue-pj', mark ? `◆ ${mark}` : '');
  put('.clue-age', ageText(row.since));
  const said = content(row, entry);
  const title = li.querySelector('.clue-title');
  title.classList.toggle('ph', !said.title);
  sdk.ui.text(title, said.title || row.place);
  put('.clue-attn', said.attention);
  li.querySelector('.clue-more').replaceChildren(
    ...said.lines.map((line) => detailLine(line, sdk)),
  );
  put('.clue-meta', metaLine(row));
}

function button(className, act, label) {
  const node = el('button', className);
  node.type = 'button';
  node.dataset.act = act;
  if (label) node.textContent = label;
  return node;
}

function frame(sdk, group, { newAgent, phone }) {
  const title = el('h2', 'clue-title');
  sdk.ui.text(title, group.name);
  const dot = el('i', 'clue-dot');
  if (group.colour) dot.style.setProperty('--g', group.colour);
  const chip = el('span', 'clue-chip');
  chip.hidden = true;
  const count = el('span', 'clue-count');
  const close = button('btn icon-btn clue-close', 'close');
  close.setAttribute('aria-label', 'Close (Esc)');
  close.append(sdk.ui.icon('close'));
  const say = el('span', 'clue-say-plain');
  const shift = el('span', 'clue-say-shift', HINT_SHIFT);
  const head = el('header', 'clue-head', dot, title, chip, count, close, el('p', 'clue-say'));
  head.lastChild.append(say, shift);
  const list = el('ol', 'clue-list');
  const foot = el(
    'footer',
    'clue-foot',
    newAgent ? button('btn primary', 'new', 'New agent here') : null,
    button('btn', 'close', 'Cancel'),
  );
  const section = el('section', 'clue-brief', head, list, foot);
  section.setAttribute('role', 'region');
  section.setAttribute('aria-label', `Agents in ${group.name}`);
  section.dataset.testid = 'clue-brief';
  if (phone) section.dataset.phone = '';
  return { section, head, chip, count, say, list };
}

function listen(view, handlers, scroll) {
  const { section, list } = view;
  const rowOf = (event) => event.target.closest?.('.clue-row');
  section.addEventListener('click', (event) => {
    const act = event.target.closest?.('[data-act]')?.dataset.act;
    if (act === 'close') return handlers.close();
    if (act === 'new') return handlers.newAgent?.();
    const row = rowOf(event);
    if (row) handlers.pick(row.dataset.id, event.shiftKey);
  });
  const hover = (event, id) => {
    const row = rowOf(event);
    if (!row || event.pointerType !== 'mouse' || row.contains(event.relatedTarget)) return;
    handlers.hover(id === undefined ? row.dataset.id : id);
  };
  list.addEventListener('pointerover', (event) => hover(event));
  list.addEventListener('pointerout', (event) => hover(event, null));
  // a press on a letter, or on a row while the filter is typed, leaves key focus where it is
  list.addEventListener('pointerdown', (event) => {
    if (event.target.closest?.('.clue-key') || (view.field && rowOf(event))) {
      event.preventDefault();
    }
  });
  view.onFieldKey = (event) => {
    if (event.isComposing) return;
    const actions = {
      Enter: () => handlers.filterEnter(),
      Escape: () => handlers.filterEsc(),
      ArrowDown: () => scroll(1),
      ArrowUp: () => scroll(-1),
    };
    if (!Object.hasOwn(actions, event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    actions[event.key]();
  };
}

function openField(view, handlers, q) {
  const input = el('input', 'clue-filter');
  Object.assign(input, { type: 'text', maxLength: 200, autocomplete: 'off', spellcheck: false });
  input.setAttribute('aria-label', 'Filter agents');
  input.dataset.testid = 'clue-filter';
  input.placeholder = 'filter: words, host:, state:, kind:…';
  input.value = q;
  const hint = el('div', 'clue-filter-hint');
  hint.setAttribute('aria-live', 'polite');
  view.field = { bar: el('div', 'clue-filter-bar', input, hint), input, hint };
  input.addEventListener('input', () => handlers.filterInput(input.value));
  input.addEventListener('keydown', (event) => view.onFieldKey(event));
  // taking the field away also blurs it, which is no act of the person's
  input.addEventListener('blur', () => {
    if (view.field?.input === input) handlers.filterBlur();
  });
  view.head.append(view.field.bar);
  input.focus();
  input.select();
}

function closeField(view) {
  const field = view.field;
  view.field = null;
  field?.bar.remove();
}

function paintHead(view, sdk) {
  const { filter } = view;
  const rows = view.rows.size;
  const applied = filter?.phase === 'applied';
  view.chip.hidden = !applied;
  sdk.ui.text(view.chip, applied ? `/ ${filter.q}` : '');
  const shown = filter?.shown ? filter.shown.length : rows;
  const counted = filter ? `${shown} of ${countText(filter.total ?? rows)}` : countText(rows);
  sdk.ui.text(view.count, counted);
  const typing = filter?.phase === 'typing';
  sdk.ui.text(view.say, typing ? HINT_TYPING : applied ? HINT_APPLIED : HINT);
}

function hideUnmatched(view) {
  const shown = view.filter?.shown;
  for (const [id, item] of view.rows) item.li.hidden = Boolean(shown) && !shown.includes(id);
}

/** Bring the list to `rows`, keeping the elements of those that stay. */
function reconcile(view, sdk, briefs, rows, typed) {
  const wanted = new Set(rows.map((row) => row.id));
  for (const [id, item] of view.rows) {
    if (wanted.has(id)) continue;
    item.li.remove();
    view.rows.delete(id);
  }
  view.typed = typed;
  rows.forEach((row, index) => {
    const item = view.rows.get(row.id) ?? { li: createRow(row.id) };
    view.rows.set(row.id, item);
    item.row = row;
    if (view.list.children[index] !== item.li) {
      view.list.insertBefore(item.li, view.list.children[index] ?? null);
    }
    patchRow(item.li, sdk, row, briefs.of(row.id), typed);
  });
  hideUnmatched(view);
}

function scrollList(view, dir) {
  if (!view) return;
  const row = [...view.list.children].find((li) => !li.hidden);
  view.list.scrollBy({ top: dir * (row ? row.offsetHeight + 6 : 80) });
}

/** The filter's phase as the list shows it: the field, the hint under it, the rows kept. */
function paintFilter(view, sdk, handlers, { phase, q, hint, bad, shown }) {
  if (phase === 'off') {
    view.filter = null;
    closeField(view);
  } else {
    const total = view.filter?.total ?? view.rows.size;
    view.filter = { phase, q, total, shown };
    if (phase === 'typing') {
      if (!view.field) openField(view, handlers, q);
      const { input, hint: line } = view.field;
      if (input.value !== q) input.value = q;
      input.classList.toggle('bad', Boolean(bad));
      sdk.ui.text(line, hint);
    } else closeField(view);
  }
  hideUnmatched(view);
  paintHead(view, sdk);
}

/**
 * @param {HTMLElement} host the graph's root
 * @param {object} sdk
 * @param {object} handlers pick, hover, close, filterInput, filterEnter, filterEsc, filterBlur,
 *   newAgent (or null)
 * @param {ReturnType<typeof createBriefs>} [briefs] shared with whoever else reads them
 */
export function createPanel(host, sdk, handlers, briefs) {
  const store =
    briefs ?? createBriefs({ get: (ref) => sdk.api.get(`/api/agents/${encodeURIComponent(ref)}`) });
  let view = null;
  let unsubscribe = null;

  function fill(id) {
    const item = view?.rows.get(id);
    if (item) patchRow(item.li, sdk, item.row, store.of(id), view.typed);
  }

  function hide() {
    if (!view) return;
    const { section } = view;
    closeField(view);
    view = null;
    unsubscribe();
    unsubscribe = null;
    store.clear();
    section.remove();
  }

  function show(model) {
    hide();
    store.prune();
    const newAgent = Boolean(model.newAgent && handlers.newAgent);
    view = frame(sdk, model.group, { newAgent, phone: model.phone });
    view.rows = new Map(); // id -> {li, row}
    view.field = null;
    view.filter = model.filter
      ? { phase: 'applied', q: model.filter.q, total: model.filter.total, shown: null }
      : null;
    listen(view, handlers, (dir) => scrollList(view, dir));
    unsubscribe = store.onChange(fill);
    host.append(view.section);
    store.want(model.rows, { fresh: true });
    reconcile(view, sdk, store, model.rows, model.typed);
    paintHead(view, sdk);
  }

  const setFilter = (state) => view && paintFilter(view, sdk, handlers, state);

  return {
    show,
    update(rows, typed) {
      if (!view) return;
      store.want(rows, { fresh: false });
      reconcile(view, sdk, store, rows, typed);
      paintHead(view, sdk);
    },
    setFilter,
    hot(id, scroll) {
      if (!view) return;
      for (const [rowId, { li }] of view.rows) {
        li.classList.toggle('hot', rowId === id);
        if (scroll && rowId === id) li.scrollIntoView({ block: 'nearest' });
      }
    },
    scroll: (dir) => scrollList(view, dir),
    width: () => view?.section.offsetWidth ?? 0,
    height: () => view?.section.offsetHeight ?? 0,
    shown: () => view !== null,
    hide,
  };
}
