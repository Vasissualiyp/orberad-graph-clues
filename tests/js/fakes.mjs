// A small stand-in for the page, the graph layer context and the SDK.

export class FakeElement {
  constructor(document, tag) {
    this.ownerDocument = document;
    this.tag = tag;
    this.children = [];
    this.attributes = new Map();
    this.listeners = new Map();
    this.textContent = '';
    this.className = '';
    const styles = new Map();
    this.style = {
      setProperty: (name, value) => styles.set(name, value),
      getPropertyValue: (name) => styles.get(name) ?? '',
    };
    const classes = new Set();
    this.classList = {
      toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)),
      contains: (name) => classes.has(name),
    };
    this.parent = null;
    this.ownerSVGElement = null;
    this.isConnected = true;
  }
  append(...nodes) {
    for (const node of nodes) {
      node.parent = this;
      this.children.push(node);
    }
  }
  remove() {
    if (!this.parent) return;
    this.parent.children = this.parent.children.filter((node) => node !== this);
    this.parent = null;
  }
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }
  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }
  removeAttribute(name) {
    this.attributes.delete(name);
  }
  toggleAttribute(name, on) {
    if (on) this.attributes.set(name, '');
    else this.attributes.delete(name);
  }
  addEventListener(type, fn) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  removeEventListener(type, fn) {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((other) => other !== fn),
    );
  }
  listenerCount() {
    return [...this.listeners.values()].reduce((sum, list) => sum + list.length, 0);
  }
  contains(node) {
    for (let at = node; at; at = at.parent) if (at === this) return true;
    return false;
  }
  querySelector() {
    return null;
  }
  getClientRects() {
    return [{}];
  }
  /** Every element below this one with the class. */
  all(name) {
    const own = (this.getAttribute('class') ?? this.className).split(' ');
    const below = this.children.flatMap((child) => child.all(name));
    return own.includes(name) ? [this, ...below] : below;
  }
}

export function fakeDocument() {
  const document = new FakeElement(null, '#document');
  document.ownerDocument = document;
  document.createElement = (tag) => new FakeElement(document, tag);
  document.createElementNS = (_ns, tag) => new FakeElement(document, tag);
  document.hidden = false;
  document.activeElement = null;
  return document;
}

export const card = (ref, extra = {}) => ({
  ref,
  sid: ref.slice(-3),
  group_id: 'g1',
  host: 'box1',
  kind: 'fake',
  state: 'working',
  state_since: '2030-01-01T00:00:00Z',
  title: `Work of ${ref}`,
  ...extra,
});

/** Two groups; the first holds two agents, `a1` the newer. */
export function fakeModel() {
  const cards = [
    card('box1/a1', { state_since: '2030-01-02T00:00:00Z' }),
    card('box1/a2'),
    card('box1/b1', { group_id: 'g2' }),
  ];
  const circle = (id, name) => [id, { id, name, colour: '#336699', ungrouped: id === '__none' }];
  const nodes = cards.map((one, i) => [
    one.ref,
    { id: one.ref, ref: one.ref, card: one, gid: one.group_id, x: i * 50, y: 0, rad: 16 },
  ]);
  return {
    cards,
    model: {
      circles: new Map([circle('g1', 'demo-project'), circle('g2', 'docs')]),
      nodes: new Map(nodes),
      projects: new Map(),
      links: [],
    },
  };
}

export function fakeContext() {
  const document = fakeDocument();
  const el = document.createElement('div');
  const g = document.createElementNS('', 'g');
  el.append(g);
  const calls = [];
  const note =
    (name) =>
    (...args) =>
      calls.push([name, ...args]);
  const { model, cards } = fakeModel();
  const ctx = {
    el,
    g,
    model,
    camera: { x: 3, y: 4, k: 1 },
    phone: false,
    size: () => ({ w: 1200, h: 700 }),
    paint: note('paint'),
    setCamera: note('setCamera'),
    fit: note('fit'),
    inset: note('inset'),
    free: () => ({ left: 0, top: 0, right: 1200, bottom: 700 }),
    open: note('open'),
    groupBox: () => ({ x: 0, y: 0, w: 200, h: 200 }),
    grabKeys(fn) {
      ctx.grab = fn;
      calls.push(['grabKeys']);
      return () => {
        ctx.grab = null;
        calls.push(['release']);
      };
    },
  };
  const named = (name) => calls.filter((call) => call[0] === name);
  return { ctx, calls, named, cards, document };
}

export function fakePanel() {
  const seen = { shown: false, models: [], filters: [], updates: [] };
  const factory = (_host, _sdk, handlers) => {
    seen.handlers = handlers;
    return {
      show: (model) => {
        seen.shown = true;
        seen.models.push(model);
      },
      update: (rows) => seen.updates.push(rows),
      setFilter: (state) => seen.filters.push(state),
      hot() {},
      scroll() {},
      width: () => 360,
      height: () => 300,
      shown: () => seen.shown,
      hide: () => (seen.shown = false),
    };
  };
  return { seen, factory };
}

export function fakeSdk({ role = 'owner' } = {}) {
  const items = new Map();
  const services = new Map();
  const events = [];
  const copied = [];
  const { cards } = fakeModel();
  const state = {
    fleet: {
      cards: Object.fromEntries(cards.map((one) => [one.ref, one])),
      groups: [{ id: 'g1' }, { id: 'g2' }],
      hosts: [{ name: 'box1', colour: 2 }],
      projects: [],
    },
    session: { role, features: {} },
    ui: {},
  };
  const sdk = {
    points: {
      contribute: (name, item) => items.set(name, [...(items.get(name) ?? []), item]),
      items: (name) => items.get(name) ?? [],
      get: (name, key) => (items.get(name) ?? []).find((item) => item.id === key),
    },
    services: {
      provide: (name, object, version) => services.set(name, { object, version }),
    },
    state: { get: () => state },
    events: { emit: (name, data) => events.push([name, data]) },
    api: { get: () => new Promise(() => {}) },
    nav: { onChange: () => () => {} },
    ui: { copy: async (text) => copied.push(text) > 0, toast: () => {} },
  };
  return { sdk, items, services, events, copied, state };
}
