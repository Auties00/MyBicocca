//! A floor's walkable space as a grid of classed cells, derived offline from the floor plan.

use serde::{Deserialize, Serialize};

/// What a cell of a [`FloorGrid`] is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CellClass {
    Blocked,
    Corridor,
    Room,
    Stairs,
    Lift,
}

impl CellClass {
    pub fn is_connector(self) -> bool {
        matches!(self, CellClass::Stairs | CellClass::Lift)
    }

    fn from_code(c: char) -> Option<Self> {
        Some(match c {
            '.' => CellClass::Blocked,
            'c' => CellClass::Corridor,
            'r' => CellClass::Room,
            's' => CellClass::Stairs,
            'l' => CellClass::Lift,
            _ => return None,
        })
    }
}

/// The file form: row 0 is `y0`, each row run-length coded as `<count><class>`.
#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
pub struct GridSource {
    pub floor: i32,
    pub x0: f64,
    pub y0: f64,
    pub cell: f64,
    pub width: usize,
    pub rows: Vec<String>,
}

#[derive(Clone, Debug)]
pub struct FloorGrid {
    pub floor: i32,
    x0: f64,
    y0: f64,
    cell: f64,
    width: usize,
    cells: Vec<CellClass>,
    /// Distance of each cell to the nearest staircase or lift cell, in tenths of a cell, capped.
    connector_dist: Vec<u16>,
    /// Corridor, stair and lift cells: where an arriving person is most likely to be.
    public: Vec<u32>,
    rooms: Vec<u32>,
}

/// How far from the drawn stairs or lift a particle may be and still have taken them.
const CONNECTOR_REACH_M: f64 = 3.0;

impl FloorGrid {
    pub fn from_source(s: &GridSource) -> Result<Self, String> {
        if !(s.cell > 0.0 && s.cell.is_finite()) || s.width == 0 {
            return Err(format!("floor {}: bad cell size or width", s.floor));
        }
        let mut cells = Vec::with_capacity(s.width * s.rows.len());
        for (j, row) in s.rows.iter().enumerate() {
            let mut n = 0usize;
            for c in row.chars() {
                if let Some(d) = c.to_digit(10) {
                    n = n * 10 + d as usize;
                    if n > s.width {
                        return Err(format!("floor {}: row {j} is too long", s.floor));
                    }
                    continue;
                }
                let class = CellClass::from_code(c)
                    .ok_or_else(|| format!("floor {}: unknown class {c:?}", s.floor))?;
                cells.extend(core::iter::repeat_n(class, n));
                n = 0;
            }
            if cells.len() != s.width * (j + 1) {
                return Err(format!("floor {}: row {j} has the wrong length", s.floor));
            }
        }
        let height = s.rows.len();
        let connector: Vec<bool> = cells.iter().map(|c| c.is_connector()).collect();
        let connector_dist = chamfer(&connector, s.width, height);
        let pick = |f: fn(CellClass) -> bool| -> Vec<u32> {
            (0..cells.len())
                .filter(|&i| f(cells[i]))
                .map(|i| i as u32)
                .collect()
        };
        let public = pick(|c| c == CellClass::Corridor || c.is_connector());
        let rooms = pick(|c| c == CellClass::Room);
        Ok(FloorGrid {
            floor: s.floor,
            x0: s.x0,
            y0: s.y0,
            cell: s.cell,
            width: s.width,
            cells,
            connector_dist,
            public,
            rooms,
        })
    }

    fn index(&self, x: f64, y: f64) -> Option<usize> {
        let (i, j) = ((x - self.x0) / self.cell, (y - self.y0) / self.cell);
        if !(i >= 0.0 && j >= 0.0 && i < self.width as f64) {
            return None;
        }
        let k = j as usize * self.width + i as usize;
        (k < self.cells.len()).then_some(k)
    }

    pub fn class_at(&self, x: f64, y: f64) -> CellClass {
        self.index(x, y)
            .map_or(CellClass::Blocked, |k| self.cells[k])
    }

    pub fn is_near_connector(&self, x: f64, y: f64) -> bool {
        self.connector_distance(x, y) <= CONNECTOR_REACH_M
    }

    /// Metres to the nearest staircase or lift; infinite off the grid or past the cap.
    pub fn connector_distance(&self, x: f64, y: f64) -> f64 {
        match self.index(x, y).map(|k| self.connector_dist[k]) {
            Some(d) if d < u16::MAX => d as f64 / 10.0 * self.cell,
            _ => f64::INFINITY,
        }
    }

    pub fn cell_size(&self) -> f64 {
        self.cell
    }

    /// Cells per row and rows.
    pub fn dims(&self) -> (usize, usize) {
        (self.width, self.cells.len() / self.width)
    }

    /// The class of cell `k`, counted row by row from `(x0, y0)`.
    pub fn class_of(&self, k: usize) -> CellClass {
        self.cells.get(k).copied().unwrap_or(CellClass::Blocked)
    }

    /// The centre of cell `k`, metres.
    pub fn centre_of(&self, k: usize) -> (f64, f64) {
        self.centre(k)
    }

    /// The cell a point falls in; None off the grid.
    pub fn cell_at(&self, x: f64, y: f64) -> Option<usize> {
        self.index(x, y)
    }

    fn centre(&self, k: usize) -> (f64, f64) {
        (
            self.x0 + ((k % self.width) as f64 + 0.5) * self.cell,
            self.y0 + ((k / self.width) as f64 + 0.5) * self.cell,
        )
    }

    /// The cell that `u` in [0, 1) falls on among the public cells (or the rooms); None if empty.
    pub fn pick(&self, public: bool, u: f64) -> Option<(f64, f64)> {
        let from = if public { &self.public } else { &self.rooms };
        let k = from.get((u * from.len() as f64) as usize)?;
        Some(self.centre(*k as usize))
    }

