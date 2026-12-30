// What can be picked inside a group, read from the graph's model and the fleet. Pure.
// The result of each function is a Map id -> target, the shape rows.js describes.

import { orderTargets, xterm } from './rows.js';

const isSub = (card) => Boolean(card.sub) || card.main === false;

export function hostColour(fleet, host) {
  const found = fleet?.hosts?.find((one) => one.name === host);
  return Number.isInteger(found?.colour) ? xterm(found.colour) : null;
}

const projectName = (fleet, ref) =>
  fleet?.projects?.find((project) => project.members?.includes(ref))?.name ?? '';

function agentTarget(fleet, card, ref, gid, name = projectName(fleet, ref)) {
  const colour = hostColour(fleet, card?.host);
  return { id: ref, kind: 'agent', ref, card, cards: [card], name, colour, gid };
}

/** The cards of a project's members that stand in its group, the master's included. */
function memberCards(fleet, pid, gid, all) {
  const project = fleet?.projects?.find((one) => one.id === pid);
  const refs = new Set([...(project?.members ?? []), project?.master].filter(Boolean));
  return [...refs]
    .map((ref) => fleet.cards?.[ref])
    .filter((card) => card && !card.dismissed && card.group_id === gid && (all || !isSub(card)));
}

function projectTarget(fleet, rhombus, circle, all) {
  const { id, name, gid, master } = rhombus;
  const cards = memberCards(fleet, id, gid, all);
  const own = fleet?.projects?.find((one) => one.id === id)?.colour;
  const colour = Number.isInteger(own) ? xterm(own) : (circle?.colour ?? null);
  const card = fleet?.cards?.[master] ?? null;
  return { id, kind: 'project', ref: master, card, cards, name, colour, gid };
}

/**
 * The agents and folded projects of one group. A project with a master stands for its master; a
 * folded one is one target for all its members.
 */
export function groupTargets(model, fleet, gid, { all = false } = {}) {
  const found = new Map();
  for (const node of model.nodes.values()) {
    if (node.gid !== gid) continue;
    found.set(node.ref, agentTarget(fleet, node.card, node.ref, gid));
  }
  for (const rhombus of model.projects.values()) {
    if (rhombus.gid !== gid) continue;
    const { id, folded, master, name } = rhombus;
    const card = fleet?.cards?.[master];
    if (folded) found.set(id, projectTarget(fleet, rhombus, model.circles.get(gid), all));
    else if (card) found.set(master, agentTarget(fleet, card, master, gid, name));
  }
  return found;
}

/** The members of one project, each a target of its own. */
export function memberTargets(fleet, pid, gid, { all = false } = {}) {
  const name = fleet?.projects?.find((one) => one.id === pid)?.name ?? '';
  return new Map(
    memberCards(fleet, pid, gid, all).map((card) => [
      card.ref,
      agentTarget(fleet, card, card.ref, gid, name),
    ]),
  );
}

export const orderedIds = (targets) => orderTargets([...targets.values()]).map((t) => t.id);

/** What is drawn for a target on the map: a node, a rhombus, or nothing (a folded member). */
export function thingOf(model, id) {
  const direct = model.nodes.get(id) ?? model.projects.get(id);
  if (direct) return direct;
  return [...model.projects.values()].find((rhombus) => rhombus.master === id) ?? null;
}
