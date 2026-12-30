// The briefs of the listed agents: fetched a few at a time, in row order, and kept in memory only.

import { BRIEF, briefKey } from './rows.js';

/** The brief in an agent's view, or why there is none. */
async function answerOf(get, ref, key) {
  try {
    const view = await get(ref);
    const brief = view?.brief ?? null;
    return { key, brief, err: brief ? null : 'no brief' };
  } catch (error) {
    return { key, brief: null, err: String(error?.message || error) };
  }
}

/**
 * @param {object} options
 * @param {(ref: string) => Promise<{brief?: object|null}>} options.get the view of one agent
 */
export function createBriefs({ get, now = () => Date.now(), cap = BRIEF.CAP, conc = BRIEF.CONC }) {
  const cache = new Map(); // id -> {key, brief, err, at}
  const queue = new Map(); // id -> {ref, key}, first in first out
  const flying = new Map(); // id -> the key being fetched
  const latest = new Map(); // id -> {ref, key} last asked for
  const skipped = new Set();
  const listeners = new Set();

  async function fetchOne(id, { ref, key }) {
    const entry = await answerOf(get, ref, key);
    cache.set(id, { ...entry, at: now() });
    flying.delete(id);
    // the agent moved on while its brief was on the way
    const wanted = latest.get(id);
    if (wanted && wanted.key !== key) queue.set(id, wanted);
    pump();
    for (const fn of listeners) fn(id);
  }

  function pump() {
    for (const [id, job] of queue) {
      if (flying.size >= conc) return;
      if (flying.has(id)) continue;
      queue.delete(id);
      flying.set(id, job.key);
      fetchOne(id, job);
    }
  }

  function wantOne(row, fresh) {
    const id = row.id;
    const job = { ref: row.ref ?? id, key: briefKey(row) };
    const entry = cache.get(id);
    latest.set(id, job);
    const stale = !entry || entry.key !== job.key || (fresh && now() - entry.at > BRIEF.FRESH_MS);
    if (!stale || flying.get(id) === job.key) return;
    queue.set(id, job);
  }

  return {
    want(rows, { fresh = false } = {}) {
      let agents = 0;
      for (const row of rows) {
        if (row.kind === 'project') continue;
        if (agents++ < cap) {
          skipped.delete(row.id);
          wantOne(row, fresh);
        } else skipped.add(row.id);
      }
      pump();
    },
    of(id) {
      const entry = cache.get(id);
      if (entry) {
        return { brief: entry.brief, err: entry.err, state: entry.err ? 'err' : 'ready' };
      }
      const waiting = queue.has(id) || flying.has(id);
      const state = waiting ? 'loading' : skipped.has(id) ? 'skip' : null;
      return { brief: null, err: null, state };
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    clear() {
      queue.clear();
      latest.clear();
      skipped.clear();
    },
    prune() {
      for (const [id, entry] of cache) {
        if (now() - entry.at > BRIEF.TTL_MS) cache.delete(id);
      }
    },
  };
}