    /// Centre of the nearest cell that `wanted` accepts.
    pub fn nearest(&self, x: f64, y: f64, wanted: fn(CellClass) -> bool) -> Option<(f64, f64)> {
        let height = self.cells.len() / self.width;
        let (ci, cj) = (
            libm::floor((x - self.x0) / self.cell) as i64,
            libm::floor((y - self.y0) / self.cell) as i64,
        );
        // Beyond the grid the ring search starts at the closest cell of it.
        let (ci, cj) = (
            ci.clamp(0, self.width as i64 - 1),
            cj.clamp(0, height as i64 - 1),
        );
        let mut best: Option<(f64, (f64, f64))> = None;
        for r in 0..(self.width.max(height) as i64) {
            if let Some((d, p)) = best {
                if r as f64 * self.cell > d + self.cell {
                    return Some(p);
                }
            }
            let mut visit = |i: i64, j: i64| {
                if i < 0 || j < 0 || i >= self.width as i64 || j >= height as i64 {
                    return;
                }
                let k = j as usize * self.width + i as usize;
                if wanted(self.cells[k]) {
                    let (px, py) = self.centre(k);
                    let d = libm::sqrt((px - x) * (px - x) + (py - y) * (py - y));
                    if best.is_none_or(|(b, _)| d < b) {
                        best = Some((d, (px, py)));
                    }
                }
            };
            for i in ci - r..=ci + r {
                visit(i, cj - r);
                if r > 0 {
                    visit(i, cj + r);
                }
            }
            for j in cj - r + 1..cj + r {
                visit(ci - r, j);
                visit(ci + r, j);
            }
        }
        best.map(|(_, p)| p)
    }
}

/// Box dilation by `r` cells, rows first and then columns.
/// Distance to the nearest true cell by the 10/14 chamfer (within 8% of straight-line distance),
/// in tenths of a cell. Cells with none in reach keep `u16::MAX`.
fn chamfer(m: &[bool], width: usize, height: usize) -> Vec<u16> {
    let mut d: Vec<u32> = m
        .iter()
        .map(|&v| if v { 0 } else { u32::MAX / 2 })
        .collect();
    let at = |i: usize, j: usize| j * width + i;
    for j in 0..height {
        for i in 0..width {
            let mut v = d[at(i, j)];
            if i > 0 {
                v = v.min(d[at(i - 1, j)] + 10);
            }
            if j > 0 {
                v = v.min(d[at(i, j - 1)] + 10);
                if i > 0 {
                    v = v.min(d[at(i - 1, j - 1)] + 14);
                }
                if i + 1 < width {
                    v = v.min(d[at(i + 1, j - 1)] + 14);
                }
            }
            d[at(i, j)] = v;
        }
    }
    for j in (0..height).rev() {
        for i in (0..width).rev() {
            let mut v = d[at(i, j)];
            if i + 1 < width {
                v = v.min(d[at(i + 1, j)] + 10);
            }
            if j + 1 < height {
                v = v.min(d[at(i, j + 1)] + 10);
                if i + 1 < width {
                    v = v.min(d[at(i + 1, j + 1)] + 14);
                }
                if i > 0 {
                    v = v.min(d[at(i - 1, j + 1)] + 14);
                }
            }
            d[at(i, j)] = v;
        }
    }
    d.into_iter()
        .map(|v| v.min(u16::MAX as u32) as u16)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn source(rows: &[&str]) -> GridSource {
        GridSource {
            floor: 1,
            x0: 0.0,
            y0: 0.0,
            cell: 1.0,
            width: 10,
            rows: rows.iter().map(|r| r.to_string()).collect(),
        }
    }

    #[test]
    fn reads_rows_and_finds_the_nearest_cell() {
        let g = FloorGrid::from_source(&source(&["10.", "8c2s", "4r1.5r"])).unwrap();
        assert_eq!(g.class_at(0.5, 0.5), CellClass::Blocked);
        assert_eq!(g.class_at(7.9, 1.0), CellClass::Corridor);
        assert_eq!(g.class_at(9.0, 1.5), CellClass::Stairs);
        assert_eq!(g.class_at(-1.0, 1.5), CellClass::Blocked);
        assert_eq!(g.class_at(1.0, 9.0), CellClass::Blocked);
        assert_eq!(
            g.nearest(2.5, -3.0, |c| c != CellClass::Blocked),
            Some((2.5, 1.5))
        );
        assert_eq!(
            g.nearest(0.5, 1.5, CellClass::is_connector),
            Some((8.5, 1.5))
        );
        assert!(g.is_near_connector(5.5, 1.5) && !g.is_near_connector(4.5, 1.5));
    }

    #[test]
    fn measures_the_distance_to_the_stairs() {
        let g = FloorGrid::from_source(&source(&["4c1s5c", "10c", "10c"])).unwrap();
        assert_eq!(g.connector_distance(4.5, 0.5), 0.0);
        assert!((g.connector_distance(0.5, 0.5) - 4.0).abs() < 0.01);
        // Two along and two down: 2.8 m, which the chamfer makes 2.8.
        assert!((g.connector_distance(6.5, 2.5) - 2.8).abs() < 0.05);
        assert!(g.connector_distance(50.0, 0.5).is_infinite());
    }

    #[test]
    fn rejects_malformed_rows() {
        assert!(FloorGrid::from_source(&source(&["9."])).is_err());
        assert!(FloorGrid::from_source(&source(&["99999999999999999999c"])).is_err());
        assert!(FloorGrid::from_source(&source(&["10x"])).is_err());
    }
}
