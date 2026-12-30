import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import * as F from '../../src/orberad_graph_clues/static/filter.js';

const card = (ref, extra = {}) => ({ ref, sid: ref, host: 'box1', kind: 'claude', ...extra });
const agent = (id, extra) => {
  const own = card(id, extra);
  return { id, kind: 'agent', ref: id, card: own, cards: [own], name: '' };
};
const project = (id, cards) => ({
  id,
  kind: 'project',
  ref: null,
  card: null,
  cards,
  name: 'demo-project',
});

const fields = new Map([
  ['host', { match: (c, value) => c.host === value }],
  [
    'broken',
    {
      match: () => {
        throw new Error('no');
      },
    },
  ],
]);
const briefs = { one: { task: 'Label the cables', last_tools: [{ summary: 'ran linter' }] } };
const ctx = { groupName: 'office', briefOf: (ref) => briefs[ref] ?? null, fields };
const matches = (target, q, extra = {}) =>
  F.matchTarget(target, F.parseQuery(q), { ...ctx, ...extra });
const term = (value, extra = {}) => ({ neg: false, field: null, value, ...extra });

test('parseQuery reads phrases, negation, fields and alternatives', () => {
  assert.deepEqual(F.parseQuery('a "b c" -d Host:box1 -name:"x y" -').groups, [
    [term('a')],
    [term('b c')],
    [term('d', { neg: true })],
    [term('box1', { field: 'host' })],
    [term('x y', { neg: true, field: 'name' })],
    [term('-')],
  ]);
  assert.deepEqual(F.parseQuery('a b OR c | e d').groups, [
    [term('a')],
    [term('b'), term('c'), term('e')],
    [term('d')],
  ]);
  assert.deepEqual(F.parseQuery('OR a OR OR b or |').groups, [
    [term('a'), term('b')],
    [term('or')],
  ]);
  assert.deepEqual(F.parseQuery('  ').groups, []);
});

test('searchWords takes up to four distinct positive plain words', () => {
  const query = F.parseQuery('Alpha alpha ab -beta host:box1 "two words" gamma OR delta eps zeta');
  assert.deepEqual(F.searchWords(query), ['alpha', 'gamma', 'delta', 'eps']);
});

test('words are looked up in the card, the group name and the brief', () => {
  const one = agent('one', { title: 'Patch the Cache', branch: 'hotfix' });
  for (const q of [
    'cache',
    'hotfix',
    'office',
    'cables',
    'linter',
    '"label the"',
    'cache cables',
  ]) {
    assert.ok(matches(one, q), q);
  }
  assert.ok(!matches(one, 'cursor'));
  assert.ok(!matches(one, 'cache cursor'));
  assert.ok(matches(one, 'cursor OR cache'));
  assert.ok(!matches(one, '-cables'));
  assert.ok(matches(one, '-cursor'));
});

test('fields ask their item; unknown ones are words; a throwing one matches nothing', () => {
  const one = agent('one', { title: 'see http:local' });
  assert.ok(matches(one, 'host:box1'));
  assert.ok(!matches(one, 'host:box2'));
  assert.ok(matches(one, '-host:box2'));
  assert.ok(matches(one, 'host:'));
  assert.ok(matches(one, 'http:local'));
  assert.ok(!matches(one, 'broken:x'));
});

test('conversation hits count for positive words only', () => {
  const one = agent('one');
  const hits = new Map([['one', new Set(['cursor'])]]);
  assert.ok(matches(one, 'Cursor', { hits }));
  assert.ok(matches(one, '-cursor', { hits }));
  assert.ok(!matches(one, 'host:cursor', { hits }));
  assert.ok(!matches(agent('two'), 'cursor', { hits }));
});

