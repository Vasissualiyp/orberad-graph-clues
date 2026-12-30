// Which agents' conversations hold the words of the filter, asked of the base's search.

const DEBOUNCE_MS = 300;
const RETRY_MAX_S = 5;
const LIMIT = 50;
const NO_SEARCH = new Set([403, 404, 501]);

// A base that refuses the search once will refuse it for as long as the page lives.
let refused = false;

const hitsOf = (result) => {
  const hits = new Map();
  for (const hit of result?.hits ?? []) {
    const words = hits.get(hit.ref) ?? new Set();
    for (const word of hit.words ?? []) words.add(word);
    hits.set(hit.ref, words);
  }
  return hits;
};

/**
 * @param {object} options
 * @param {(path: string, query: object) => Promise<object>} options.get
 * @param {(hits: Map<string, Set<string>>) => void} options.onResult
 * @param {{setTimeout: Function, clearTimeout: Function}} [options.timers]
 * @param {boolean} [options.off] the session has no search
 */
export function createSearch({ get, onResult, timers = globalThis, off = false }) {
  let asked = '';
  let state = '';
  let timer = null;
  let generation = 0;

  const isOff = () => off || refused;

  function stop() {
    generation++;
    if (timer !== null) timers.clearTimeout(timer);
    timer = null;
  }

  function later(ms, fn) {
    timer = timers.setTimeout(() => {
      timer = null;
      fn();
    }, ms);
  }

  function finish(hits) {
    state = refused ? 'off' : 'done';
    onResult(hits);
  }

  async function ask(mine, q, retry) {
    try {
      const result = await get('/api/search', { q, limit: LIMIT });
      if (mine === generation) finish(hitsOf(result));
    } catch (error) {
      if (NO_SEARCH.has(error?.status)) refused = true;
      if (mine !== generation) return;
      if (error?.status === 429 && retry) {
        const seconds = Math.min(error.retryAfter || 1, RETRY_MAX_S);
        later(seconds * 1000, () => ask(mine, q, false));
      } else finish(new Map());
    }
  }

  return {
    query(words) {
      const q = words.join(' ');
      if (isOff() || q === asked) return;
      stop();
      asked = q;
      state = q ? 'searching' : '';
      const mine = generation;
      if (q) later(DEBOUNCE_MS, () => ask(mine, q, true));
    },
    state: () => (isOff() ? 'off' : state),
    destroy() {
      stop();
      asked = '';
      state = '';
    },
  };
}
