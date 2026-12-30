import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { ALPHABET, createClues, labelsFor } from '../../src/orberad_graph_clues/static/keys.js';

const ids = (n, prefix = 'n') => Array.from({ length: n }, (_, i) => `${prefix}${i}`);
const members = { g1: ids(30), g2: [] };
const nodeIdsOf = (gid) => members[gid] ?? [];

function assertPrefixFree(labels) {
  assert.equal(new Set(labels).size, labels.length);
  for (const a of labels) {
    assert.ok(!labels.some((b) => b !== a && b.startsWith(a)), `${a} is a prefix`);
  }
}

test('the alphabet has 24 letters without j and k', () => {
  assert.equal(new Set(ALPHABET).size, 24);
  assert.ok(!/[jk]/.test(ALPHABET));
});

test('labels are unique and prefix-free at every size', () => {
  assert.deepEqual(labelsFor(0), []);
  assert.deepEqual(labelsFor(24), ALPHABET.split(''));
  for (const n of [1, 25, 47, 48, 300, 576, 577, 700]) {
    const labels = labelsFor(n);
    assert.equal(labels.length, n);
    assertPrefixFree(labels);
  }
});

test('the last letter becomes the first prefix', () => {
  const labels = labelsFor(25);
  assert.equal(labels[22], 'y');
  assert.deepEqual(labels.slice(23), ['la', 'ls']);
});

test('a group, then a two-letter label over two keys', () => {
  const clues = createClues();
  assert.ok(clues.start(['g1', 'g2']));
  assert.equal(clues.key('a', nodeIdsOf).action, 'pick-group');
  assert.equal(clues.state.mode, 'nodes');
  const [id, label] = [...clues.state.labels].at(-1);
  assert.equal(label.length, 2);
  assert.deepEqual(clues.key(label[0], nodeIdsOf), {
    action: 'typed',
    mode: 'nodes',
    typed: label[0],
  });
  assert.ok(clues.visible().every((v) => v.label.startsWith(label[0]) && v.typed === label[0]));
  assert.deepEqual(clues.key(label[1], nodeIdsOf), {
    action: 'pick-node',
    mode: 'off',
    id,
    gid: 'g1',
  });
});

test('Shift inserts only on the letter that completes a label', () => {
  const clues = createClues();
  clues.start(['g1']);
  assert.deepEqual(clues.key('A', nodeIdsOf, true), {
    action: 'insert-group',
    mode: 'off',
    id: 'g1',
    gid: null,
  });
  clues.start(['g1']);
  clues.key('a', nodeIdsOf);
  const [id, label] = [...clues.state.labels].at(-1);
  assert.equal(clues.key(label[0], nodeIdsOf, true).action, 'typed');
  const done = clues.key(label[1], nodeIdsOf, true);
  assert.deepEqual([done.action, done.id, done.gid], ['insert-node', id, 'g1']);
});

test('Esc restores the camera from nodes and zoom, not from groups', () => {
  const clues = createClues();
  clues.start(['g1', 'g2']);
  assert.deepEqual(clues.esc(), { mode: 'off', restore: false });
  clues.start(['g1', 'g2']);
  clues.key('a', nodeIdsOf);
  assert.deepEqual(clues.esc(), { mode: 'off', restore: true });
  clues.start(['g1', 'g2']);
  clues.key('s', nodeIdsOf);
  assert.equal(clues.state.mode, 'zoom');
  assert.deepEqual(clues.esc(), { mode: 'off', restore: true });
});

test('an empty group zooms, and f there tries again', () => {
  const clues = createClues();
  clues.start(['g2']);
  clues.key('a', nodeIdsOf);
  assert.equal(clues.state.mode, 'zoom');
  assert.equal(clues.key('a', nodeIdsOf).action, 'none');
  assert.equal(clues.start(['g2'], nodeIdsOf), false);
  assert.equal(
    clues.start(['g2'], () => ['late']),
    true,
  );
  assert.equal(clues.state.mode, 'nodes');
  assert.equal(clues.state.gid, 'g2');
});

test('Backspace takes a letter back and wrong keys change nothing', () => {
  const clues = createClues();
  assert.equal(clues.key('a', nodeIdsOf).action, 'none');
  assert.equal(clues.start([]), false);
  clues.start(['g1']);
  clues.key('a', nodeIdsOf);
  clues.key('l', nodeIdsOf);
  assert.equal(clues.key('Backspace', nodeIdsOf).typed, '');
  for (const key of ['1', 'j', 'Enter', 'F5', ' ']) {
    assert.equal(clues.key(key, nodeIdsOf).action, 'none');
  }
  clues.key('l', nodeIdsOf);
  assert.equal(clues.key('l', nodeIdsOf).action, 'invalid');
  assert.equal(clues.state.typed, 'l');
  assert.equal(clues.state.mode, 'nodes');
});

test('dropping the last target leaves the group zoomed', () => {
  const clues = createClues();
  clues.nodes('g1', ['x', 'y']);
  assert.equal(clues.drop('nobody'), false);
  assert.equal(clues.drop('x'), true);
  assert.equal(clues.state.labels.get('y'), 's');
  clues.drop('y');
  assert.equal(clues.state.mode, 'zoom');
  assert.equal(clues.state.gid, 'g1');
});

test('choose feeds a whole label', () => {
  const clues = createClues();
  clues.nodes('g1', ids(30));
  assert.equal(clues.choose('nobody', nodeIdsOf).action, 'none');
  clues.key('l', nodeIdsOf);
  const done = clues.choose('n29', nodeIdsOf);
  assert.deepEqual([done.action, done.id], ['pick-node', 'n29']);
  assert.equal(clues.nodes('g1', []), false);
});

test('the module is pure', () => {
  const source = readFileSync(
    new URL('../../src/orberad_graph_clues/static/keys.js', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(source, /\bimport\b|\bdocument\b|\bwindow\b|Date\.now|Math\.random/);
});