test('a project matches through one of its members or its name', () => {
  const p = project('p', [card('m1', { title: 'lint' }), card('m2', { host: 'box2' })]);
  assert.ok(matches(p, 'lint'));
  assert.ok(matches(p, 'host:box2'));
  assert.ok(matches(p, 'demo-project'));
  assert.ok(!matches(p, 'lint host:box2'));
  assert.ok(matches(p, 'cursor', { hits: new Map([['m2', new Set(['cursor'])]]) }));
  assert.ok(matches(project('e', []), 'demo'));
  assert.ok(!matches(null, 'demo'));
});

test('filterIds keeps the order and a blank query keeps everything', () => {
  const targets = new Map(['c', 'a', 'b'].map((id) => [id, agent(id, { title: `${id} item` })]));
  const ids = ['c', 'a', 'b'];
  assert.deepEqual(F.filterIds(ids, targets, F.parseQuery('item -"a item"'), ctx), ['c', 'b']);
  const all = F.filterIds(ids, targets, F.parseQuery(' '), ctx);
  assert.deepEqual(all, ids);
  assert.notEqual(all, ids);
});

test('briefHay is capped', () => {
  assert.equal(F.briefHay({ task: 'x'.repeat(30000) }).length, F.HAY_CAP);
  assert.equal(F.briefHay(null), '');
});

test('hint texts', () => {
  assert.equal(F.hintText('typing', 2, 5), '2 of 5');
  assert.equal(F.hintText('typing', 0, 5), 'no match · Esc clears');
  assert.equal(F.hintText('typing', 0, 5, true), '0 of 5 · searching conversations…');
  assert.equal(F.hintText('applied', 2, 5), 'Filtered · / edits · Esc shows all');
  assert.equal(F.hintText('off', 0, 0), '');
});

test('typing, applying, reopening and leaving', () => {
  const filter = F.createFilter();
  assert.deepEqual(filter.open([]), { action: 'none' });
  assert.deepEqual(filter.esc(), { action: 'pass', relabel: false });
  assert.equal(filter.visibleIds(), null);
  assert.deepEqual(filter.open(['a', 'b']), { action: 'open' });
  assert.deepEqual(filter.open(['a', 'b']), { action: 'none' });
  filter.input('x', []);
  assert.deepEqual(filter.visibleIds(), []);
  assert.deepEqual(filter.enter([]), { action: 'empty' });
  assert.equal(filter.state.phase, 'typing');
  filter.input('y'.repeat(300), ['b']);
  assert.equal(filter.state.q.length, F.MAX_Q);
  assert.deepEqual(filter.enter(['b']), { action: 'apply', ids: ['b'] });
  assert.deepEqual(filter.enter(['b']), { action: 'none' });
  assert.deepEqual(filter.open(['b']), { action: 'reopen', ids: ['a', 'b'] });
  assert.equal(filter.state.q.length, F.MAX_Q);
  assert.deepEqual(filter.blur(['a']), { action: 'apply', ids: ['a'] });
  assert.deepEqual(filter.esc(), { action: 'clear', ids: ['a', 'b'], relabel: true });
  assert.equal(filter.state.phase, 'off');
});

test('blank Enter, blur without a match and Esc while typing give the filter up', () => {
  const filter = F.createFilter();
  const given = { action: 'clear', ids: ['a', 'b'], relabel: false };
  filter.open(['a', 'b']);
  assert.deepEqual(filter.enter(['a', 'b']), given);
  filter.open(['a', 'b']);
  filter.input('zz', []);
  assert.deepEqual(filter.blur([]), given);
  filter.open(['a', 'b']);
  filter.input('a', ['a']);
  assert.deepEqual(filter.esc(), given);
  assert.deepEqual(filter.blur(['a']), { action: 'none' });
});

test('a departed agent leaves the sets', () => {
  const filter = F.createFilter();
  filter.open(['a', 'b']);
  assert.ok(filter.drop('a'));
  assert.ok(!filter.drop('a'));
  assert.deepEqual(filter.visibleIds(), ['b']);
});

test('the module is pure', () => {
  const source = readFileSync(
    new URL('../../src/orberad_graph_clues/static/filter.js', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(source, /\bimport\b|\bdocument\b|\bwindow\b|Date\.now|Math\.random/);
});
