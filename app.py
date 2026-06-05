from __future__ import annotations

import argparse
import io
import math
from pathlib import Path
from typing import Any

import yaml
from flask import Flask, jsonify, render_template, request, send_file
from PIL import Image


BASE_DIR = Path(__file__).resolve().parent
MAPS_DIR = BASE_DIR / "maps"
OUTPUTS_DIR = BASE_DIR / "outputs"
STATIC_DIR = BASE_DIR / "static"
TEMPLATES_DIR = BASE_DIR / "templates"

app = Flask(__name__, static_folder=str(STATIC_DIR), template_folder=str(TEMPLATES_DIR))


def _safe_map_name(name: str) -> str:
    path = (MAPS_DIR / name).resolve()
    if MAPS_DIR.resolve() not in path.parents and path != MAPS_DIR.resolve():
        raise ValueError("Map path must stay inside maps/")
    if path.suffix != ".yaml":
        raise ValueError("Map file must be a .yaml file")
    if not path.exists():
        raise ValueError(f"Map file not found: {name}")
    return path.name


def _load_yaml(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as stream:
        return yaml.safe_load(stream) or {}


def _map_yaml_path(map_name: str) -> Path:
    return MAPS_DIR / _safe_map_name(map_name)


def _image_path(map_yaml: dict[str, Any], map_yaml_path: Path) -> Path:
    image_value = map_yaml.get("image")
    if not image_value:
        raise ValueError("Map YAML is missing the image field")
    image_path = (map_yaml_path.parent / str(image_value)).resolve()
    if not image_path.exists():
        raise ValueError(f"Map image not found: {image_path}")
    return image_path


def _load_map_info(map_name: str) -> dict[str, Any]:
    map_yaml_path = _map_yaml_path(map_name)
    map_yaml = _load_yaml(map_yaml_path)
    image_path = _image_path(map_yaml, map_yaml_path)
    with Image.open(image_path) as image:
        width, height = image.size

    origin = map_yaml.get("origin") or [0.0, 0.0, 0.0]
    if len(origin) < 3:
        origin = [origin[0], origin[1], 0.0]

    return {
        "map_name": map_yaml_path.name,
        "image_name": image_path.name,
        "resolution": float(map_yaml.get("resolution", 1.0)),
        "origin": [float(origin[0]), float(origin[1]), float(origin[2])],
        "width": width,
        "height": height,
    }


def _rooms_to_display(rooms_yaml: dict[str, Any], map_info: dict[str, Any]) -> list[dict[str, Any]]:
    rooms = []
    for name, room in sorted((rooms_yaml.get("rooms") or {}).items()):
        polygon = room.get("polygon") or []
        rooms.append(
            {
                "name": name,
                "polygon": [_map_to_pixel(point, map_info) for point in polygon],
                "navigate_pose": (
                    _pose_to_display(room.get("navigate_pose"), map_info)
                    if room.get("navigate_pose")
                    else None
                ),
            }
        )
    return rooms


def _pose_to_display(pose: dict[str, Any], map_info: dict[str, Any]) -> dict[str, Any]:
    pixel = _map_to_pixel([float(pose.get("x", 0.0)), float(pose.get("y", 0.0))], map_info)
    return {"x": pixel["x"], "y": pixel["y"], "yaw": float(pose.get("yaw", 0.0))}


def _map_to_pixel(point: list[float] | tuple[float, ...], info: dict[str, Any]) -> dict[str, float]:
    origin_x, origin_y, yaw = info["origin"]
    resolution = info["resolution"]
    dx = float(point[0]) - origin_x
    dy = float(point[1]) - origin_y

    cos_yaw = math.cos(-yaw)
    sin_yaw = math.sin(-yaw)
    local_x = cos_yaw * dx - sin_yaw * dy
    local_y = sin_yaw * dx + cos_yaw * dy

    return {
        "x": local_x / resolution - 0.5,
        "y": info["height"] - (local_y / resolution) - 0.5,
    }


def _pixel_to_map(point: dict[str, Any], info: dict[str, Any]) -> list[float]:
    resolution = info["resolution"]
    origin_x, origin_y, yaw = info["origin"]
    local_x = (float(point["x"]) + 0.5) * resolution
    local_y = (info["height"] - float(point["y"]) - 0.5) * resolution

    cos_yaw = math.cos(yaw)
    sin_yaw = math.sin(yaw)
    map_x = origin_x + cos_yaw * local_x - sin_yaw * local_y
    map_y = origin_y + sin_yaw * local_x + cos_yaw * local_y
    return [round(map_x, 3), round(map_y, 3)]


def _rooms_from_display(payload: dict[str, Any], map_info: dict[str, Any]) -> dict[str, Any]:
    rooms: dict[str, Any] = {}
    for room in payload.get("rooms", []):
        name = str(room.get("name", "")).strip()
        polygon = room.get("polygon") or []
        if not name or len(polygon) < 3:
            continue

        entry: dict[str, Any] = {
            "polygon": [_pixel_to_map(point, map_info) for point in polygon],
        }

        navigate_pose = room.get("navigate_pose")
        if navigate_pose:
            x, y = _pixel_to_map(navigate_pose, map_info)
            entry["navigate_pose"] = {
                "x": x,
                "y": y,
                "yaw": round(float(navigate_pose.get("yaw", 0.0)), 3),
            }

        rooms[name] = entry

    return {
        "frame_id": "map",
        "base_frame": "base_link",
        "rooms": rooms,
    }


@app.get("/")
def index():
    return render_template("index.html")


@app.get("/api/maps")
def list_maps():
    maps = sorted(path.name for path in MAPS_DIR.glob("*.yaml"))
    return jsonify({"maps": maps})


@app.get("/api/map/<map_name>")
def get_map(map_name: str):
    info = _load_map_info(map_name)
    rooms_path = OUTPUTS_DIR / f"{Path(info['map_name']).stem}.rooms.yaml"
    rooms_yaml = _load_yaml(rooms_path) if rooms_path.exists() else {"rooms": {}}
    return jsonify(
        {
            **info,
            "image_url": f"/api/map/{info['map_name']}/image",
            "rooms": _rooms_to_display(rooms_yaml, info),
        }
    )


@app.get("/api/map/<map_name>/image")
def get_map_image(map_name: str):
    map_yaml_path = _map_yaml_path(map_name)
    map_yaml = _load_yaml(map_yaml_path)
    image_path = _image_path(map_yaml, map_yaml_path)

    buffer = io.BytesIO()
    with Image.open(image_path) as image:
        image.convert("L").save(buffer, format="PNG")
    buffer.seek(0)
    return send_file(buffer, mimetype="image/png")


@app.post("/api/map/<map_name>/rooms")
def save_rooms(map_name: str):
    info = _load_map_info(map_name)
    rooms_yaml = _rooms_from_display(request.json or {}, info)
    output_path = OUTPUTS_DIR / f"{Path(info['map_name']).stem}.rooms.yaml"
    yaml_text = yaml.safe_dump(rooms_yaml, sort_keys=False)
    if request.args.get("dry_run") != "1":
        OUTPUTS_DIR.mkdir(parents=True, exist_ok=True)
        with output_path.open("w", encoding="utf-8") as stream:
            stream.write(yaml_text)
    return jsonify({"path": str(output_path), "yaml": yaml_text})


def main() -> None:
    parser = argparse.ArgumentParser(description="Annotate ROS occupancy grid maps.")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", default=8501, type=int)
    args = parser.parse_args()
    app.run(host=args.host, port=args.port, debug=True)


if __name__ == "__main__":
    main()
