"""What the plugin adds to a booted base: one bundle of browser files and no route."""

from __future__ import annotations

from pathlib import Path

from agentctl_core.testing.plugins import contract

from test_boot import booted

ROOT = Path(__file__).resolve().parent.parent


def test_the_plugin_check_finds_nothing_wrong():
    assert contract(ROOT) == []


def test_it_adds_one_bundle_of_browser_files():
    found = booted()
    report = {entry.id: entry for entry in found.report}
    assert report["graph-clues"].status == "ok", report["graph-clues"].reason
    bundles = [one for one in found.points.items("core.assets") if one.owner == "graph-clues"]
    assert len(bundles) == 1
    bundle = bundles[0]
    assert bundle.surface == "app"
    assert bundle.entries == ("index.js",)
    assert bundle.css == ("clues.css",)
    for name in (*bundle.entries, *bundle.css):
        assert (Path(bundle.directory) / name).is_file()


def test_it_adds_no_route():
    routes = booted().points.items("core.routes")
    assert not [route for route in routes if route.path.startswith("/api/x/graph-clues/")]


def test_it_has_no_setting_the_web_could_change():
    schemas = booted().points.items("core.settings")
    assert not [schema for schema in schemas if schema.owner == "graph-clues"]
