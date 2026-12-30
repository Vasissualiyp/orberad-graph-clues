// The `/` filter of the list: the query language, the matching and the off / typing / applied phases.
// Terms are ANDed; `OR` or `|` makes its two neighbours alternatives; `-` excludes;
// "two words" is a phrase; `field:value` asks one of the graph's filter fields.

export const FILTER_KEY = '/';
export const MAX_Q = 200;
export const HAY_CAP = 20000;
const SEARCH_WORDS = 4;
const SEARCH_MIN = 3;

const TOKEN = /-?(?:[a-z][a-z0-9_-]*:)?"[^"]*(?:"|$)\S*|\S+/gi;
const FIELD = /^([a-z][a-z0-9_-]*):(.*)$/is;

const unquote = (value) => value.replace(/^"/, '').replace(/"$/, '');

function termOf(written) {
  const neg = written.length > 1 && written.startsWith('-');
  const raw = neg ? written.slice(1) : written;
  const found = FIELD.exec(raw);
  const value = unquote(found ? found[2] : raw);
  if (!found && !value) return null;
  return { neg, field: found ? found[1].toLowerCase() : null, value };
}

/** @returns {{groups: {neg: boolean, field: string|null, value: string}[][]}} */
export function parseQuery(q) {
  const groups = [];
  let join = false;
  for (const [written] of String(q ?? '').matchAll(TOKEN)) {
    if (written === 'OR' || written === '|') {
      join = groups.length > 0;
      continue;
    }
    const term = termOf(written);
    if (!term) continue;
    if (join) groups.at(-1).push(term);
    else groups.push([term]);
    join = false;
  }
  return { groups };
}

/** The words worth looking for inside conversations. */
export function searchWords(query) {
  const words = query.groups
    .flat()
    .filter((term) => !term.neg && !term.field && !/\s/.test(term.value))
    .map((term) => term.value.toLowerCase())
    .filter((word) => word.length >= SEARCH_MIN);
  return [...new Set(words)].slice(0, SEARCH_WORDS);
}

const joined = (values) =>
  values
    .filter((value) => value != null && value !== '')
    .map((value) => String(value).toLowerCase())
    .join(' ');

export function cardHay(card, groupName) {
  const c = card ?? {};
  return joined([
    c.sid,
    c.key,
    c.name,
    c.host,
    c.kind,
    c.place,
    c.title,
    c.attention,
    c.state,
    c.word,
    c.model,
    c.branch,
    groupName,
  ]);
}

export function briefHay(brief) {
  if (!brief) return '';
  return joined([
    brief.task,
    brief.now,
    brief.last_prompt,
    brief.blocked_on?.text,
    ...(brief.last_tools ?? []).map((tool) => tool?.summary),
    ...(brief.files_touched ?? []).map((file) => file?.path),
  ]).slice(0, HAY_CAP);
}

/** A field term with no value asks nothing: it is left out, whether negated or not. */
const asksNothing = (term, fields) => !term.value && !!term.field && !!fields?.has(term.field);

function fieldHolds(field, card, value, ctx) {
  if (!card) return false;
  try {
    // fields may read `exact` and whatever else the caller put into ctx
    return Boolean(field.match(card, value, { ...ctx, exact: false }));
  } catch {
    return false;
  }
}

function termHolds(term, subject, ctx) {
  const field = term.field && ctx.fields?.get(term.field);
  if (field) return fieldHolds(field, subject.card, term.value, ctx) !== term.neg;
  // an unknown field is a plain word, so that an address still works
  const word = (term.field ? `${term.field}:${term.value}` : term.value).toLowerCase();
  if (subject.hay.includes(word)) return !term.neg;
  if (term.neg) return true;
  return !term.field && !!ctx.hits?.get(subject.ref)?.has(word);
}

function subjectHolds(query, subject, ctx) {
  return query.groups.every((group) => {
    const asking = group.filter((term) => !asksNothing(term, ctx.fields));
    return !asking.length || asking.some((term) => termHolds(term, subject, ctx));
  });
}

function subjectOf(card, ref, extra, ctx) {
  const brief = ref ? ctx.briefOf?.(ref) : null;
  const hay = [cardHay(card, ctx.groupName), briefHay(brief), extra.toLowerCase()].join(' ');
  return { card, ref, hay };
}

/** A project matches when one of its members matches the whole query. */
export function matchTarget(target, query, ctx) {
  if (!target) return false;
  if (!query.groups.length) return true;
  if (target.kind !== 'project') {
    return subjectHolds(query, subjectOf(target.card, target.ref, '', ctx), ctx);
  }
  const members = target.cards.length ? target.cards : [null];
  return members.some((card) =>
    subjectHolds(query, subjectOf(card, card?.ref, target.name ?? '', ctx), ctx),
  );
}

export function filterIds(ids, targets, query, ctx) {
  if (!query.groups.length) return [...ids];
  return ids.filter((id) => matchTarget(targets.get(id), query, ctx));
}

export function hintText(phase, matched, total, searching = false) {
  if (phase === 'applied') return 'Filtered · / edits · Esc shows all';
  if (phase !== 'typing') return '';
  if (searching) return `${matched} of ${total} · searching conversations…`;
  return matched ? `${matched} of ${total}` : 'no match · Esc clears';
}

export function createFilter() {
  const state = { phase: 'off', q: '', all: [], shown: [] };

  function reset() {
    state.phase = 'off';
    state.q = '';
    state.all = [];
    state.shown = [];
  }

  function open(ids) {
    if (state.phase === 'applied') {
      state.phase = 'typing';
      state.shown = [...state.all];
      return { action: 'reopen', ids: [...state.all] };
    }
    if (state.phase !== 'off' || !ids?.length) return { action: 'none' };
    state.phase = 'typing';
    state.all = [...ids];
    state.shown = [...ids];
    return { action: 'open' };
  }

  function input(q, matched) {
    if (state.phase !== 'typing') return;
    state.q = String(q ?? '').slice(0, MAX_Q);
    state.shown = [...(state.q.trim() ? matched : state.all)];
  }

  function clear(relabel) {
    const ids = [...state.all];
    reset();
    return { action: 'clear', ids, relabel };
  }

  function apply(matched) {
    state.phase = 'applied';
    state.shown = [...matched];
    return { action: 'apply', ids: [...matched] };
  }

  function enter(matched) {
    if (state.phase !== 'typing') return { action: 'none' };
    if (!state.q.trim()) return clear(false);
    return matched.length ? apply(matched) : { action: 'empty' };
  }

  // as Enter, but leaving the field with no match gives the filter up
  function blur(matched) {
    const result = enter(matched);
    return result.action === 'empty' ? clear(false) : result;
  }

  function esc() {
    if (state.phase === 'off') return { action: 'pass', relabel: false };
    return clear(state.phase === 'applied');
  }

  function drop(id) {
    const had = state.all.includes(id);
    state.all = state.all.filter((other) => other !== id);
    state.shown = state.shown.filter((other) => other !== id);
    return had;
  }

  const visibleIds = () => (state.phase === 'off' ? null : [...state.shown]);

  return { state, open, input, enter, blur, esc, drop, reset, visibleIds };
}
