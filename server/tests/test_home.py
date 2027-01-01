from pathlib import Path

import pytest

from housewatcher.home import EXAMPLE, HomeError, ensure_home, load_home, safe_file


def test_example_home_is_valid():
    home = load_home(EXAMPLE)
    assert home.floors and home.rooms and home.devices
    assert home.device("light.living_room_lamp").domain == "light"


def test_ensure_home_seeds_once(tmp_path: Path):
    path = ensure_home(tmp_path / "home")
    assert path.read_text("utf-8") == EXAMPLE.read_text("utf-8")
    path.write_text("name: Mine\nfloors: [{id: '1', name: G}]\n", "utf-8")
    ensure_home(tmp_path / "home")
    assert load_home(path).name == "Mine"


@pytest.mark.parametrize(
    ("yaml_text", "expect"),
    [
        ("floors: [", "isn't valid YAML"),
        ("name: x\n", "floors"),
        ("floors: [{id: '1', name: G}]\nrooms: [{id: a, name: A, floor: '2', rect: [0, 0, 1, 1]}]\n", "floor '2'"),
        (
            "floors: [{id: '1', name: G}]\nrooms: [{id: a, name: A, floor: '1', rect: [0, 0, 1, 1]}]\n"
            "devices: [{entity_id: light.x, label: X, type: light, room: b, position: [0, 0, 0]}]\n",
            "room 'b'",
        ),
        (
            "floors: [{id: '1', name: G}]\nrooms: [{id: a, name: A, floor: '1', rect: [0, 0, 1, 1]}]\n"
            "devices: [{entity_id: Light X, label: X, type: light, room: a, position: [0, 0, 0]}]\n",
            "entity_id",
        ),
        (
            "floors: [{id: '1', name: G}]\nrooms: [{id: a, name: A, floor: '1', rect: [0, 0, 4, 4]}]\n"
            "openings: [{type: door, floor: '1', at: [2, 2]}]\n",
            "isn't on a wall",
        ),
        (
            "floors: [{id: '1', name: G}]\nrooms: [{id: a, name: A, floor: '1', rect: [0, 0, 4, 4]}]\n"
            "furniture: [{kind: sofa, room: b, rect: [0, 0, 1, 1]}]\n",
            "sofa is in room 'b'",
        ),
    ],
)
def test_bad_home_explains_itself(tmp_path: Path, yaml_text: str, expect: str):
    path = tmp_path / "home.yaml"
    path.write_text(yaml_text, "utf-8")
    with pytest.raises(HomeError, match=expect):
        load_home(path)


def test_safe_file_stays_in_home(tmp_path: Path):
    (tmp_path / "home").mkdir()
    (tmp_path / "home" / "house.glb").write_bytes(b"glb")
    (tmp_path / "secret.txt").write_text("no", "utf-8")
    assert safe_file(tmp_path / "home", "house.glb").name == "house.glb"
    with pytest.raises(HomeError):
        safe_file(tmp_path / "home", "../secret.txt")
