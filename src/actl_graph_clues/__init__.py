"""Hint letters on the graph: pick a group, then an agent, from the keyboard."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from agentctl_core.kernel.contrib import AssetBundle

STATIC = Path(__file__).resolve().parent / "static"


class Contributor:
    id = "graph-clues"
    owner = "graph-clues"
    requires: tuple[str, ...] = ()
    optional: tuple[str, ...] = ()

    def register(self, api: Any) -> None:
        """The browser code of the hint letters; the server has no part in them."""
        api.points.contribute(
            "core.assets",
            AssetBundle(
                self.owner,
                str(STATIC),
                entries=("index.js",),
                surface="app",
                css=("clues.css",),
            ),
        )


contributor = Contributor()
