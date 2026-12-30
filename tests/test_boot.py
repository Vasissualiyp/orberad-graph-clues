"""The base boots with the plugin and reports it healthy."""

from __future__ import annotations

from agentctl_core import builtin
from agentctl_core.kernel.boot import boot
from agentctl_core.kernel.config import Config
from agentctl_core.kernel.paths import Paths

from actl_graph_clues import contributor


def booted():
    config = Config({})
    found = builtin.contributors(config=config, env={}, backend="fixture", extra=[contributor])
    return boot(found, paths=Paths.from_env(), config=config)


def test_the_base_starts_with_it():
    report = {entry.id: entry for entry in booted().report}
    assert report["graph-clues"].status == "ok", report["graph-clues"].reason
