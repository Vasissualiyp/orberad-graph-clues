import assert from 'node:assert/strict';
import { test } from 'node:test';

const { createBriefs } = await import('../../src/orberad_graph_clues/static/briefs.js');

const row = (id, extra = {}) => ({ id, kind: 'agent', state: 'working', since: 1, ...extra });
const settle = () => new Promise((resolve) => setImmediate(resolve));

/** A `get` whose answers the test hands out. */
function server() {
  const calls = [];
  const get = (ref) =>
    new Promise((resolve, reject) => {
      calls.push({ ref, resolve, reject });
    });
  const answer = async (index, brief = { now: 'reading' }) => {
    calls[index].resolve({ brief });
    await settle();
  };
  const fail = async (index, message) => {
    calls[index].reject(new Error(message));
    await settle();
  };
  return { calls, get, answer, fail, refs: () => calls.map((call) => call.ref) };
}

test('fetches in row order, never more than conc at once', async () => {
  const api = server();
  const briefs = createBriefs({ get: api.get, conc: 2 });
  briefs.want([row('box1:a'), row('box1:b'), row('box1:c')]);
  assert.deepEqual(api.refs(), ['box1:a', 'box1:b']);
  assert.equal(briefs.of('box1:c').state, 'loading');
  await api.answer(1);
  assert.deepEqual(api.refs(), ['box1:a', 'box1:b', 'box1:c']);
  assert.equal(briefs.of('box1:b').state, 'ready');
  assert.equal(briefs.of('box1:b').brief.now, 'reading');
});

test('a queued or travelling row is not asked twice', async () => {
  const api = server();
  const briefs = createBriefs({ get: api.get, conc: 1 });
  const rows = [row('a'), row('b')];
  briefs.want(rows);
  briefs.want(rows, { fresh: true });
  await api.answer(0);
  await api.answer(1);
  assert.deepEqual(api.refs(), ['a', 'b']);
});

test('the ref of a row is asked for when it differs from its id', () => {
  const api = server();
  createBriefs({ get: api.get }).want([row('p-demo', { ref: 'box1:lead' })]);
  assert.deepEqual(api.refs(), ['box1:lead']);
});

test('rows past the cap are skipped and projects are never asked for', () => {
  const api = server();
  const briefs = createBriefs({ get: api.get, cap: 1 });
  briefs.want([row('p', { kind: 'project' }), row('a'), row('b')]);
  assert.deepEqual(api.refs(), ['a']);
  assert.equal(briefs.of('b').state, 'skip');
  assert.equal(briefs.of('p').state, null);
});

test('an unchanged row is refetched only by a fresh want of an old entry', async () => {
  const api = server();
  let time = 0;
  const briefs = createBriefs({ get: api.get, now: () => time });
  briefs.want([row('a')]);
  await api.answer(0);
  time = 3600000;
  briefs.want([row('a')]);
  assert.equal(api.calls.length, 1);
  time = 59000;
  briefs.want([row('a')], { fresh: true });
  assert.equal(api.calls.length, 1);
  time = 61000;
  briefs.want([row('a')], { fresh: true });
  assert.equal(api.calls.length, 2);
  assert.equal(briefs.of('a').state, 'ready', 'the old brief stays while the new one travels');
});

test('an error is kept until the row changes or a late fresh want', async () => {
  const api = server();
  let time = 0;
  const briefs = createBriefs({ get: api.get, now: () => time });
  briefs.want([row('a')]);
  await api.fail(0, 'host is down');
  assert.deepEqual(briefs.of('a'), { brief: null, err: 'host is down', state: 'err' });
  briefs.want([row('a')], { fresh: true });
  assert.equal(api.calls.length, 1);
  briefs.want([row('a', { state: 'done' })]);
  assert.equal(api.calls.length, 2);
  await api.fail(1, 'still down');
  time = 61000;
  briefs.want([row('a', { state: 'done' })], { fresh: true });
  assert.equal(api.calls.length, 3);
});

test('a view without a brief is an error', async () => {
  const api = server();
  const briefs = createBriefs({ get: api.get });
  briefs.want([row('a')]);
  await api.answer(0, null);
  assert.equal(briefs.of('a').err, 'no brief');
});

test('a row that changed while its brief travelled is asked again', async () => {
  const api = server();
  const briefs = createBriefs({ get: api.get });
  briefs.want([row('a')]);
  briefs.want([row('a', { since: 2 })]);
  assert.equal(api.calls.length, 1);
  await api.answer(0);
  assert.equal(api.calls.length, 2);
});

test('clear drops what waits and keeps the answers in flight', async () => {
  const api = server();
  const briefs = createBriefs({ get: api.get, conc: 1 });
  const seen = [];
  briefs.onChange((id) => seen.push(id));
  briefs.want([row('a'), row('b')]);
  briefs.clear();
  await api.answer(0);
  assert.deepEqual(api.refs(), ['a']);
  assert.equal(briefs.of('a').state, 'ready');
  assert.equal(briefs.of('b').state, null);
  assert.deepEqual(seen, ['a']);
});

test('a removed listener hears nothing', async () => {
  const api = server();
  const briefs = createBriefs({ get: api.get });
  const seen = [];
  briefs.onChange((id) => seen.push(id))();
  briefs.want([row('a')]);
  await api.answer(0);
  assert.deepEqual(seen, []);
});

test('prune forgets entries older than the time to live', async () => {
  const api = server();
  let time = 0;
  const briefs = createBriefs({ get: api.get, now: () => time });
  briefs.want([row('a')]);
  await api.answer(0);
  time = 600000;
  briefs.prune();
  assert.equal(briefs.of('a').state, 'ready');
  time = 600001;
  briefs.prune();
  assert.equal(briefs.of('a').state, null);
});
