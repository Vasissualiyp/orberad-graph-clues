import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fakeContext, fakePanel, fakeSdk } from './fakes.mjs';

const load = (name) => import(`../../src/orberad_graph_clues/static/${name}`);
const { register } = await load('index.js');
const { createInstance, seamsMissing } = await load('layer.js');

const key = (name, extra = {}) => ({ type: 'keydown', key: name, shiftKey: false, ...extra });

function running(options) {
  const page = fakeContext();
  const api = fakeSdk(options);
  const panel = fakePanel();
  const instance = createInstance(page.ctx, api.sdk, { panelFactory: panel.factory });
  return { ...page, ...api, panel: panel.seen, instance };
}

test('the layer, the command and the service are contributed', () => {
  const { sdk, items, services } = fakeSdk();
  register(sdk);
  const [layer] = items.get('core.graph_layers');
  assert.equal(layer.id, 'graph-clues');
  assert.equal(layer.z, 55);
  for (const name of ['mount', 'frame', 'destroy']) assert.equal(typeof layer[name], 'function');
  const [command] = items.get('core.commands');
  assert.equal(command.id, 'graph-clues.start');
  assert.deepEqual(command.keys, ['f']);
  assert.equal(command.scope, 'graph');
  assert.equal(command.group, 'Views');
  const { object, version } = services.get('graph-clues.keys');
  assert.equal(version, '1.0');
  assert.deepEqual(Object.keys(object).sort(), ['back', 'press', 'start', 'state', 'subscribe']);
  assert.equal(object.start(), false);
  assert.equal(object.state().mode, 'off');
});

test('without the graph seams it warns once and stays inert', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const { sdk, items, services } = fakeSdk();
  register(sdk);
  const [layer] = items.get('core.graph_layers');
  const [command] = items.get('core.commands');
  const mounted = [fakeContext(), fakeContext()].map((page) => {
    delete page.ctx.grabKeys;
    layer.mount(page.ctx);
    layer.frame(page.ctx);
    return page;
  });
  assert.equal(warn.mock.callCount(), 1);
  assert.match(warn.mock.calls[0].arguments[0], /lacks the graph seams \(grabKeys\)/);
  assert.equal(command.when({ pane: mounted[0].ctx.el }), false);
  assert.equal(services.get('graph-clues.keys').object.start(), false);
  assert.equal(mounted[0].calls.length, 0);
  assert.equal(mounted[0].ctx.el.listenerCount(), 0);
  for (const page of mounted) layer.destroy(page.ctx);
  assert.deepEqual(seamsMissing({}).length, 9);
});

test('the command starts the graph of its pane, and only while it is off', () => {
  const { sdk, items, services } = fakeSdk();
  register(sdk);
  const [layer] = items.get('core.graph_layers');
  const [command] = items.get('core.commands');
  const page = fakeContext();
  layer.mount(page.ctx);
  const pane = page.ctx.el;
  assert.equal(command.when({ pane }), true);
  command.run({ pane });
  assert.equal(command.when({ pane }), false);
  const service = services.get('graph-clues.keys').object;
  assert.equal(service.state().mode, 'groups');
  service.back();
  assert.equal(service.state().mode, 'off');
  layer.destroy(page.ctx);
  assert.equal(pane.listenerCount(), 0);
  assert.equal(service.start(), false);
});

test('start fits the map and takes the keys; a group letter zooms and leaves room', () => {
  const { instance, ctx, named, panel } = running();
  assert.equal(instance.start(), true);
  assert.deepEqual(named('fit'), [['fit']]);
  assert.equal(named('grabKeys').length, 1);
  instance.frame(ctx);
  assert.equal(ctx.g.all('clue-letter').length, 2);

  assert.equal(ctx.grab(key('a')), true);
  assert.deepEqual(named('fit').at(-1), ['fit', ['g1']]);
  assert.deepEqual(named('inset').at(-1), ['inset', 'graph-clues', { right: 372 }]);
  assert.deepEqual(
    panel.models.at(-1).rows.map((row) => [row.id, row.label]),
    [
      ['box1/a1', 'a'],
      ['box1/a2', 's'],
    ],
  );
  instance.frame(ctx);
  assert.equal(ctx.g.all('clue-ring').length, 2);
  assert.equal(ctx.g.all('clue-tag').length, 2);
  assert.equal(ctx.g.all('clue-letter').length, 0);
});

test('an agent letter opens its chat and ends the mode', () => {
  const { instance, ctx, named } = running();
  instance.start();
  instance.press('as');
  assert.deepEqual(named('open'), [['open', 'box1/a2']]);
  assert.equal(instance.state().mode, 'off');
  assert.deepEqual(named('inset').at(-1), ['inset', 'graph-clues', null]);
  assert.equal(ctx.grab, null);
  assert.equal(ctx.el.listenerCount(), 1); // the focus listener of the instance
  assert.equal(ctx.g.children.length, 0);
});

