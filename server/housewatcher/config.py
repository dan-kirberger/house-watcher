"""HW_* environment settings (see .env.example). Read in `load()`, never at import, so tests can
build an app with their own Settings."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

SERVER_ROOT = Path(__file__).resolve().parent.parent  # server/
REPO_ROOT = SERVER_ROOT.parent


@dataclass(frozen=True)
class Settings:
    data_dir: Path  # app state; the house itself lives in data_dir/home (home.yaml, model .glb)
    web_dist: Path  # built UI (web/dist); missing = API only
    hass_url: str  # Home Assistant base URL, e.g. http://192.168.1.10:8123; "" = mock devices
    hass_token: str  # HA long-lived access token
    version: str
    commit: str
    home_poll: float = 1.0  # seconds between checks of home.yaml (and the model) for edits; 0 = off

    @property
    def home_dir(self) -> Path:
        return self.data_dir / "home"


def load() -> Settings:
    env = os.environ
    return Settings(
        data_dir=Path(env.get("HW_DATA_DIR") or REPO_ROOT / "data").resolve(),
        web_dist=Path(env.get("HW_WEB_DIST") or REPO_ROOT / "web" / "dist").resolve(),
        hass_url=(env.get("HW_HASS_URL") or "").rstrip("/"),
        hass_token=env.get("HW_HASS_TOKEN") or "",
        version=env.get("HW_VERSION") or "dev",
        commit=env.get("HW_COMMIT") or "",
        home_poll=float(env.get("HW_HOME_POLL") or 1.0),
    )
