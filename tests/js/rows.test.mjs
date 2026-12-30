import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import * as R from '../../src/orberad_graph_clues/static/rows.js';

const at = (minute) => `2026-01-01T10:${String(minute).padStart(2, '0')}:00Z`;
const card = (sid, minute, extra = {}) => ({
  sid,
  state: 'working',
  word: 'working',
  state_since: minute === null ? '' : at(minute),
  title: `Title of ${sid}`,
  host: 'box1',
  kind: 'claude',
  ...extra,
});
const agent = (id, minute, extra) => {
  const own = card(id, minute, extra);
  return { id, kind: 'agent', ref: id, card: own, cards: [own], name: '', colour: '#5fafff' };
};
const project = (id, cards) => ({
  id,
  kind: 'project',
  ref: null,
  card: null,
  cards,
  name: 'demo-project',
  colour: '#ff87d7',
});

test('sinceMs falls back to the last event, then to zero', () => {
  assert.equal(R.sinceMs({ state_since: at(1) }), Date.parse(at(1)));
  assert.equal(R.sinceMs({ state_since: '', last_event_at: at(2) }), Date.parse(at(2)));
  assert.equal(R.sinceMs(null), 0);
});

test('targets are ordered newest first, ties by id, missing dates last', () => {
  const targets = [
    agent('none', null),
    agent('b', 5),
    agent('a', 5),
    agent('old', 1),
    project('p', [card('m1', 2), card('m2', 9)]),
  ];
  assert.deepEqual(
    R.orderTargets(targets).map((t) => t.id),
    ['p', 'a', 'b', 'old', 'none'],
  );
  assert.equal(targets[0].id, 'none');
});

test('rows follow the labels and cycle through eight colours', () => {
  const targets = Array.from({ length: 10 }, (_, i) => agent(`n${i}`, i));
  const labels = new Map(targets.map((t, i) => [t.id, 'asdfghqwer'[i]]));
  const rows = R.buildRows(targets, labels);
  assert.deepEqual(
    rows.map((r) => r.ci),
    [0, 1, 2, 3, 4, 5, 6, 7, 0, 1],
  );
  assert.equal(rows[2].label, 'd');
  assert.equal(rows[2].hostColour, '#5fafff');
  assert.equal(rows[2].kindName, 'claude');
  assert.equal(rows[2].count, 1);
  assert.equal(rows[2].members, null);
});

test('a project row counts its members by word', () => {
  const members = [
    card('m1', 1, { word: 'done' }),
    card('m2', 8, { title: 'Sort the shelves' }),
    card('m3', 2),
  ];
  const [row] = R.buildRows([project('p', members)], new Map([['p', 'a']]));
  assert.deepEqual(row.members, [
    { word: 'working', n: 2 },
    { word: 'done', n: 1 },
  ]);
  assert.equal(row.sid, 'demo-project');
  assert.equal(row.count, 3);
  assert.equal(row.since, Date.parse(at(8)));
  assert.equal(R.headline(row, null), '3 agents · Sort the shelves');
});

test('refreshRows keeps order and colour, updates data and lists the gone', () => {
  const targets = [agent('x', 3), agent('y', 2), agent('z', 1)];
  const rows = R.buildRows(
    targets,
    new Map([
      ['x', 'a'],
      ['y', 's'],
      ['z', 'd'],
    ]),
  );
  const next = R.refreshRows(
    rows,
    new Map([
      ['x', agent('x', 3)],
      ['y', null],
      ['z', agent('z', 9, { word: 'done' })],
    ]),
  );
  assert.deepEqual(next.gone, ['y']);
  assert.deepEqual(
    next.rows.map((r) => [r.id, r.label, r.ci, r.word]),
    [
      ['x', 'a', 0, 'working'],
      ['z', 'd', 2, 'done'],
    ],
  );
});

test('clean, clip and same', () => {
  assert.equal(R.clean('<note from="x">one\n two</note>'), 'one two');
  assert.equal(R.clean(null), '');
  assert.equal(R.clip('abcdef', 4), 'abc…');
  assert.ok(R.same('Fix it.', 'fix it'));
  assert.ok(R.same('rename the colour table…', 'Rename the colour table in the settings'));
  assert.ok(!R.same('rename', 'rename the colour table'));
  assert.ok(!R.same('', 'something'));
});

