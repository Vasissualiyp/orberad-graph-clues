// A base without the graph seams: the one check, the one console message, and the instance that
// does nothing.

const SEAMS = ['size', 'paint', 'setCamera', 'fit', 'inset', 'free', 'grabKeys', 'groupBox'];
let warned = false;

export function seamsMissing(ctx) {
  const missing = SEAMS.filter((name) => typeof ctx[name] !== 'function');
  return ctx.el ? missing : ['el', ...missing];
}

/** Whether this graph lacks a seam; said once per page. */
export function lacksSeams(ctx) {
  const missing = seamsMissing(ctx);
  if (!missing.length) return false;
  if (!warned) {
    warned = true;
    const names = missing.join(', ');
    console.warn(
      `graph-clues: this agentctl-core lacks the graph seams (${names}); hint letters are off`,
    );
  }
  return true;
}

/** What a graph without the seams gets: nothing is drawn, nothing is listened to. */
export const inert = (el) => ({
  inert: true,
  el,
  start: () => false,
  press: () => ({ action: 'none' }),
  back: () => {},
  state: () => ({ mode: 'off', typed: '', gid: null, labels: [], filter: 'off' }),
  frame: () => {},
  destroy: () => {},
});
