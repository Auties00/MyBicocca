# Navigation engine

The indoor positioning core shared by every client, as the final specification describes it. This is
the first proof of concept: Bluetooth beacons, steps, walking direction, walls and floor changes.

- `core/` turns raw sensor rows into a position:
  - `signal`: step detection, yaw (from the platform's game rotation vector, or the gyro), and 1 s
    beacon windows;
  - `filter`: the particle filter. Steps move the particles, the walkable areas hold them in, and
    beacon windows weigh them, including beacons that should be heard but are not. It also learns
    the phone's signal offset and redraws particles from the beacons when the fit gets poor;
  - `grid`: a floor as 10 cm cells (corridor, room, stairs, lift, blocked). Particles cannot cross
    walls, and stepping into a room costs a little;
  - `floors`: floor changes from the barometer. A change counts when the height leaves one level
    and settles on another, standing still (a lift) or walking on (stairs), and only moves
    particles that are near stairs or a lift;
- `ffi/` is the JNI bridge for Android clients.
- `replay/` runs recorded Lab sessions through the engine and writes `est.csv` per session. It is
  a local development tool, not shipped.

Determinism: maths goes through `libm`, randomness through one seeded ChaCha generator, and maps are
ordered, so a recording replays identically.

## Running a replay

Recordings and venue files never enter this repository; pass their paths.

```sh
cargo run --release -p navigation-replay -- --venue <venue dir> --layout L1 \
    --walkable <walkable.json> --sessions <sessions dir> --out <out dir> [--keep-every 2] [--seed 1]
```

`--keep-every 2` or `3` drops beacons to simulate 8 m or 12 m spacing from a 4 m layout.

`--walkable` takes polygons under `areas` or floor grids under `grids`. `--storey` sets the assumed
storey height in metres (default 4.9, measured in U14).

Not in this version yet: phone taken out of or put in a pocket, compass hints, Wi-Fi, iOS and web
bindings.