test('the headline prefers the title and skips job counts and very short text', () => {
  const row = { kind: 'agent', title: 'Tidy the parser module', attention: '' };
  assert.equal(R.headline(row, { task: 'Another long task text' }), 'Tidy the parser module');
  const short = { kind: 'agent', title: '2 shells', attention: '' };
  assert.equal(
    R.headline(short, { task: 'go', last_prompt: 'Please check the logs' }),
    'Please check the logs',
  );
  assert.equal(R.headline(short, { task: 'go' }), 'go');
  assert.equal(R.headline(short, null), '');
});

test('the attention chip is dropped when the headline says it', () => {
  assert.equal(R.attnText({ attention: '3 shells' }, 'Tidy the parser'), '3 shells');
  assert.equal(R.attnText({ attention: 'Tidy the parser' }, 'Tidy the parser.'), '');
});

test('a blocked line comes first and replaces the waiting NOW line', () => {
  const brief = {
    blocked_on: { type: 'permission', text: 'run the formatter' },
    now: 'waiting for permission: run the formatter',
    task: 'Format everything',
  };
  assert.deepEqual(R.detailLines({}, brief, 'head'), [
    { k: 'ALLOW?', text: 'run the formatter', cls: 'blk' },
    { k: 'TASK', text: 'Format everything', cls: '' },
  ]);
});

test('duplicates are dropped and at most four lines stay', () => {
  const brief = {
    now: 'reading files',
    task: 'Reading files.',
    last_prompt: 'the headline',
    last_tools: [{ summary: 'list' }, { summary: 'build', is_error: true }],
    files_touched: [
      { path: '/srv/app/src/one.py', op: 'edit' },
      { path: 'two.py', op: 'write' },
      { path: 'seen.py', op: 'read' },
      { path: 'a/three.py', op: 'edit' },
      { path: 'four.py', op: 'edit' },
    ],
  };
  assert.deepEqual(R.detailLines({}, brief, 'The headline'), [
    { k: 'NOW', text: 'reading files', cls: '' },
    { k: 'LAST', text: 'build · list', cls: 'bad' },
    { k: 'FILES', text: 'src/one.py, two.py, a/three.py +1', cls: '' },
  ]);
  const full = {
    blocked_on: { type: 'error', text: 'boom' },
    now: 'a1',
    task: 'b2',
    last_prompt: 'c3',
  };
  assert.deepEqual(
    R.detailLines({}, { ...full, last_tools: [{ summary: 'd4' }] }, '').map((l) => l.k),
    ['ERROR', 'NOW', 'TASK', 'YOU'],
  );
  assert.deepEqual(R.detailLines({}, null, ''), []);
});

test('meta line and model name', () => {
  assert.equal(R.modelShort('vendor/claude-small-1'), 'small-1');
  assert.equal(R.modelShort(null), '');
  assert.equal(
    R.metaLine({ place: 'repo', model: 'claude-small-1', host: 'box1' }),
    'repo · small-1 · box1',
  );
  assert.equal(R.metaLine({ place: '', model: '', host: 'box1' }), 'box1');
});

test('colours', () => {
  const expected = {
    0: '#000000',
    15: '#ffffff',
    16: '#000000',
    39: '#00afff',
    231: '#ffffff',
    232: '#080808',
    255: '#eeeeee',
  };
  for (const [index, hex] of Object.entries(expected)) assert.equal(R.xterm(Number(index)), hex);
  assert.equal(R.xterm(undefined), '#8b93a3');
  assert.equal(R.inkOn('#ffffff'), '#0a0c11');
  assert.equal(R.inkOn('#000080'), '#ffffff');
  assert.equal(R.inkOn(null), '#0a0c11');
});

test('ring hits, dimming and letter size', () => {
  const rings = [
    { id: 'a', x: 0, y: 0, r: 10 },
    { id: 'b', x: 20, y: 0, r: 10 },
  ];
  assert.equal(R.hitRing(rings, 12, 0), 'b');
  assert.equal(R.hitRing(rings, -14, 0), 'a');
  assert.equal(R.hitRing(rings, -15, 0), null);
  assert.ok(R.dimmed('as', 's'));
  assert.ok(!R.dimmed('as', ''));
  assert.equal(R.letterSize({ w: 10, h: 10 }, 1, 1), 18);
  assert.equal(R.letterSize({ w: 4000, h: 4000 }, 1, 1), 320);
  assert.equal(R.letterSize({ w: 1000, h: 90 }, 1, 1), 100);
  assert.equal(R.briefKey({ state: 'done', since: 5 }), 'done|5');
});

test('the module is pure', () => {
  const source = readFileSync(
    new URL('../../src/orberad_graph_clues/static/rows.js', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(source, /\bimport\b|\bdocument\b|\bwindow\b|Date\.now|Math\.random/);
});
