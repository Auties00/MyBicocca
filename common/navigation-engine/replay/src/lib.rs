//! Session reader, venue loader and replay driver for `navigation_core::Engine`.
use std::fs;
use std::path::Path;

use navigation_core::{
    Beacon, Engine, EngineConfig, Estimate, FloorGrid, GridSource, SensorEvent, Venue, WalkableArea,
};
use serde::Deserialize;

type Res<T> = Result<T, String>;

/// Splits one CSV line; fields in double quotes may hold commas, and `""` inside them is a quote.
fn split_csv_line(line: &str) -> Vec<String> {
    let mut out = vec![];
    let mut cur = String::new();
    let mut quoted = false;
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '"' if quoted && chars.peek() == Some(&'"') => {
                cur.push('"');
                chars.next();
            }
            '"' => quoted = !quoted,
            ',' if !quoted => out.push(core::mem::take(&mut cur).trim().to_string()),
            _ => cur.push(c),
        }
    }
    out.push(cur.trim().to_string());
    out
}

/// Parses a CSV with a header row into (header, rows). Quoted fields can't span lines.
fn read_csv(path: &Path) -> Res<(Vec<String>, Vec<Vec<String>>)> {
    let text =
        fs::read_to_string(path).map_err(|e| format!("cannot read {}: {e}", path.display()))?;
    let mut lines = text.lines();
    let header = match lines.next() {
        Some(h) => split_csv_line(h.trim_start_matches('\u{feff}')),
        None => return Ok((vec![], vec![])),
    };
    let rows = lines
        .filter(|l| !l.trim().is_empty())
        .map(split_csv_line)
        .collect();
    Ok((header, rows))
}

fn col(header: &[String], name: &str) -> Option<usize> {
    header.iter().position(|h| h == name)
}

/// Reads one stream; `make` gets the row and the column indices and returns None to skip it.
fn read_stream(
    dir: &Path,
    file: &str,
    cols: &[&str],
    make: impl Fn(&[&str]) -> Option<SensorEvent>,
) -> Res<Vec<SensorEvent>> {
    let path = dir.join(file);
    if !path.exists() {
        return Ok(vec![]);
    }
    let (header, rows) = read_csv(&path)?;
    let idx: Vec<usize> = cols
        .iter()
        .map(|c| col(&header, c).ok_or_else(|| format!("{}: missing column {c}", path.display())))
        .collect::<Res<_>>()?;
    let mut out = vec![];
    for r in &rows {
        let cells: Option<Vec<&str>> = idx.iter().map(|&i| r.get(i).map(|s| s.as_str())).collect();
        if let Some(ev) = cells.and_then(|c| make(&c)) {
            out.push(ev);
        }
    }
    Ok(out)
}

/// All events of a session, stably sorted by `t_ns` (ties: acc, gyro, baro, ble).
pub fn read_session(dir: &Path) -> Res<Vec<SensorEvent>> {
    let f = |s: &str| s.parse::<f64>().ok();
    let t = |s: &str| s.parse::<i64>().ok();
    let xyz = |c: &[&str]| Some((t(c[0])?, f(c[1])?, f(c[2])?, f(c[3])?));
    let mut ev = read_stream(dir, "acc.csv", &["t_ns", "x", "y", "z"], |c| {
        xyz(c).map(|(t_ns, x, y, z)| SensorEvent::Accel { t_ns, x, y, z })
    })?;
    ev.extend(read_stream(
        dir,
        "gyro.csv",
        &["t_ns", "x", "y", "z"],
        |c| xyz(c).map(|(t_ns, x, y, z)| SensorEvent::Gyro { t_ns, x, y, z }),
    )?);
    ev.extend(read_stream(
        dir,
        "game_rot.csv",
        &["t_ns", "qx", "qy", "qz", "qw"],
        |c| {
            Some(SensorEvent::GameRotation {
                t_ns: c[0].parse().ok()?,
                x: c[1].parse().ok()?,
                y: c[2].parse().ok()?,
                z: c[3].parse().ok()?,
                w: c[4].parse().ok()?,
            })
        },
    )?);
    ev.extend(read_stream(dir, "baro.csv", &["t_ns", "hpa"], |c| {
        Some(SensorEvent::Pressure {
            t_ns: t(c[0])?,
            hpa: f(c[1])?,
        })
    })?);
    ev.extend(read_stream(
        dir,
        "ble.csv",
        &["t_ns", "beacon_id", "rssi"],
        |c| {
            if c[1].is_empty() {
                return None;
            }
            Some(SensorEvent::Beacon {
                t_ns: t(c[0])?,
                id: c[1].to_string(),
                rssi: f(c[2])?,
            })
        },
    )?);
    ev.sort_by_key(|e| e.t_ns());
    Ok(ev)
}

