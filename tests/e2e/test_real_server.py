"""Over the real server, with two agents of the stand-in harness in a private tmux."""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest

pytest.importorskip("playwright.sync_api")

from agentctl_core.testing import browser, plugins, web
from playwright.sync_api import expect

ROOT = Path(__file__).resolve().parents[2]


def start(folder: Path) -> dict[str, Any]:
    """A stand-in agent, started by a person on the command line."""
    command = ["new", "--kind", "fake", "--dir", str(folder), "--json"]
    done = subprocess.run(
        [sys.executable, "-P", "-c", web.PERSON, *command],
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert done.returncode == 0, (done.stdout, done.stderr)
    out = json.loads(done.stdout)
    return out.get("agent") or out.get("card") or out


def test_letters_over_real_agents(isolated: Path, real_tmux_bin: str, tmp_path: Path) -> None:
    plugins.home_with(ROOT, isolated)
    refs = {start(tmp_path)["ref"], start(tmp_path)["ref"]}
    with web.ServerProcess() as server, browser.browser_page() as page:
        watch = browser.watch_console(page)
        page.add_init_script("localStorage.setItem('actl.view', JSON.stringify('graph'))")
        page.goto(server.pair_link)
        page.wait_for_url(re.compile(r"/app/agents"))
        expect(page.locator(".graph-svg .nd")).to_have_count(2)

        page.locator(".graph-svg").focus()
        page.keyboard.press("f")
        expect(page.locator(".clue-letter")).to_have_count(1)
        page.keyboard.press("a")
        rows = page.locator(".clue-row")
        expect(rows).to_have_count(2)
        expect(page.locator(".clue-ring")).to_have_count(2)
        listed = rows.evaluate_all("(all) => all.map((row) => row.dataset.id)")
        assert set(listed) == refs
        # the briefs have been asked for; an agent this new has none, which is no error
        expect(page.locator(".clue-line.ld")).to_have_count(0)
        expect(page.locator(".clue-line.err")).to_have_count(0)

        page.keyboard.press("a")
        page.wait_for_url(lambda url: url.endswith(listed[0]))
        box = page.locator("[data-composer]")
        box.wait_for()

        page.locator(".graph-svg").focus()
        page.keyboard.press("f")
        page.keyboard.press("a")
        sid = rows.nth(1).locator(".clue-sid").inner_text()
        page.keyboard.press("Shift+S")
        expect(box).to_have_value(re.compile(re.escape(f"@agent:{sid}")))
        browser.assert_clean(watch)
