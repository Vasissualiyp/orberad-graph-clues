# orberad-graph-clues

<img src="docs/orberad.svg" align="right" width="72" alt="The logo of Orberad">

Hint letters on the graph of [Orberad](https://github.com/Vasissualiyp/orberad): pick a group, then an agent, from the
keyboard, and read what each agent is doing on the way.

<img src="docs/screenshots/agents.png" width="800" alt="A picked group, zoomed, with a letter on each agent and a list of them beside the map">

## What it does

- Press `f` on the graph: the map fits the window and every group gets a letter.
- A letter picks a group: the view zooms onto it, its agents get letters and coloured rings, and a
  short list of them, newest change first, opens beside the map.
- A letter or a click opens that agent's chat. `Shift` + letter puts a reference in the message box.
- `/` filters the list by words or fields such as `state:` or `host:`.
- **New agent here**, under the list, opens the form for a new agent in that group.
- Nothing is written: a pick only zooms, opens or puts a reference in the message box.

## What you need

- [Orberad](https://github.com/Vasissualiyp/orberad) with plugin interface 1.13 or newer (below 2).
- A keyboard. No program, service or Python package, and no other plugin.

## Install

1. [Install Orberad](https://github.com/Vasissualiyp/orberad#install).
2. Add the plugin. It shows what it reaches (nothing beyond the base's own routes) and asks before it installs:

   ```sh
   orberad plugin add https://github.com/Vasissualiyp/orberad-graph-clues
   ```

3. Restart the server and reload the page: `orberad web restart`.
4. See that it works: open the graph, click it and press `f`: letters appear on the groups.

### From a checkout

Name the folder in the config file in place of `orberad plugin add`, then restart the server:

```toml
[plugins]
paths = ["~/src/orberad-graph-clues"]
```

### Update, switch off, remove

```sh
orberad plugin update graph-clues      # for a plugin added from git
orberad plugin disable graph-clues     # `orberad plugin enable graph-clues` turns it on again
orberad plugin remove graph-clues      # keeps your settings; --purge deletes its stored data too
orberad web restart                    # after any of these
```

A checkout named in `[plugins] paths` is updated with `git pull` and removed by taking it out of the
file. More: [plugins in Orberad](https://github.com/Vasissualiyp/orberad/blob/main/docs/plugins.md).

## Use it

1. Open the graph and press `f`. Every group gets a letter.

   <img src="docs/screenshots/letters.png" width="660" alt="Large letters on the three groups and the hint Pick a group">

2. Press a group's letter, then an agent's letter.

| Key | What it does |
|---|---|
| `f` | letters on every group (the graph must have key focus); in an empty group, look again |
| a letter | pick the group, then the agent; `Backspace` takes back the first of two letters |
| `Shift` + letter | put `@group:` or `@agent:` in the message box (copied when no box is open) |
| `j` `k` or arrows | scroll the list |
| `/` | filter the list (below) |
| `Esc` | one level back; from the group letters, the view as it was before `f` |

A folded project is one row. With a master its letter opens the master; without one the letters
move to its members. A folded group shows no agents: unfold it first.

### The filter

Words are all required; `OR` or `|` between two terms means either; `-word` excludes; `"two words"` is a phrase;
`name:value` asks one of the graph's filter fields (`host:`, `kind:`, `state:` and so on). A word is looked for in
the agent's card (name, title, host, state, model, branch and so on), its group's name and its brief; when the server offers search, plain words of three letters or more are
also looked for in the conversations. `Enter` keeps the matches under fresh letters, `/` edits the filter again,
`Esc` clears it.

The pictures show made-up data.

## Settings

None. Another plugin with a graph command on `f` clashes with this one: the first one wins.

## Privacy and security

- It reads only what the server already shows: the fleet, one agent's view (`GET /api/agents/{ref}`) for the list, and
  the conversation search for the filter. It sends nothing anywhere else, adds no route and stores nothing, in the
  browser or on the server.
- Agent text reaches the page as text only. Briefs are kept in memory only; those older than ten
  minutes are dropped when the list next opens.
- A viewer device gets everything except "New agent here".

## Limits / not verified yet

- A touch-only device has no keys, so nothing of this appears there. A phone or tablet with a hardware keyboard gets
  everything, with a shorter list as a strip at the bottom: letter, state, age and headline of each agent.
- Tried in a test browser (Chromium) with made-up agents. Not tried on a real tablet, Firefox or
  Safari.

## For other plugins

Service `graph-clues.keys`, version 1.0, for a plugin that types the letters by other means:

```js
{
  state(),   // {mode: 'off'|'groups'|'nodes'|'zoom', typed, gid, labels: [{id, label, kind}], filter}
  start(),   // as `f` in the active graph; false when there is nothing to label
  press(text, {shift}), // letters fed one by one; 'Escape' is back(). Returns {action}
  back(),    // as Esc
  subscribe(fn), // fn(state) after each change; returns the function that stops it
}
```

```js
sdk.services.get('graph-clues.keys', '>=1,<2')?.press('a');
```

The active graph is the one with key focus, else the last that had it, else the first one on screen. A plugin that
draws groups in another shape needs to do nothing: the letters follow the shape the graph reports.

## Development

In a fresh clone, with a checkout of Orberad beside it:

    python -m venv .venv && . .venv/bin/activate
    pip install -e '../orberad[dev]'
    python -m playwright install chromium
    python -m pytest                    # Python and browser tests (needs tmux for one of them)
    node --test tests/js/*.test.mjs     # the browser code's own tests

`scripts/check fast` runs the lint, unit and JavaScript checks; `scripts/check e2e` the browser tests.

## Licence

AGPL-3.0-or-later, see [LICENSE](LICENSE).
