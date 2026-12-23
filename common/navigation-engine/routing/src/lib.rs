//! Routes between places in a building, across floors, on the walkable grids of the data file.
//!
//! The search is A* over the 10 cm cells of every floor. Walking through a room costs more than a
//! corridor, so routes stay in corridors unless they start or end in a room. A stair cell leads to
//! the stair cell at the same spot one floor up or down, a lift cell to the lift cell, so each
//! staircase and lift only joins the floors it is drawn on. Costs are integers and ties break on
//! the cell number, so a route is the same on every platform.
//!
//! The result is a path per floor, smoothed to straight lines where nothing blocks them, and
//! language-neutral steps that each client turns into words.

use std::cmp::Reverse;
use std::collections::{BTreeMap, BinaryHeap};

use navigation_core::{CellClass, FloorGrid};
use navigation_format::Building;

/// Cost of one cell straight and diagonally, in centimetres of corridor at 10 cm cells.
const STRAIGHT: u32 = 10;
const DIAGONAL: u32 = 14;

#[derive(Clone, Debug)]
pub struct RouteConfig {
    /// A room cell costs this many corridor cells: rooms are crossed only to reach one.
    pub room_factor: u32,
    /// One floor by stairs, in centimetres of corridor.
    pub stairs_per_floor: u32,
    /// One floor by lift, in centimetres of corridor, waiting included.
    pub lift_per_floor: u32,
}

