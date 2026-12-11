# Navigation engine

The indoor positioning core shared by every client, as the final specification describes it. This is
the first proof of concept: Bluetooth beacons, steps and walking direction, on one floor.

- `core/` turns raw sensor rows into a position:
  - `signal`: step detection, yaw (from the platform's game rotation vector, or the gyro), and 1 s
    beacon windows;
  - `filter`: the particle filter. Steps move the particles, the walkable areas hold them in, and
    beacon windows weigh them, including beacons that should be heard but are not. It also learns
    the phone's signal offset and redraws particles from the beacons when the fit gets poor.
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

Not in this version yet: floor changes from the barometer, phone taken out of or put in a pocket,
compass hints, Wi-Fi, the client bindings.
