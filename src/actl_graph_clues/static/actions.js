// What a finished pick does outside the graph: a reference in the message box, a new agent.

/** The token the base writes for a group, quoted when the name is not one plain word. */
export function groupToken(name) {
  const plain = /^[\p{L}\p{N}_-]+$/u.test(name);
  return plain ? `@group:${name}` : `@group:"${name.replaceAll('"', '')}"`;
}

/** Hand the reference to the open message box; without one, put its token on the clipboard. */
export function insertReference(sdk, kind, payload) {
  const data = { kind, payload, handled: false };
  sdk.events.emit('composer.insert', data);
  if (data.handled) return;
  const token = kind === 'agent' ? `@agent:${payload.sid}` : groupToken(payload.name);
  Promise.resolve()
    .then(() => sdk.ui.copy(token))
    .catch(() => false)
    .then((copied) => {
      if (copied) sdk.ui.toast(`Copied ${token}`);
      else sdk.ui.toast(`Could not copy ${token}`, { tone: 'warn' });
    });
}

/** The base's "new agent in this group" action, when this person may run it on this group. */
export function newAgentAction(sdk, gid) {
  const action = sdk.points.get('core.group_actions', 'group-new-agent');
  const state = sdk.state.get();
  const group = state.fleet?.groups?.find((one) => one.id === gid);
  const { role, features = {} } = state.session ?? {};
  if (!action || !group || role === 'viewer') return null;
  const members = Object.values(state.fleet.cards ?? {}).filter((card) => card.group_id === gid);
  const context = { surface: 'graph', role, features, via: 'click', event: null, members };
  return action.applies(group, context) ? () => action.run(group, sdk, context) : null;
}
