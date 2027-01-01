"""The home registry: floors, rooms and devices with their positions, from <data>/home/home.yaml.

The real file describes the owner's actual house, so it lives in the data dir (Unraid appdata),
never in this public repo. `ensure_home` seeds it from the bundled example on first start.
"""

from __future__ import annotations

import shutil
from pathlib import Path
from typing import Literal

import yaml
from pydantic import BaseModel, Field, ValidationError, model_validator

EXAMPLE = Path(__file__).resolve().parent / "example" / "home.yaml"
DeviceType = Literal["light", "switch", "sensor", "binary_sensor", "camera"]
ON_WALL = 0.3  # metres an opening may be off its wall; the app snaps it on


class Floor(BaseModel):
    id: str
    name: str
    elevation: float = 0
    height: float = 2.5


class Room(BaseModel):
    id: str
    name: str  # "" = no label (half of an L-shaped room, stairs)
    floor: str
    rect: tuple[float, float, float, float]  # x0, z0, x1, z1 (metres)
    outdoor: bool = False  # deck, porch: a floor with no walls of its own


class Opening(BaseModel):
    """A gap in a wall. Light spills through doors, openings and railings into the next room."""

    # opening = no wall there at all (open plan); railing = the same with a low rail; slider = glass door outside
    type: Literal["door", "window", "opening", "railing", "slider"]
    floor: str
    at: tuple[float, float]  # x, z of its middle, on a wall
    width: float = Field(default=0.9, gt=0)


class Furniture(BaseModel):
    """A few blocks that make a room recognisable; not meant to be exact."""

    kind: Literal["sofa", "chair", "bed", "table", "counter", "tv", "stairs", "car", "block"] = "block"
    room: str
    rect: tuple[float, float, float, float]  # x0, z0, x1, z1 (metres)
    height: float | None = Field(default=None, gt=0)  # None = usual for the kind
    facing: Literal["n", "e", "s", "w"] = "s"  # the way you look sitting on it; stairs: the way up


class Device(BaseModel):
    entity_id: str = Field(pattern=r"^[a-z_]+\.[a-z0-9_]+$")
    label: str
    type: DeviceType
    room: str
    position: tuple[float, float, float]  # x, y (up), z
    # Lights only. `fixtures` is for a wall switch: position is the switch, fixtures are its bulbs.
    fixtures: list[tuple[float, float, float]] = []
    reach: float | None = Field(default=None, gt=0)  # how far it lights the floor, metres; None = guess from height
    beam: float | None = Field(default=None, ge=10, le=170)  # cone angle in degrees for downlights; None = all round
    # Cameras only: a point it looks at, and how wide it sees. `reach` is how far it sees usefully.
    aim: tuple[float, float, float] | None = None
    fov: float = Field(default=90, ge=10, le=360)

    @property
    def domain(self) -> str:
        return self.entity_id.split(".", 1)[0]


def _on_wall(room: Room, at: tuple[float, float]) -> bool:
    x, z = at
    x0, z0, x1, z1 = room.rect
    along_x = x0 <= x <= x1 and min(abs(z - z0), abs(z - z1)) <= ON_WALL
    along_z = z0 <= z <= z1 and min(abs(x - x0), abs(x - x1)) <= ON_WALL
    return along_x or along_z


class Home(BaseModel):
    name: str = "Home"
    model: str | None = None  # .glb next to home.yaml
    floors: list[Floor]
    rooms: list[Room] = []
    openings: list[Opening] = []
    furniture: list[Furniture] = []
    devices: list[Device] = []

    @model_validator(mode="after")
    def _check_refs(self) -> Home:
        problems = []
        for kind, items in (("floor", self.floors), ("room", self.rooms)):
            seen = set()
            for item in items:
                if item.id in seen:
                    problems.append(f"{kind} id {item.id!r} is used twice")
                seen.add(item.id)
        floors = {f.id for f in self.floors}
        rooms = {r.id for r in self.rooms}
        problems += [f"room {r.id!r} is on floor {r.floor!r}, which isn't in floors" for r in self.rooms if r.floor not in floors]
        problems += [
            f"device {d.entity_id} is in room {d.room!r}, which isn't in rooms" for d in self.devices if d.room not in rooms
        ]
        problems += [f"{f.kind} is in room {f.room!r}, which isn't in rooms" for f in self.furniture if f.room not in rooms]
        for o in self.openings:
            if o.floor not in floors:
                problems.append(f"{o.type} at {list(o.at)} is on floor {o.floor!r}, which isn't in floors")
            elif not any(_on_wall(r, o.at) for r in self.rooms if r.floor == o.floor and not r.outdoor):
                problems.append(f"{o.type} at {list(o.at)} isn't on a wall of any room on floor {o.floor!r}")
        entities = [d.entity_id for d in self.devices]
        problems += [f"device {e} is listed twice" for e in sorted({e for e in entities if entities.count(e) > 1})]
        if problems:
            raise ValueError("; ".join(problems))
        return self

    def device(self, entity_id: str) -> Device | None:
        return next((d for d in self.devices if d.entity_id == entity_id), None)


class HomeError(Exception):
    """home.yaml is missing or wrong; the message is shown to the owner as-is."""


def ensure_home(home_dir: Path) -> Path:
    """Return home.yaml's path, copying the example there first if there's none yet."""
    path = home_dir / "home.yaml"
    if not path.exists():
        home_dir.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(EXAMPLE, path)
    return path


def load_home(path: Path) -> Home:
    try:
        raw = yaml.safe_load(path.read_text("utf-8"))
    except OSError as exc:
        raise HomeError(f"Can't read {path.name}: {exc.strerror or exc}")
    except yaml.YAMLError as exc:
        raise HomeError(f"{path.name} isn't valid YAML: {exc}")
    try:
        return Home.model_validate(raw or {})
    except ValidationError as exc:
        lines = []
        for err in exc.errors():
            where = ".".join(str(p) for p in err["loc"])
            lines.append(f"{where}: {err['msg']}" if where else err["msg"].removeprefix("Value error, "))
        raise HomeError(f"{path.name} has problems: " + "; ".join(lines))


def safe_file(home_dir: Path, rel: str) -> Path:
    """A file inside home_dir (for the .glb model); nothing outside it."""
    target = (home_dir / rel).resolve()
    if not target.is_relative_to(home_dir.resolve()) or not target.is_file():
        raise HomeError("No such file in the home folder.")
    return target