/// `setup.test_id` from manifest.json.
pub fn read_test_id(dir: &Path) -> Res<String> {
    let p = dir.join("manifest.json");
    let text = fs::read_to_string(&p).map_err(|e| format!("cannot read {}: {e}", p.display()))?;
    let v: serde_json::Value =
        serde_json::from_str(&text).map_err(|e| format!("{}: {e}", p.display()))?;
    Ok(v["setup"]["test_id"].as_str().unwrap_or("").to_string())
}

/// Mounted beacons of `layout` from `layouts.csv`.
pub fn read_beacons(venue_dir: &Path, layout: &str, p1m: f64, n: f64) -> Res<Vec<Beacon>> {
    let path = venue_dir.join("layouts.csv");
    let (h, rows) = read_csv(&path)?;
    let need = |name: &str| {
        col(&h, name).ok_or_else(|| format!("{}: missing column {name}", path.display()))
    };
    let (c_layout, c_label, c_id, c_alt, c_floor) = (
        need("layout")?,
        need("label")?,
        need("beacon_id")?,
        need("alt_ids")?,
        need("floor")?,
    );
    let (c_x, c_y, c_z, c_status) = (need("x")?, need("y")?, need("z")?, need("status")?);
    let get = |r: &Vec<String>, i: usize| r.get(i).cloned().unwrap_or_default();
    let mut out = vec![];
    for r in &rows {
        if get(r, c_layout) != layout || get(r, c_status) != "mounted" {
            continue;
        }
        let (xs, ys) = (get(r, c_x), get(r, c_y));
        if xs.is_empty() || ys.is_empty() {
            continue;
        }
        let floor = match get(r, c_floor).as_str() {
            "T" => 0,
            s => match s.parse() {
                Ok(v) => v,
                Err(_) => continue,
            },
        };
        let (Ok(x), Ok(y)) = (xs.parse(), ys.parse()) else {
            continue;
        };
        let z = match get(r, c_z).as_str() {
            "" => 1.6,
            s => s.parse().unwrap_or(1.6),
        };
        let mut ids = vec![get(r, c_id)];
        ids.extend(
            get(r, c_alt)
                .split(';')
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .map(String::from),
        );
        out.push(Beacon {
            label: get(r, c_label),
            ids,
            floor,
            x,
            y,
            z,
            p1m,
            n,
        });
    }
    Ok(out)
}

/// Keeps beacons whose index in label order (`B1..B18`, by number) satisfies `i % k == 0`.
/// Keeps one packet in `k` from each beacon id, counting from its first.
pub fn thin_packets(events: Vec<SensorEvent>, k: usize) -> Vec<SensorEvent> {
    let mut seen = std::collections::BTreeMap::<String, usize>::new();
    events
        .into_iter()
        .filter(|e| match e {
            SensorEvent::Beacon { id, .. } => {
                let n = seen.entry(id.clone()).or_insert(0);
                *n += 1;
                (*n - 1) % k == 0
            }
            _ => true,
        })
        .collect()
}

