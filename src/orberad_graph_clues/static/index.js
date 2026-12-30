// Hint letters on the graph: the graph layer, the `f` command and the service for other plugins.

import { createInstance, ID } from './layer.js';

const SERVICE = 'graph-clues.keys';

export function register(sdk) {
  const instances = new Map(); // a graph's own layer <g> -> instance
  const listeners = new Set();
  let last = null;

  const usable = () => [...instances.values()].filter((instance) => !instance.inert);

  /** The graph with key focus, else the last that had it, else the first one on screen. */
  function active() {
    const all = usable();
    const focused = all.find((one) => one.el.contains(one.el.ownerDocument.activeElement));
    const visible = (one) => one.el.getClientRects().length > 0;
    return focused ?? all.find((one) => one === last && visible(one)) ?? all.find(visible) ?? null;
  }

  function mount(ctx) {
    let instance = null;
    instance = createInstance(ctx, sdk, {
      onFocus: () => (last = instance),
      onChange: () => {
        if (!listeners.size || !instance) return;
        const state = instance.state();
        // a subscriber that fails must not stop the mode, nor the other subscribers
        for (const fn of listeners) {
          try {
            fn(state);
          } catch (error) {
            console.error('graph-clues: a subscriber of graph-clues.keys failed', error);
          }
        }
      },
    });
    instances.set(ctx.g, instance);
  }

  sdk.points.contribute('core.graph_layers', {
    id: ID,
    z: 55,
    mount,
    frame: (ctx) => instances.get(ctx.g)?.frame(ctx),
    destroy(ctx) {
      const instance = instances.get(ctx.g);
      instance?.destroy();
      instances.delete(ctx.g);
      if (last === instance) last = null;
    },
  });

  const under = (pane) =>
    usable().find((one) => pane?.contains(one.el) && one.state().mode === 'off');

  sdk.points.contribute('core.commands', {
    id: `${ID}.start`,
    label: 'Hint letters',
    keys: ['f'],
    scope: 'graph',
    group: 'Views',
    when: (ctx) => Boolean(under(ctx.pane)),
    run: (ctx) => {
      under(ctx.pane)?.start();
    },
  });

  sdk.services.provide(
    SERVICE,
    {
      state: () =>
        active()?.state() ?? { mode: 'off', typed: '', gid: null, labels: [], filter: 'off' },
      start: () => active()?.start() ?? false,
      press: (text, opts) => active()?.press(text, opts) ?? { action: 'none' },
      back: () => active()?.back(),
      subscribe(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    },
    '1.0',
  );
}