impl Default for RouteConfig {
    fn default() -> Self {
        RouteConfig {
            room_factor: 4,
            stairs_per_floor: 1200,
            lift_per_floor: 1800,
        }
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub struct RouteOptions {
    /// No stairs: lifts only.
    pub step_free: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Place {
    Room(String),
    Point { floor: i32, x: f64, y: f64 },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Turn {
    SlightLeft,
    Left,
    SharpLeft,
    SlightRight,
    Right,
    SharpRight,
}

/// One instruction, for the client to put into words.
#[derive(Clone, Debug, PartialEq)]
pub enum Step {
    Walk {
        metres: u32,
    },
    Turn(Turn),
    /// Positive floors are up.
    Stairs {
        floors: i32,
    },
    Lift {
        to_floor: i32,
    },
    Arrive {
        room: Option<String>,
    },
}

/// The part of a route on one floor.
#[derive(Clone, Debug, PartialEq)]
pub struct Leg {
    pub floor: i32,
    pub points: Vec<(f64, f64)>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Route {
    pub legs: Vec<Leg>,
    /// Walking distance, metres; floor changes add none.
    pub length_m: f64,
    pub steps: Vec<Step>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum RouteError {
    NoGeometry,
    UnknownRoom(String),
    UnknownFloor(i32),
    NotWalkable(Place),
    NoRoute,
    Grid(String),
}

impl core::fmt::Display for RouteError {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        match self {
            RouteError::NoGeometry => write!(f, "the building has no geometry"),
            RouteError::UnknownRoom(c) => write!(f, "no room {c}"),
            RouteError::UnknownFloor(n) => write!(f, "no floor {n}"),
            RouteError::NotWalkable(p) => write!(f, "nothing walkable near {p:?}"),
            RouteError::NoRoute => write!(f, "no route joins the two places"),
            RouteError::Grid(e) => write!(f, "{e}"),
        }
    }
}

impl std::error::Error for RouteError {}

struct Floor {
    floor: i32,
    grid: FloorGrid,
    /// The node number of this floor's first cell.
    base: usize,
    /// Plans draw lift shafts walled in, without their doors: corridor cells this close to a lift
    /// lead into it, with the cost of the gap.
    lift_doors: BTreeMap<usize, Vec<(usize, u32)>>,
    /// Stair cells this close to a lift are its landing, which a step-free route may cross:
    /// plans mark a lift's landing inside a stairwell as stairs.
    landing: Vec<bool>,
}

/// How far around a lift stair cells count as its flat landing, metres.
const LANDING_M: f64 = 2.5;

fn landing(grid: &FloorGrid) -> Vec<bool> {
    let (w, h) = grid.dims();
    let reach = (LANDING_M / grid.cell_size()).round() as u32;
    let mut d = vec![u32::MAX; w * h];
    let mut frontier: Vec<usize> = (0..w * h)
        .filter(|&k| grid.class_of(k) == CellClass::Lift)
        .collect();
    for &k in &frontier {
        d[k] = 0;
    }
    for step in 1..=reach {
        let mut next = vec![];
        for k in frontier {
            let (i, j) = (k % w, k / w);
            for (ok, n) in [
                (i > 0, k.wrapping_sub(1)),
                (i + 1 < w, k + 1),
                (j > 0, k.wrapping_sub(w)),
                (j + 1 < h, k + w),
            ] {
                if ok && d[n] == u32::MAX && grid.class_of(n) == CellClass::Stairs {
                    d[n] = step;
                    next.push(n);
                }
            }
        }
        frontier = next;
    }
    d.into_iter().map(|v| v != u32::MAX && v > 0).collect()
}

/// How far a corridor cell may be from a lift and still count as its door, metres.
const LIFT_DOOR_M: f64 = 1.0;

/// Corridor cells within [`LIFT_DOOR_M`] of a lift, both ways, by a search that crosses walls.
fn lift_doors(grid: &FloorGrid) -> BTreeMap<usize, Vec<(usize, u32)>> {
    let (w, h) = grid.dims();
    let reach = (LIFT_DOOR_M / grid.cell_size()).round() as u32;
    let mut out: BTreeMap<usize, Vec<(usize, u32)>> = BTreeMap::new();
    let mut seen = BTreeMap::new();
    let mut frontier: Vec<(usize, usize)> = (0..w * h)
        .filter(|&k| grid.class_of(k) == CellClass::Lift)
        .map(|k| (k, k))
        .collect();
    for (k, _) in &frontier {
        seen.insert(*k, 0u32);
    }
    for d in 1..=reach {
        let mut next = vec![];
        for (k, lift) in frontier {
            let (i, j) = (k % w, k / w);
            let mut near = vec![];
            if i > 0 {
                near.push(k - 1);
            }
            if i + 1 < w {
                near.push(k + 1);
            }
            if j > 0 {
                near.push(k - w);
            }
            if j + 1 < h {
                near.push(k + w);
            }
            for n in near {
                if seen.contains_key(&n) {
                    continue;
                }
                seen.insert(n, d);
                if grid.class_of(n) == CellClass::Corridor {
                    let cost = d * STRAIGHT;
                    out.entry(n).or_default().push((lift, cost));
                    out.entry(lift).or_default().push((n, cost));
                }
                next.push((n, lift));
            }
        }
        frontier = next;
    }
    out
}

pub struct Router {
    floors: Vec<Floor>,
    rooms: BTreeMap<String, (i32, f64, f64)>,
    cfg: RouteConfig,
}

impl Router {
    pub fn new(building: &Building, cfg: RouteConfig) -> Result<Router, RouteError> {
        let geometry = building.geometry.as_ref().ok_or(RouteError::NoGeometry)?;
        let mut sources: Vec<_> = geometry.grids.iter().collect();
        sources.sort_by_key(|g| g.floor);
        let mut floors = vec![];
        let mut base = 0;
        for s in sources {
            let grid = FloorGrid::from_source(s).map_err(RouteError::Grid)?;
            let (w, h) = grid.dims();
            let lift_doors = lift_doors(&grid);
            let landing = landing(&grid);
            floors.push(Floor {
                floor: s.floor,
                grid,
                base,
                lift_doors,
                landing,
            });
            base += w * h;
        }
        let rooms = building
            .semantics
            .iter()
            .flat_map(|s| &s.rooms)
            .map(|r| (r.code.clone(), (r.floor, r.x, r.y)))
            .collect();
        Ok(Router { floors, rooms, cfg })
    }

    pub fn route(&self, from: &Place, to: &Place, opt: RouteOptions) -> Result<Route, RouteError> {
        let start = self.node_of(from, opt)?;
        let goal = self.node_of(to, opt)?;
        let cells = self.search(start, goal, opt)?;
        let (legs, by_lift) = self.legs(&cells);
        let length_m = legs.iter().map(|l| polyline_length(&l.points)).sum();
        let room = match to {
            Place::Room(c) => Some(c.clone()),
            Place::Point { .. } => None,
        };
        let steps = steps(&legs, &by_lift, room);
        Ok(Route {
            legs,
            length_m,
            steps,
        })
    }

    fn floor_index(&self, floor: i32) -> Option<usize> {
        self.floors.iter().position(|f| f.floor == floor)
    }

    fn split(&self, node: usize) -> (usize, usize) {
        let fi = self.floors.partition_point(|f| f.base <= node) - 1;
        (fi, node - self.floors[fi].base)
    }

    fn passable(&self, f: &Floor, k: usize, opt: RouteOptions) -> bool {
        match f.grid.class_of(k) {
            CellClass::Blocked => false,
            CellClass::Stairs => !opt.step_free || f.landing[k],
            _ => true,
        }
    }

    /// The walkable cell nearest a place, searched outwards in rings up to 3 m.
    fn node_of(&self, p: &Place, opt: RouteOptions) -> Result<usize, RouteError> {
        let (floor, x, y) = match p {
            Place::Room(code) => *self
                .rooms
                .get(code)
                .ok_or_else(|| RouteError::UnknownRoom(code.clone()))?,
            Place::Point { floor, x, y } => (*floor, *x, *y),
        };
        let fi = self
            .floor_index(floor)
            .ok_or(RouteError::UnknownFloor(floor))?;
        let f = &self.floors[fi];
        let cell = f.grid.cell_size();
        let (w, h) = f.grid.dims();
        let rings = (3.0 / cell) as i64;
        let mut best: Option<(f64, usize)> = None;
        for r in 0..=rings {
            for dj in -r..=r {
                for di in -r..=r {
                    if di.abs() != r && dj.abs() != r {
                        continue;
                    }
                    let (px, py) = (x + di as f64 * cell, y + dj as f64 * cell);
                    let Some(k) = f.grid.cell_at(px, py) else {
                        continue;
                    };
                    if k >= w * h || !self.passable(f, k, opt) {
                        continue;
                    }
                    let (cx, cy) = f.grid.centre_of(k);
                    let d = (cx - x) * (cx - x) + (cy - y) * (cy - y);
                    if best.is_none_or(|(bd, bk)| d < bd || (d == bd && k < bk)) {
                        best = Some((d, k));
                    }
                }
            }
            if let Some((_, k)) = best {
                return Ok(f.base + k);
            }
        }
        Err(RouteError::NotWalkable(p.clone()))
    }

    fn step_cost(&self, c: CellClass, diagonal: bool) -> u32 {
        let base = if diagonal { DIAGONAL } else { STRAIGHT };
        if c == CellClass::Room {
            base * self.cfg.room_factor
        } else {
            base
        }
    }

    fn heuristic(&self, a: usize, b: usize) -> u32 {
        let (fa, ka) = self.split(a);
        let (fb, kb) = self.split(b);
        let (xa, ya) = self.floors[fa].grid.centre_of(ka);
        let (xb, yb) = self.floors[fb].grid.centre_of(kb);
        let cell = self.floors[fa].grid.cell_size();
        let (dx, dy) = (((xa - xb) / cell).abs(), ((ya - yb) / cell).abs());
        let octile = STRAIGHT as f64 * dx.max(dy) + (DIAGONAL - STRAIGHT) as f64 * dx.min(dy);
        let floors = (self.floors[fa].floor - self.floors[fb].floor).unsigned_abs();
        octile as u32 + floors * self.cfg.stairs_per_floor.min(self.cfg.lift_per_floor)
    }

    /// Neighbours of a node with the cost of the move.
    fn neighbours(&self, node: usize, opt: RouteOptions, out: &mut Vec<(usize, u32)>) {
        out.clear();
        let (fi, k) = self.split(node);
        let f = &self.floors[fi];
        let (w, h) = f.grid.dims();
        let (i, j) = ((k % w) as i64, (k / w) as i64);
        let ok = |i: i64, j: i64| -> Option<usize> {
            if i < 0 || j < 0 || i >= w as i64 || j >= h as i64 {
                return None;
            }
            let k = j as usize * w + i as usize;
            self.passable(f, k, opt).then_some(k)
        };
        for (di, dj) in [(1, 0), (-1, 0), (0, 1), (0, -1)] {
            if let Some(n) = ok(i + di, j + dj) {
                out.push((f.base + n, self.step_cost(f.grid.class_of(n), false)));
            }
        }
        for (di, dj) in [(1, 1), (1, -1), (-1, 1), (-1, -1)] {
            // No cutting corners past a wall.
            if ok(i + di, j).is_none() || ok(i, j + dj).is_none() {
                continue;
            }
            if let Some(n) = ok(i + di, j + dj) {
                out.push((f.base + n, self.step_cost(f.grid.class_of(n), true)));
            }
        }
        for &(n, c) in f.lift_doors.get(&k).into_iter().flatten() {
            out.push((f.base + n, c));
        }
        let here = f.grid.class_of(k);
        if !here.is_connector() {
            return;
        }
        let (x, y) = f.grid.centre_of(k);
        for dfi in [fi.wrapping_sub(1), fi + 1] {
            let Some(g) = self.floors.get(dfi) else {
                continue;
            };
            if (g.floor - f.floor).abs() != 1 {
                continue;
            }
            let Some(n) = g.grid.cell_at(x, y) else {
                continue;
            };
            // Floor to floor only by lift when step-free, even from a landing.
            if g.grid.class_of(n) != here || (opt.step_free && here == CellClass::Stairs) {
                continue;
            }
            let cost = if here == CellClass::Lift {
                self.cfg.lift_per_floor
            } else {
                self.cfg.stairs_per_floor
            };
            out.push((g.base + n, cost));
        }
    }

    fn search(
        &self,
        start: usize,
        goal: usize,
        opt: RouteOptions,
    ) -> Result<Vec<usize>, RouteError> {
        let total = self.floors.last().map_or(0, |f| {
            let (w, h) = f.grid.dims();
            f.base + w * h
        });
        let mut g = vec![u32::MAX; total];
        let mut parent = vec![u32::MAX; total];
        let mut open = BinaryHeap::new();
        g[start] = 0;
        open.push(Reverse((self.heuristic(start, goal), start)));
        let mut nb = Vec::with_capacity(10);
        while let Some(Reverse((_, node))) = open.pop() {
            if node == goal {
                let mut path = vec![goal];
                let mut n = goal;
                while n != start {
                    n = parent[n] as usize;
                    path.push(n);
                }
                path.reverse();
                return Ok(path);
            }
            let gn = g[node];
            self.neighbours(node, opt, &mut nb);
            for &(m, c) in &nb {
                let gm = gn.saturating_add(c);
                if gm < g[m] {
                    g[m] = gm;
                    parent[m] = node as u32;
                    open.push(Reverse((gm.saturating_add(self.heuristic(m, goal)), m)));
                }
            }
        }
        Err(RouteError::NoRoute)
    }

    /// The cell path cut at floor changes, each part smoothed to straight lines, and whether each
    /// change was by lift.
    fn legs(&self, cells: &[usize]) -> (Vec<Leg>, Vec<bool>) {
        let mut legs: Vec<(usize, Vec<usize>)> = vec![];
        for &n in cells {
            let (fi, k) = self.split(n);
            match legs.last_mut() {
                Some((f, ks)) if *f == fi => ks.push(k),
                _ => legs.push((fi, vec![k])),
            }
        }
        let by_lift = legs
            .iter()
            .skip(1)
            .map(|(fi, ks)| self.floors[*fi].grid.class_of(ks[0]) == CellClass::Lift)
            .collect();
        let legs = legs
            .into_iter()
            .map(|(fi, ks)| {
                let f = &self.floors[fi];
                Leg {
                    floor: f.floor,
                    points: smooth(&f.grid, &ks),
                }
            })
            .collect();
        (legs, by_lift)
    }
}

/// Keeps a cell only where the straight line from the last kept one would cross a wall.
fn smooth(grid: &FloorGrid, ks: &[usize]) -> Vec<(f64, f64)> {
    let pts: Vec<(f64, f64)> = ks.iter().map(|&k| grid.centre_of(k)).collect();
    if pts.len() <= 2 {
        return pts;
    }
    let clear = |a: (f64, f64), b: (f64, f64)| {
        let d = libm::hypot(b.0 - a.0, b.1 - a.1);
        let n = (d / (grid.cell_size() * 0.5)).ceil().max(1.0) as usize;
        (0..=n).all(|s| {
            let t = s as f64 / n as f64;
            grid.class_at(a.0 + t * (b.0 - a.0), a.1 + t * (b.1 - a.1)) != CellClass::Blocked
        })
    };
    let mut out = vec![pts[0]];
    let mut anchor = 0;
    let mut i = 1;
    while i < pts.len() {
        // Extend as far as the view stays clear, then keep the last cell that was visible.
        let mut j = i;
        while j + 1 < pts.len() && clear(pts[anchor], pts[j + 1]) {
            j += 1;
        }
        out.push(pts[j]);
        anchor = j;
        i = j + 1;
    }
    out
}

fn polyline_length(p: &[(f64, f64)]) -> f64 {
    p.windows(2)
        .map(|w| libm::hypot(w[1].0 - w[0].0, w[1].1 - w[0].1))
        .sum()
}

/// Turns sharper than this, degrees, become a step.
const TURN_MIN_DEG: f64 = 25.0;

fn turn_of(deg: f64) -> Turn {
    // Positive is counter-clockwise in the building frame, which is a left turn with y up.
    match deg {
        d if d >= 120.0 => Turn::SharpLeft,
        d if d >= 60.0 => Turn::Left,
        d if d > 0.0 => Turn::SlightLeft,
        d if d <= -120.0 => Turn::SharpRight,
        d if d <= -60.0 => Turn::Right,
        _ => Turn::SlightRight,
    }
}

fn steps(legs: &[Leg], by_lift: &[bool], room: Option<String>) -> Vec<Step> {
    let mut out = vec![];
    for (li, leg) in legs.iter().enumerate() {
        let p = &leg.points;
        let mut run = 0.0;
        for i in 1..p.len() {
            run += libm::hypot(p[i].0 - p[i - 1].0, p[i].1 - p[i - 1].1);
            if i + 1 < p.len() {
                let a = libm::atan2(p[i].1 - p[i - 1].1, p[i].0 - p[i - 1].0);
                let b = libm::atan2(p[i + 1].1 - p[i].1, p[i + 1].0 - p[i].0);
                let mut d = (b - a) * 180.0 / core::f64::consts::PI;
                if d > 180.0 {
                    d -= 360.0;
                } else if d < -180.0 {
                    d += 360.0;
                }
                if d.abs() >= TURN_MIN_DEG {
                    if run >= 1.0 {
                        out.push(Step::Walk {
                            metres: run.round() as u32,
                        });
                    }
                    out.push(Step::Turn(turn_of(d)));
                    run = 0.0;
                }
            }
        }
        if run >= 1.0 {
            out.push(Step::Walk {
                metres: run.round() as u32,
            });
        }
        if let Some(next) = legs.get(li + 1) {
            // One ride or one climb over several floors is one step.
            match (out.last_mut(), by_lift[li]) {
                (Some(Step::Lift { to_floor }), true) => *to_floor = next.floor,
                (Some(Step::Stairs { floors }), false) => *floors += next.floor - leg.floor,
                (_, true) => out.push(Step::Lift {
                    to_floor: next.floor,
                }),
                (_, false) => out.push(Step::Stairs {
                    floors: next.floor - leg.floor,
                }),
            }
        }
    }
    out.push(Step::Arrive { room });
    out
}
