# ROS Map Annotator

![ROS Map Annotator screenshot](assets/ros-map-annotator-screenshot.png)

ROS Map Annotator is a small browser-based tool for drawing room boundaries on a saved ROS 2 occupancy map.

I created this while learning robotics so I could annotate my own ROS 2 maps, label rooms, and feed those room boundaries back into my robot. The output is a `rooms.yaml` file containing map-frame polygons and optional navigation poses.

This project is part of my robotics learning journey. You can follow along on my YouTube channel: [Half Done Side Quests](https://www.youtube.com/@HalfDoneSideQuests).

## What It Does

The app loads a ROS 2 map pair created by `nav2_map_server map_saver_cli`:

```text
maps/house.yaml
maps/house.pgm
```

It then lets you:

- draw named room polygons on top of the map
- optionally place a navigation pose for each room
- export a robot-friendly `rooms.yaml`

The exported YAML looks like this:

```yaml
frame_id: map
base_frame: base_link
rooms:
  kitchen:
    polygon:
      - [1.23, 0.45]
      - [2.34, 0.47]
      - [2.20, 1.18]
    navigate_pose:
      x: 1.80
      y: 0.90
      yaw: 0.0
```

## Run The Annotator

Clone the repo, copy your saved ROS map into `maps/`, then run:

```bash
make deps
make run
```

Open:

```text
http://127.0.0.1:8501
```

If dependencies are already installed, `make run` starts the app without reinstalling packages.

Override the port if needed:

```bash
make run APP_PORT=8600
```

## Annotate A Map

1. Select a map from the dropdown.
2. Click **New Room**.
3. Enter a room name.
4. Click room corners on the map in order.
5. Click **Finish Polygon**.
6. Optionally enter a yaw and click **Set Nav Pose**, then click the desired room goal.
7. Click **Save YAML**.

Saved annotations are written to:

```text
outputs/house.rooms.yaml
```

## Export A Map From ROS 2

On my robot repo, I use this Makefile target:

```bash
make save-map
```

That activates SLAM Toolbox if needed, waits for `/map`, then saves:

```text
maps/house.yaml
maps/house.pgm
```

The underlying ROS 2 command is:

```bash
ros2 run nav2_map_server map_saver_cli -t /map -f maps/house
```

You can override the saved map name in my robot repo with:

```bash
make save-map MAP_NAME=downstairs
```

Then copy the generated `.yaml` and `.pgm` files from the robot into this annotator's `maps/` directory.

## Load The Annotation Back Into The Robot

After saving annotations in this app, copy the generated room file back to the robot.

For my robot repo, the destination is:

```text
~/robotics/src/senses/config/rooms.yaml
```

Then rebuild or source the robot workspace as needed. To publish the room overlays for Foxglove, my robot repo has:

```bash
make publish-room-markers
```

That publishes:

```text
/visualization_marker_array
```

with type:

```text
visualization_msgs/msg/MarkerArray
```

In Foxglove, add a 3D panel and enable `/visualization_marker_array` to see the room boundaries and labels over the map.

![Room markers shown in Foxglove](assets/foxglove-room-markers-screenshot.png)

## Coordinate Conversion

ROS occupancy maps store geometry in the map YAML:

- `resolution`
- `origin`
- image filename

The PGM image is displayed from the top-left, while ROS map coordinates use the map frame from the origin. This app converts clicked pixels back into ROS `map` frame metres so the exported polygons can be used directly by a robot.

## Make Targets

```bash
make deps
make run
make clean
```
