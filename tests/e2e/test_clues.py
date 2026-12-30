"""Hint letters in a real browser, over the fixture fleet."""

from __future__ import annotations

import json
import re
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import pytest

pytest.importorskip("playwright.sync_api")

from agentctl_core.testing import browser
from playwright.sync_api import expect

from .conftest import App

ALPHABET = "asdfghqweruiopzxcvbnmtyl"
GROUP = "g-demo-project"
LAYER = '.graph-svg [data-layer="graph-clues"]'
LEFTOVERS = ".clue-letter, .clue-tag, .clue-ring, .clue-brief, .clue-hint"

# the letter drawn on the centre of a group's circle
_LETTER = """gid => {
  const circle = document.querySelector(`.graph-svg .gc[data-gid="${gid}"]`);
  const [x, y] = circle.getAttribute('transform').match(/-?[\\d.]+(e-?\\d+)?/g).map(Number);
  const found = [...document.querySelectorAll('.clue-letter')].find((el) =>
    Math.hypot(el.getAttribute('x') - x, el.getAttribute('y') - y) < 1);
  return found && found.textContent.toLowerCase();
}"""

# px of the graph that lie under the chat, as the base says
_COVERED = """() => parseFloat(document.querySelector('.clue-row')
  .closest('[style*="--clue-cover"]').style.getPropertyValue('--clue-cover'))"""

_CAMERA = "() => JSON.parse(localStorage.getItem('actl.graph.view'))"


@contextmanager
def opened(app: App, size: Any = browser.DESKTOP, **options: Any) -> Iterator[Any]:
    """A paired page that starts on the graph."""
    with browser.browser_page("chromium", size, "light", **options) as page:
        app.watches.append(browser.watch_console(page))
        page.add_init_script("localStorage.setItem('actl.view', JSON.stringify('graph'))")
        page.goto(app.server.pair_link)
        page.wait_for_url(re.compile(r"/app/agents"))
        page.locator(LAYER).wait_for(state="attached")
        page.locator(".graph-svg .nd").first.wait_for()
        yield page


def camera(page: Any) -> dict[str, float]:
    found = page.evaluate(_CAMERA)
    return {key: found[key] for key in ("x", "y", "k")}


def press_f(page: Any) -> None:
    page.locator(".graph-svg").focus()
    page.keyboard.press("f")
    page.locator(".clue-letter").first.wait_for(state="attached")


def pick_group(page: Any) -> None:
    press_f(page)
    page.keyboard.press(page.evaluate(_LETTER, GROUP))
    page.locator(".clue-row").first.wait_for()
    page.locator(".clue-ring").first.wait_for(state="attached")


def data(page: Any, name: str) -> list[str]:
    return page.locator(".clue-row").evaluate_all(
        "(rows, name) => rows.map((row) => row.dataset[name])", name
    )


def test_f_labels_every_group_then_its_agents_and_a_letter_opens_the_chat(app: App) -> None:
    with opened(app) as page:
        press_f(page)
        expect(page.locator(".clue-letter")).to_have_count(page.locator(".graph-svg .gc").count())
        page.keyboard.press(page.evaluate(_LETTER, GROUP))
        page.locator(".clue-row").first.wait_for()
        rows = page.locator(".clue-row").count()
        expect(page.locator(".clue-ring")).to_have_count(rows)
        assert data(page, "label") == list(ALPHABET[:rows])
        since = [float(value) for value in data(page, "since")]
        assert since == sorted(since, reverse=True)
        first = data(page, "id")[0]
        page.keyboard.press("a")
        page.wait_for_url(lambda url: url.endswith(first))
        expect(page.locator(LEFTOVERS)).to_have_count(0)


def test_the_list_stands_clear_of_an_open_chat(app: App) -> None:
    with opened(app, {"viewport": {"width": 1700, "height": 900}}) as page:
        pick_group(page)
        page.keyboard.press("a")
        chat = page.locator(".chat-composer")
        chat.wait_for()
        page.wait_for_timeout(400)  # the drawer slides in
        pick_group(page)
        covered = float(page.evaluate(_COVERED))
        assert covered > 200
        row = page.locator(".clue-row").first.bounding_box()
        graph = page.locator(".graph-svg").bounding_box()
        assert row["x"] + row["width"] <= graph["x"] + graph["width"] - covered + 1
        assert row["x"] + row["width"] <= chat.bounding_box()["x"] + 1


