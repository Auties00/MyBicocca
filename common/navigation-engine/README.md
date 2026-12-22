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
  - `wifi`: floor odds from a Wi-Fi scan, by the nearest reference scans of known floor. They
    reweigh particles by floor only; in U14 the beacons already settle the floor, so the gain
    is for floors or buildings the beacons do not cover;
  - `floors`: floor changes from the barometer. A change counts when the height leaves one level
    and settles on another, standing still (a lift) or walking on (stairs), and only moves
    particles that are near stairs or a lift;
- `format/` reads and writes the navigation data file: the campus in sections per building and
  layer (geometry, room names, beacon references for now), each with a version and a CRC-32, so a
  client can fetch the index and then one section. `to_text` and `from_text` convert it to JSON
  and back without loss. A section's payload is compact JSON until the encoding is chosen by
  measuring, as the specification leaves it open.
- `routing/` finds routes between rooms or points across floors: A* on the floor grids, rooms
  crossed only to reach one, stairs and lifts joining only the floors they are drawn on, a
  step-free mode by lift, paths smoothed to straight lines, and language-neutral steps (walk,
  turn, stairs, lift, arrive). Lift shafts drawn walled in are entered from corridor cells within
  1 m, and stair cells within 2.5 m of a lift count as its landing. A climb adds no length yet:
  a flight is treated as a shaft.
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

`--data <file> --building U14` takes the beacons and grids from a data file instead of
`--venue`, `--layout` and `--walkable`, and replays identically.

`navigation-data` builds, dumps, packs and checks data files (also local only, never shipped):

```sh
cargo run --release -p navigation-replay --bin navigation-data -- build --venue <venue dir> \
    --layout L2 --walkable <walkable.json> --plans <plans dir> --building U14 --out u14.navdata
cargo run --release -p navigation-replay --bin navigation-data -- check u14.navdata
```

`navigation-data route <file> --building U14 --from 2001 --to 1:25,7 [--step-free 1]` prints a
route; a place is a room code or `<floor>:<x>,<y>`.

A data file built with beacon positions stays out of this repository like the venue files.

`--keep-every 2` or `3` drops beacons to simulate 8 m or 12 m spacing from a 4 m layout.

`--walkable` takes polygons under `areas` or floor grids under `grids`. `--storey` sets the assumed
storey height in metres (default 4.9, measured in U14).

Not in this version yet: phone taken out of or put in a pocket, compass hints, Wi-Fi, iOS and web
bindings.
