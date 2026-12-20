from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from housewatcher.config import Settings
from housewatcher.main import create_app


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return Settings(
        data_dir=tmp_path / "data",
        web_dist=tmp_path / "dist",
        hass_url="",
        hass_token="",
        version="test",
        commit="abc1234def",
        home_poll=0.05,
    )


@pytest.fixture
def client(settings: Settings):
    with TestClient(create_app(settings)) as c:
        yield c
