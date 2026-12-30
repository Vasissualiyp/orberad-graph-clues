import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createSearch } from '../../src/orberad_graph_clues/static/search.js';

const settle = () => new Promise((resolve) => setImmediate(resolve));
const refusal = (status, retryAfter = 0) =>
  Object.assign(new Error('refused'), { status, retryAfter });

function clock() {
  const pending = new Map();
  let next = 0;
  return {
    pending,
    delays: () => [...pending.values()].map((timer) => timer.ms),
    setTimeout(fn, ms) {
      pending.set(++next, { fn, ms });
      return next;
    },
    clearTimeout: (id) => pending.delete(id),
    async run() {
      const due = [...pending.values()];
      pending.clear();
      for (const timer of due) timer.fn();
      await settle();
    },
  };
}

function setup(create = createSearch, options = {}) {
  const calls = [];
  const results = [];
  const timers = clock();
  const get = (path, query) =>
    new Promise((resolve, reject) => calls.push({ path, query, resolve, reject }));
  const search = create({ get, onResult: (hits) => results.push(hits), timers, ...options });
  return { search, calls, results, timers };
}

test('asks once, 300 ms after the last change, and gathers the words by agent', async () => {
  const { search, calls, results, timers } = setup();
  search.query(['lan']);
  search.query(['lantern']);
  assert.deepEqual(timers.delays(), [300]);
  assert.equal(search.state(), 'searching');
  await timers.run();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, '/api/search');
  assert.deepEqual(calls[0].query, { q: 'lantern', limit: 50 });
  calls[0].resolve({
    hits: [
      { ref: 'box1:a', words: ['lantern'] },
      { ref: 'box1:a', words: ['harbor'] },
      { ref: 'box1:b', words: [] },
    ],
  });
  await settle();
  assert.equal(search.state(), 'done');
  assert.deepEqual([...results[0].get('box1:a')], ['lantern', 'harbor']);
  assert.equal(results[0].get('box1:b').size, 0);
});

test('the answer of an older query is dropped', async () => {
  const { search, calls, results, timers } = setup();
  search.query(['first']);
  await timers.run();
  search.query(['second']);
  calls[0].resolve({ hits: [] });
  await settle();
  assert.equal(results.length, 0);
  assert.equal(search.state(), 'searching');
});

test('the same words are not asked again, and no words ask nothing', async () => {
  const { search, calls, timers } = setup();
  search.query(['lantern']);
  await timers.run();
  search.query(['lantern']);
  assert.equal(timers.pending.size, 0);
  search.query([]);
  assert.equal(search.state(), '');
  assert.equal(timers.pending.size, 0);
  assert.equal(calls.length, 1);
});

test('too many requests: one retry, after at most 5 s', async () => {
  const { search, calls, results, timers } = setup();
  search.query(['lantern']);
  await timers.run();
  calls[0].reject(refusal(429, 30));
  await settle();
  assert.deepEqual(timers.delays(), [5000]);
  await timers.run();
  calls[1].reject(refusal(429));
  await settle();
  assert.equal(timers.pending.size, 0);
  assert.equal(search.state(), 'done');
  assert.equal(results[0].size, 0);
});

test('another error means no hits', async () => {
  const { search, calls, results, timers } = setup();
  search.query(['lantern']);
  await timers.run();
  calls[0].reject(refusal(500));
  await settle();
  assert.equal(search.state(), 'done');
  assert.equal(results[0].size, 0);
});

test('a session without search is never asked', () => {
  const { search, timers } = setup(createSearch, { off: true });
  search.query(['lantern']);
  assert.equal(search.state(), 'off');
  assert.equal(timers.pending.size, 0);
});

test('destroy drops the timer and the answer in flight', async () => {
  const { search, calls, results, timers } = setup();
  search.query(['lantern']);
  await timers.run();
  search.query(['harbor']);
  search.destroy();
  assert.equal(timers.pending.size, 0);
  calls[0].resolve({ hits: [] });
  await settle();
  assert.equal(results.length, 0);
});

test('a refusing base is off for the rest of the page', async () => {
  for (const status of [403, 404, 501]) {
    // a module of its own stands for a page of its own
    const page = await import(`../../src/orberad_graph_clues/static/search.js?page=${status}`);
    const one = setup(page.createSearch);
    one.search.query(['lantern']);
    await one.timers.run();
    one.calls[0].reject(refusal(status));
    await settle();
    assert.equal(one.search.state(), 'off');
    assert.equal(one.results[0].size, 0);
    const two = setup(page.createSearch);
    two.search.query(['harbor']);
    assert.equal(two.search.state(), 'off');
    assert.equal(two.timers.pending.size, 0);
  }
});
