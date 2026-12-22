use std::collections::{BTreeMap, BTreeSet};

use crate::grid::{CellClass, FloorGrid};

/// A mounted beacon in the building frame (metres; `z` is its height above its own floor).
#[derive(Clone, Debug, PartialEq)]
pub struct Beacon {
    pub label: String,
    /// Every identity the beacon advertises under; packets match on any of them.
    pub ids: Vec<String>,
    pub floor: i32,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    /// Received power at 1 m, dBm.
    pub p1m: f64,
    /// Path-loss exponent.
    pub n: f64,
}

/// A walkable polygon on one floor, vertices in order (either winding).
#[derive(Clone, Debug, PartialEq)]
pub struct WalkableArea {
    pub floor: i32,
    pub vertices: Vec<(f64, f64)>,
}

#[derive(Clone, Debug)]
pub struct Venue {
    pub beacons: Vec<Beacon>,
    pub walkable: Vec<WalkableArea>,
    grids: BTreeMap<i32, FloorGrid>,
    by_id: BTreeMap<String, usize>,
    /// Reference Wi-Fi scans of known floor.
    pub wifi: Vec<crate::wifi::WifiFingerprint>,
}

impl Venue {
    pub fn new(beacons: Vec<Beacon>, walkable: Vec<WalkableArea>) -> Self {
        let mut by_id = BTreeMap::new();
        for (i, b) in beacons.iter().enumerate() {
            for id in &b.ids {
                by_id.insert(id.clone(), i);
            }
        }
        Venue {
            beacons,
            walkable,
            grids: BTreeMap::new(),
            by_id,
            wifi: vec![],
        }
    }

    pub fn with_wifi(mut self, refs: Vec<crate::wifi::WifiFingerprint>) -> Self {
        self.wifi = refs;
        self
    }

    /// Floor plans as grids. A floor's grid takes the place of its walkable areas.
    pub fn with_grids(mut self, grids: Vec<FloorGrid>) -> Self {
        self.grids = grids.into_iter().map(|g| (g.floor, g)).collect();
        self
    }

    pub fn grid(&self, floor: i32) -> Option<&FloorGrid> {
        self.grids.get(&floor)
    }

    /// Whether the building has this floor. Without any grid nothing is known, so any floor does.
    pub fn has_floor(&self, floor: i32) -> bool {
        self.grids.is_empty() || self.grids.contains_key(&floor)
    }

    /// Floors with at least one beacon.
    pub fn beacon_floors(&self) -> BTreeSet<i32> {
        self.beacons.iter().map(|b| b.floor).collect()
    }

    /// Close enough to a staircase or lift to have just taken it.
    pub fn is_near_connector(&self, floor: i32, x: f64, y: f64) -> bool {
        self.grid(floor).is_none_or(|g| g.is_near_connector(x, y))
    }

    /// Metres to the nearest staircase or lift; 0 on a floor without a grid, where any spot may be one.
    pub fn connector_distance(&self, floor: i32, x: f64, y: f64) -> f64 {
        self.grid(floor).map_or(0.0, |g| g.connector_distance(x, y))
    }

    pub fn beacon_index(&self, id: &str) -> Option<usize> {
        self.by_id.get(id).copied()
    }

    /// With no walkable areas on a floor, the whole floor counts as walkable.
    pub fn is_walkable(&self, floor: i32, x: f64, y: f64) -> bool {
        if let Some(g) = self.grid(floor) {
            return g.class_at(x, y) != CellClass::Blocked;
        }
        let mut any = false;
        for a in self.walkable.iter().filter(|a| a.floor == floor) {
            any = true;
            if point_in_polygon(&a.vertices, x, y) {
                return true;
            }
        }
        !any
    }

    /// The segment stays walkable at both ends and at points along it: every half metre, or every
    /// half cell on a grid, so it cannot step over a wall.
    pub fn move_is_walkable(&self, floor: i32, x0: f64, y0: f64, x1: f64, y1: f64) -> bool {
        let len = libm::sqrt((x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0));
        let spacing = self.grid(floor).map_or(0.5, |g| g.cell_size() / 2.0);
        let n = (len / spacing) as usize + 1;
        (1..=n).all(|i| {
            let f = i as f64 / n as f64;
            self.is_walkable(floor, x0 + f * (x1 - x0), y0 + f * (y1 - y0))
        })
    }

    /// Nearest walkable point (vertex-edge projection); the point itself if already walkable.
    pub fn nearest_walkable(&self, floor: i32, x: f64, y: f64) -> (f64, f64) {
        if self.is_walkable(floor, x, y) {
            return (x, y);
        }
        if let Some(g) = self.grid(floor) {
            return g
                .nearest(x, y, |c| c != CellClass::Blocked)
                .unwrap_or((x, y));
        }
        let mut best = (x, y);
        let mut best_d = f64::INFINITY;
        for a in self.walkable.iter().filter(|a| a.floor == floor) {
            let v = &a.vertices;
            for i in 0..v.len() {
                let (ax, ay) = v[i];
                let (bx, by) = v[(i + 1) % v.len()];
                let (dx, dy) = (bx - ax, by - ay);
                let l2 = dx * dx + dy * dy;
                let t = if l2 > 0.0 {
                    (((x - ax) * dx + (y - ay) * dy) / l2).clamp(0.0, 1.0)
                } else {
                    0.0
                };
                let (px, py) = (ax + t * dx, ay + t * dy);
                let d = (px - x) * (px - x) + (py - y) * (py - y);
                if d < best_d {
                    best_d = d;
                    best = (px, py);
                }
            }
        }
        best
    }
}

fn point_in_polygon(v: &[(f64, f64)], x: f64, y: f64) -> bool {
    let mut inside = false;
    let mut j = v.len().wrapping_sub(1);
    for i in 0..v.len() {
        let (xi, yi) = v[i];
        let (xj, yj) = v[j];
        if (yi > y) != (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi {
            inside = !inside;
        }
        j = i;
    }
    inside
}

#[cfg(test)]
mod tests {
    use super::*;

    fn corridor() -> Venue {
        Venue::new(
            vec![],
            vec![WalkableArea {
                floor: 1,
                vertices: vec![(0.0, 6.0), (100.0, 6.0), (100.0, 8.0), (0.0, 8.0)],
            }],
        )
    }

    #[test]
    fn corridor_containment() {
        let v = corridor();
        assert!(v.is_walkable(1, 50.0, 7.0));
        assert!(!v.is_walkable(1, 50.0, 9.0));
        assert!(
            v.is_walkable(2, 50.0, 90.0),
            "a floor with no areas is open"
        );
        assert!(!v.move_is_walkable(1, 10.0, 7.0, 10.0, 10.0));
        assert_eq!(v.nearest_walkable(1, 50.0, 9.0), (50.0, 8.0));
    }
}