def test_escape_goes_back_one_level_at_a_time(app: App) -> None:
    with opened(app) as page:
        page.locator(".graph-svg").focus()
        page.keyboard.press("0")
        whole = camera(page)
        page.keyboard.press("-")
        before = camera(page)
        press_f(page)
        page.keyboard.press("Escape")
        expect(page.locator(LEFTOVERS)).to_have_count(0)
        assert camera(page) == pytest.approx(before, abs=0.5)
        pick_group(page)
        assert camera(page) != pytest.approx(whole, abs=0.5)
        page.keyboard.press("Escape")
        expect(page.locator(LEFTOVERS)).to_have_count(0)
        assert camera(page) == pytest.approx(whole, abs=0.5)


def test_slash_filters_and_enter_gives_fresh_letters(app: App) -> None:
    with opened(app) as page:
        pick_group(page)
        row = page.locator(".clue-row").nth(1)
        ref, sid = row.get_attribute("data-id"), row.locator(".clue-sid").inner_text()
        page.keyboard.press("/")
        field = page.locator(".clue-filter")
        expect(field).to_be_focused()
        expect(field).to_have_value("")
        field.press_sequentially(sid)
        shown = page.locator(".clue-row:not([hidden])")
        expect(shown).to_have_count(1)
        field.press("Enter")
        expect(field).to_have_count(0)
        expect(shown).to_have_attribute("data-label", "a")
        page.keyboard.press("a")
        page.wait_for_url(lambda url: url.endswith(ref))


def test_a_filter_without_a_match_stays_until_escape(app: App) -> None:
    with opened(app) as page:
        pick_group(page)
        page.keyboard.press("/")
        field = page.locator(".clue-filter")
        field.press_sequentially("zzzz")
        field.press("Enter")
        expect(field).to_have_class(re.compile(r"\bbad\b"))
        field.press("Escape")
        expect(field).to_have_count(0)
        page.keyboard.press("Escape")
        expect(page.locator(LEFTOVERS)).to_have_count(0)


def test_shift_with_a_letter_inserts_a_reference(app: App) -> None:
    with opened(app) as page:
        pick_group(page)
        page.keyboard.press("a")
        box = page.locator("[data-composer]")
        box.wait_for()
        pick_group(page)
        sid = page.locator(".clue-row .clue-sid").first.inner_text()
        page.keyboard.press("Shift+A")
        expect(box).to_have_value(re.compile(re.escape(f"@agent:{sid}")))
        expect(page.locator(LEFTOVERS)).to_have_count(0)


def test_hover_links_a_row_and_its_ring(app: App) -> None:
    with opened(app) as page:
        pick_group(page)
        ids = data(page, "id")
        page.locator(".clue-row").nth(1).hover()
        hot = page.locator(f"[data-id={json.dumps(ids[1])}] .clue-ring")
        expect(hot).to_have_class(re.compile(r"\bhot\b"))
        ring = page.locator(f"[data-id={json.dumps(ids[0])}] .clue-ring")
        box = ring.bounding_box()
        page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        expect(page.locator(".clue-row").first).to_have_class(re.compile(r"\bhot\b"))


def test_a_touch_only_phone_shows_nothing(app: App) -> None:
    with opened(app, size=browser.PHONE) as page:
        page.locator(".graph-svg").focus()
        page.keyboard.press("f")
        # two frames: anything the key had started would be drawn by now
        page.evaluate(
            "() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))"
        )
        expect(page.locator(LEFTOVERS)).to_have_count(0)


_WHOLE_ROWS = """() => {
  const list = document.querySelector('.clue-list').getBoundingClientRect();
  return [...document.querySelectorAll('.clue-row')].filter((row) => {
    const box = row.getBoundingClientRect();
    return box.height > 0 && box.top >= list.top - 1 && box.bottom <= list.bottom + 1;
  }).length;
}"""


def test_a_phone_with_a_keyboard_lists_several_agents_at_the_bottom(app: App) -> None:
    with opened(app, size={**browser.PHONE, "has_touch": False}) as page:
        pick_group(page)
        strip = page.locator(".clue-brief[data-phone]")
        expect(strip).to_be_visible()
        assert page.evaluate(_WHOLE_ROWS) >= 3