test('escape from the groups restores the camera; from a group it shows the whole map', () => {
  const { instance, ctx, named } = running();
  instance.start();
  ctx.grab(key('Escape'));
  assert.deepEqual(named('setCamera'), [['setCamera', { x: 3, y: 4, k: 1 }]]);
  instance.start();
  instance.press('a');
  ctx.grab(key('Escape'));
  assert.deepEqual(named('fit').at(-1), ['fit']);
  assert.equal(named('setCamera').length, 1);
});

test('shift with a letter inserts a reference, or copies it when no box takes it', async () => {
  const { instance, events, copied } = running();
  instance.start();
  instance.press('a');
  instance.press('a', { shift: true });
  const [name, data] = events.at(-1);
  assert.equal(name, 'composer.insert');
  assert.equal(data.kind, 'agent');
  assert.deepEqual(data.payload, { ref: 'box1/a1', sid: '/a1' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(copied, ['@agent:/a1']);
  instance.start();
  instance.press('s', { shift: true });
  assert.deepEqual(events.at(-1)[1].payload, { id: 'g2', name: 'docs' });
});

test('the ungrouped circle takes no reference', () => {
  const { instance, ctx, events } = running();
  ctx.model.circles.set('g1', { id: 'g1', name: 'Ungrouped', ungrouped: true });
  instance.start();
  instance.press('a', { shift: true });
  assert.equal(events.length, 0);
  assert.equal(instance.state().mode, 'groups');
});

test('an agent that leaves loses its row and ring; the last one leaves an empty group', () => {
  const { instance, ctx, state, panel } = running();
  instance.start();
  instance.press('a');
  const without = (ref) => {
    const nodes = new Map(ctx.model.nodes);
    nodes.delete(ref);
    delete state.fleet.cards[ref];
    ctx.model = { ...ctx.model, nodes };
    instance.frame(ctx);
  };
  without('box1/a1');
  assert.deepEqual(
    panel.updates.at(-1).map((row) => [row.id, row.label]),
    [['box1/a2', 's']],
  );
  assert.equal(ctx.g.all('clue-ring').length, 1);
  without('box1/a2');
  assert.equal(instance.state().mode, 'zoom');
  assert.equal(panel.shown, false);
});

test('the filter keeps the matches under fresh letters', () => {
  const { instance, ctx, panel } = running();
  instance.start();
  instance.press('a');
  ctx.grab(key('/'));
  assert.equal(instance.state().filter, 'typing');
  assert.equal(ctx.grab(key('j')), false);
  panel.handlers.filterInput('a2');
  assert.deepEqual(panel.filters.at(-1).shown, ['box1/a2']);
  panel.handlers.filterEnter();
  assert.equal(instance.state().filter, 'applied');
  assert.deepEqual(instance.state().labels, [{ id: 'box1/a2', label: 'a', kind: 'agent' }]);
  ctx.grab(key('Escape'));
  assert.equal(instance.state().filter, 'off');
  assert.equal(instance.state().labels.length, 2);
  assert.equal(instance.state().mode, 'nodes');
});

test('the grab taken away, or the graph ending, leaves nothing behind', () => {
  const { instance, ctx } = running();
  instance.start();
  ctx.grab(null);
  assert.equal(instance.state().mode, 'off');
  instance.start();
  instance.destroy();
  assert.equal(ctx.el.listenerCount(), 0);
  assert.equal(ctx.el.ownerDocument.listenerCount(), 0);
  assert.equal(instance.start(), false);
});

test('what lies over the right side of the graph is left free beside the list', () => {
  const { instance, ctx, named } = running();
  // a drawer from x = 800 of a graph 1200 wide
  ctx.free = () => ({ left: 0, top: 0, right: 800, bottom: 700 });
  instance.start();
  instance.press('a');
  assert.equal(ctx.el.style.getPropertyValue('--clue-cover'), '400px');
  assert.deepEqual(named('inset').at(-1), ['inset', 'graph-clues', { right: 400 + 360 + 12 }]);
});

test('a subscriber that throws neither stops the mode nor the other subscribers', (t) => {
  const failed = t.mock.method(console, 'error', () => {});
  const { sdk, items, services } = fakeSdk();
  register(sdk);
  const [layer] = items.get('core.graph_layers');
  const page = fakeContext();
  layer.mount(page.ctx);
  const service = services.get('graph-clues.keys').object;
  const heard = [];
  service.subscribe(() => {
    throw new Error('broken subscriber');
  });
  service.subscribe((state) => heard.push(state.mode));
  assert.equal(service.start(), true);
  assert.equal(service.state().mode, 'groups');
  service.back();
  assert.equal(service.state().mode, 'off');
  assert.deepEqual(heard, ['groups', 'off']);
  assert.ok(failed.mock.callCount() >= 2);
  layer.destroy(page.ctx);
});

test('a copy that fails says so instead of leaving a rejected promise', async () => {
  const { instance, sdk } = running();
  const toasts = [];
  sdk.ui.copy = async () => {
    throw new Error('no clipboard here');
  };
  sdk.ui.toast = (text, options) => toasts.push([text, options?.tone]);
  instance.start();
  instance.press('a');
  instance.press('a', { shift: true });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(toasts, [['Could not copy @agent:/a1', 'warn']]);
});