pub fn keep_every(mut beacons: Vec<Beacon>, k: usize) -> Vec<Beacon> {
    let num = |b: &Beacon| {
        b.label
            .trim_start_matches('B')
            .parse::<u32>()
            .unwrap_or(u32::MAX)
    };
    beacons.sort_by_key(|b| (num(b), b.label.clone()));
    beacons
        .into_iter()
        .enumerate()
        .filter(|(i, _)| i % k.max(1) == 0)
        .map(|(_, b)| b)
        .collect()
}

#[cfg(test)]
mod csv_tests {
    use super::split_csv_line;

    #[test]
    fn quoted_fields_keep_their_commas() {
        assert_eq!(
            split_csv_line(r#"1,"a, b",-60,"say ""hi""""#),
            vec!["1", "a, b", "-60", r#"say "hi""#]
        );
    }
}

#[derive(Deserialize)]
struct WalkableFile {
    #[serde(default)]
    areas: Vec<AreaJson>,
    #[serde(default)]
    grids: Vec<GridSource>,
}
#[derive(Deserialize)]
struct AreaJson {
    floor: i32,
    vertices: Vec<[f64; 2]>,
}

/// Where people can walk: polygons under `areas`, or floor grids under `grids`.
pub fn read_walkable(path: &Path) -> Res<(Vec<WalkableArea>, Vec<FloorGrid>)> {
    let text =
        fs::read_to_string(path).map_err(|e| format!("cannot read {}: {e}", path.display()))?;
    let f: WalkableFile =
        serde_json::from_str(&text).map_err(|e| format!("{}: {e}", path.display()))?;
    let grids = f
        .grids
        .iter()
        .map(FloorGrid::from_source)
        .collect::<Res<Vec<_>>>()
        .map_err(|e| format!("{}: {e}", path.display()))?;
    let areas = f
        .areas
        .into_iter()
        .map(|a| WalkableArea {
            floor: a.floor,
            vertices: a.vertices.into_iter().map(|v| (v[0], v[1])).collect(),
        })
        .collect();
    Ok((areas, grids))
}

pub struct Outcome {
    pub events: usize,
    pub steps: u64,
    /// Floor changes the barometer reported, and how many the filter took.
    pub floors_seen: Vec<(i64, i32)>,
    pub floors_taken: u32,
    pub estimates: Vec<Estimate>,
    /// What the map would draw, every [`TRACK_STEP_NS`]: the raw position and the eased one.
    pub track: Vec<(Estimate, Estimate, u64)>,
}

pub const TRACK_STEP_NS: i64 = 100_000_000;

pub fn replay(venue: Venue, events: &[SensorEvent], config: EngineConfig, seed: u64) -> Outcome {
    let mut engine = Engine::new(venue, config, seed);
    let mut floors_seen = vec![];
    let mut estimates = vec![];
    let mut track = vec![];
    let mut next_ns = i64::MIN;
    for e in events {
        let seen = engine.floor_changes_seen();
        estimates.extend(engine.push(e));
        if engine.floor_changes_seen() > seen {
            floors_seen.extend(engine.last_floor_change());
        }
        if e.t_ns() >= next_ns {
            if let (Some(raw), Some(shown)) = (engine.current(), engine.display()) {
                track.push((raw, shown, engine.steps_taken()));
            }
            next_ns = e.t_ns() - e.t_ns().rem_euclid(TRACK_STEP_NS) + TRACK_STEP_NS;
        }
    }
    Outcome {
        events: events.len(),
        steps: engine.steps_taken(),
        floors_seen,
        floors_taken: engine.floor_changes(),
        estimates,
        track,
    }
}

pub fn write_track(path: &Path, track: &[(Estimate, Estimate, u64)]) -> Res<()> {
    let mut s = String::from("t_ns,x,y,floor,heading,radius68,raw_x,raw_y,raw_floor,steps\n");
    for (raw, e, steps) in track {
        let h = e.heading.map(|h| format!("{h:.3}")).unwrap_or_default();
        s += &format!(
            "{},{:.3},{:.3},{},{},{:.3},{:.3},{:.3},{},{}\n",
            e.t_ns, e.x, e.y, e.floor, h, e.radius68, raw.x, raw.y, raw.floor, steps
        );
    }
    fs::write(path, s).map_err(|e| format!("cannot write {}: {e}", path.display()))
}

pub fn write_estimates(path: &Path, est: &[Estimate]) -> Res<()> {
    let mut s = String::from("t_ns,x,y,floor,heading,radius68,confidence,bias_db\n");
    for e in est {
        let h = e.heading.map(|h| format!("{h:.3}")).unwrap_or_default();
        s += &format!(
            "{},{:.3},{:.3},{},{},{:.3},{:.3},{:.3}\n",
            e.t_ns, e.x, e.y, e.floor, h, e.radius68, e.confidence, e.bias_db
        );
    }
    if let Some(p) = path.parent() {
        fs::create_dir_all(p).map_err(|e| format!("cannot create {}: {e}", p.display()))?;
    }
    fs::write(path, s).map_err(|e| format!("cannot write {}: {e}", path.display()))
}

pub struct Args {
    /// A navigation data file to take beacons and grids from, instead of venue/layout/walkable.
    pub data: Option<(String, String)>,
    pub venue: String,
    pub layout: String,
    pub walkable: String,
    pub sessions: String,
    pub out: String,
    pub seed: u64,
    pub keep_every: usize,
    /// Keep one packet in this many from each beacon, as if they advertised that much less often.
    pub keep_packets: usize,
    pub filter: String,
    pub p1m: f64,
    pub n: f64,
    pub storey: f64,
    pub fade: f64,
    pub still_fade: f64,
    pub floor_hold: f64,
    pub confirm_steps: usize,
    pub max_peak: f64,
}

pub fn parse_args(argv: &[String]) -> Res<Args> {
    let mut m = std::collections::BTreeMap::new();
    let mut it = argv.iter();
    while let Some(k) = it.next() {
        let name = k
            .strip_prefix("--")
            .ok_or_else(|| format!("unexpected argument {k}"))?;
        let v = it.next().ok_or_else(|| format!("missing value for {k}"))?;
        m.insert(name.to_string(), v.clone());
    }
    let req = |k: &str| {
        m.get(k)
            .cloned()
            .ok_or_else(|| format!("missing required argument --{k}"))
    };
    fn num<T: std::str::FromStr>(
        m: &std::collections::BTreeMap<String, String>,
        k: &str,
        d: T,
    ) -> Res<T> {
        match m.get(k) {
            None => Ok(d),
            Some(s) => s
                .parse()
                .map_err(|_| format!("invalid value for --{k}: {s}")),
        }
    }
    let data = match (m.get("data"), m.get("building")) {
        (Some(d), Some(b)) => Some((d.clone(), b.clone())),
        (Some(_), None) => return Err("--data needs --building".into()),
        _ => None,
    };
    let from_files = |k: &str| {
        if data.is_some() {
            Ok(String::new())
        } else {
            req(k)
        }
    };
    let a = Args {
        venue: from_files("venue")?,
        layout: from_files("layout")?,
        walkable: from_files("walkable")?,
        data,
        sessions: req("sessions")?,
        out: req("out")?,
        seed: num(&m, "seed", 1)?,
        keep_every: num(&m, "keep-every", 1)?,
        keep_packets: num(&m, "keep-packets", 1)?,
        filter: m.get("filter").cloned().unwrap_or_else(|| "E5".into()),
        p1m: num(&m, "p1m", -60.0)?,
        n: num(&m, "n", 2.0)?,
        storey: num(&m, "storey", EngineConfig::default().floors.storey_m)?,
        fade: num(&m, "fade", EngineConfig::default().display.fade_s)?,
        still_fade: num(
            &m,
            "still-fade",
            EngineConfig::default().display.still_fade_s,
        )?,
        floor_hold: num(
            &m,
            "floor-hold",
            EngineConfig::default().display.floor_hold_s,
        )?,
        confirm_steps: num(&m, "confirm-steps", EngineConfig::default().steps.confirm)?,
        max_peak: num(&m, "max-peak", EngineConfig::default().steps.max_peak)?,
    };
    if a.keep_every == 0 {
        return Err("--keep-every must be at least 1".into());
    }
    Ok(a)
}

pub fn run(a: &Args) -> Res<()> {
    let venue = match &a.data {
        Some((path, name)) => venue_from_data(path, name, a.keep_every)?,
        None => {
            let beacons = keep_every(
                read_beacons(Path::new(&a.venue), &a.layout, a.p1m, a.n)?,
                a.keep_every,
            );
            if beacons.is_empty() {
                return Err(format!("no mounted beacons for layout {}", a.layout));
            }
            let (areas, grids) = read_walkable(Path::new(&a.walkable))?;
            Venue::new(beacons, areas).with_grids(grids)
        }
    };
    let entries =
        fs::read_dir(&a.sessions).map_err(|e| format!("cannot read {}: {e}", a.sessions))?;
    let mut dirs: Vec<_> = entries
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| p.join("manifest.json").is_file())
        .collect();
    dirs.sort();
    let mut failed = 0;
    for dir in dirs {
        let name = dir.file_name().unwrap().to_string_lossy().to_string();
        match replay_one(a, &venue, &dir, &name) {
            Ok(None) => {}
            Ok(Some(out)) => println!(
                "{name}: events={} steps={} floors={:?} taken={} estimates={}",
                out.events,
                out.steps,
                out.floors_seen.iter().map(|f| f.1).collect::<Vec<_>>(),
                out.floors_taken,
                out.estimates.len()
            ),
            Err(e) => {
                failed += 1;
                eprintln!("{name}: skipped, {e}");
            }
        }
    }
    if failed > 0 {
        return Err(format!("{failed} session(s) could not be replayed"));
    }
    Ok(())
}

/// One building of a data file as the engine's venue, with every `keep`-th beacon.
pub fn venue_from_data(path: &str, building: &str, keep: usize) -> Res<Venue> {
    let bytes = fs::read(path).map_err(|e| format!("cannot read {path}: {e}"))?;
    let df = navigation_format::DataFile::from_bytes(&bytes).map_err(|e| e.to_string())?;
    let b = df
        .buildings
        .get(building)
        .ok_or_else(|| format!("{path} has no building {building}"))?;
    let v = b.venue().map_err(|e| e.to_string())?;
    let beacons = keep_every(v.beacons.clone(), keep);
    let grids = b
        .geometry
        .iter()
        .flat_map(|g| &g.grids)
        .map(FloorGrid::from_source)
        .collect::<Result<Vec<_>, _>>()?;
    Ok(Venue::new(beacons, vec![]).with_grids(grids))
}

/// Replays one session folder; `None` when its test doesn't match `--filter`.
fn replay_one(a: &Args, venue: &Venue, dir: &Path, name: &str) -> Res<Option<Outcome>> {
    if !read_test_id(dir)?.starts_with(&a.filter) {
        return Ok(None);
    }
    let events = thin_packets(read_session(dir)?, a.keep_packets.max(1));
    let mut config = EngineConfig::default();
    config.floors.storey_m = a.storey;
    config.filter.storey_m = a.storey;
    config.display.fade_s = a.fade;
    config.display.still_fade_s = a.still_fade;
    config.display.floor_hold_s = a.floor_hold;
    config.steps.confirm = a.confirm_steps;
    config.steps.max_peak = a.max_peak;
    let out = replay(venue.clone(), &events, config, a.seed);
    write_estimates(
        &Path::new(&a.out).join(name).join("est.csv"),
        &out.estimates,
    )?;
    write_track(&Path::new(&a.out).join(name).join("track.csv"), &out.track)?;
    Ok(Some(out))
}
