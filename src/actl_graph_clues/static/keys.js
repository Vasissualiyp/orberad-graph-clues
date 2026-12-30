// Hint letters: label generation and the selection state machine. It only decides what a key means.
//   off -> groups -> nodes -> off; a group with nothing to label stays in "zoom" until Esc.

// Home row first. No j or k: those two scroll the list beside the map.
export const ALPHABET = 'asdfghqweruiopzxcvbnmtyl';

/** Prefix-free labels for n targets: single letters first, then two letters. */
export function labelsFor(n, alphabet = ALPHABET) {
  const letters = alphabet.split('');
  const size = letters.length;
  if (n <= 0) return [];
  if (n <= size) return letters.slice(0, n);

  // Letters kept back as prefixes: (size - kept) singles + kept * size pairs.
  let kept = 1;
  while (size - kept + kept * size < n && kept < size) kept++;
  if (size - kept + kept * size >= n) {
    const out = letters.slice(0, size - kept);
    for (const first of letters.slice(size - kept)) {
      for (const second of letters) {
        if (out.length >= n) break;
        out.push(first + second);
      }
    }
    return out;
  }

  // More than size * size targets: all labels get the same length.
  const length = Math.ceil(Math.log(n) / Math.log(size));
  return Array.from({ length: n }, (_, index) => {
    let label = '';
    let rest = index;
    for (let i = 0; i < length; i++) {
      label = letters[rest % size] + label;
      rest = Math.floor(rest / size);
    }
    return label;
  });
}

function assignLabels(state, ids, alphabet) {
  const labels = labelsFor(ids.length, alphabet);
  state.labels = new Map(ids.map((id, i) => [id, labels[i]]));
  state.typed = '';
}

function resetState(state) {
  state.mode = 'off';
  state.typed = '';
  state.gid = null;
  state.labels = new Map();
}

/** A target leaves the label set; the last one gone leaves the group zoomed. */
function dropLabel(state, id) {
  if (state.mode !== 'nodes' || !state.labels.delete(id)) return false;
  if (![...state.labels.values()].some((label) => label.startsWith(state.typed))) state.typed = '';
  if (!state.labels.size) state.mode = 'zoom';
  return true;
}

const visibleLabels = (state) =>
  [...state.labels]
    .filter(([, label]) => label.startsWith(state.typed))
    .map(([id, label]) => ({ id, label, typed: state.typed }));

export function createClues({ alphabet = ALPHABET } = {}) {
  const state = { mode: 'off', typed: '', gid: null, labels: new Map() };
  const result = (action, extra = {}) => ({ action, mode: state.mode, ...extra });
  const reset = () => resetState(state);

  const assign = (ids) => assignLabels(state, ids, alphabet);

  function nodes(gid, ids) {
    if (!ids?.length) return false;
    state.mode = 'nodes';
    state.gid = gid;
    assign(ids);
    return true;
  }

  function start(groupIds, nodeIdsOf) {
    if (state.mode === 'zoom') return nodes(state.gid, nodeIdsOf?.(state.gid));
    if (state.mode !== 'off' || !groupIds.length) return false;
    state.mode = 'groups';
    state.gid = null;
    assign(groupIds);
    return true;
  }

  function complete(id, nodeIdsOf, shift) {
    const inGroups = state.mode === 'groups';
    const gid = state.gid;
    if (shift) {
      reset();
      return result(inGroups ? 'insert-group' : 'insert-node', { id, gid });
    }
    if (inGroups) {
      state.gid = id;
      state.mode = 'nodes';
      assign(nodeIdsOf?.(id) ?? []);
      if (!state.labels.size) state.mode = 'zoom';
      return result('pick-group', { id });
    }
    reset();
    return result('pick-node', { id, gid });
  }

  function key(k, nodeIdsOf, shift = false) {
    if (state.mode !== 'groups' && state.mode !== 'nodes') return result('none');
    if (k === 'Backspace') {
      state.typed = state.typed.slice(0, -1);
      return result('typed', { typed: state.typed });
    }
    const letter = String(k).toLowerCase();
    if (letter.length !== 1 || !alphabet.includes(letter)) return result('none');
    const typed = state.typed + letter;
    const hits = [...state.labels].filter(([, label]) => label.startsWith(typed));
    if (!hits.length) return result('invalid');
    const exact = hits.find(([, label]) => label === typed);
    if (exact) return complete(exact[0], nodeIdsOf, shift);
    state.typed = typed;
    return result('typed', { typed });
  }

  function choose(id, nodeIdsOf, shift = false) {
    const label = state.labels.get(id);
    if (!label) return result('none');
    state.typed = '';
    let last = result('none');
    for (const letter of label) last = key(letter, nodeIdsOf, shift);
    return last;
  }

  function esc() {
    const restore = state.mode === 'nodes' || state.mode === 'zoom';
    reset();
    return { mode: 'off', restore };
  }

  const drop = (id) => dropLabel(state, id);
  const visible = () => visibleLabels(state);
  return { state, start, key, choose, nodes, drop, esc, reset, visible };
}
