//! Development tool for the navigation data file, not shipped.
//!
//!   navigation-data build --venue <dir> --layout <id> --walkable <json> --plans <dir>
//!                         --building <name> --out <file> [--storey <m>] [--wifi <json>]
//!     --wifi: reference scans, a JSON list of {"floor": n, "aps": {"<bssid>": dBm}}
//!   navigation-data dump <file> [--out <text>]
//!   navigation-data pack <text> --out <file>
//!   navigation-data check <file>
//!   navigation-data route <file> --building <name> --from <place> --to <place> [--step-free 1]
//!     where a place is a room code or <floor>:<x>,<y>

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use navigation_core::{EngineConfig, GridSource};
use navigation_format::{
    BeaconRef, Building, DataFile, Geometry, Index, Layer, Level, References, Room, Semantics,
};
use serde::Deserialize;

type Res<T> = Result<T, String>;

fn main() {
    let argv: Vec<String> = std::env::args().skip(1).collect();
    if let Err(e) = run(&argv) {
        eprintln!("error: {e}");
        std::process::exit(1);
    }
}

fn run(argv: &[String]) -> Res<()> {
    let (cmd, rest) = argv
        .split_first()
        .ok_or("give a command: build, dump, pack or check")?;
    let mut pos = vec![];
    let mut opt = BTreeMap::new();
    let mut it = rest.iter();
    while let Some(a) = it.next() {
        match a.strip_prefix("--") {
            Some(k) => {
                opt.insert(
                    k.to_string(),
                    it.next().ok_or(format!("missing value for {a}"))?.clone(),
                );
            }
            None => pos.push(a.clone()),
        }
    }
    let req = |k: &str| opt.get(k).cloned().ok_or(format!("missing --{k}"));
    let arg0 = || pos.first().cloned().ok_or("missing file".to_string());
    match cmd.as_str() {
        "build" => {
            let storey = match opt.get("storey") {
                Some(s) => s.parse().map_err(|_| format!("bad --storey {s}"))?,
                None => EngineConfig::default().floors.storey_m,
            };
            let mut b = build(
                &req("venue")?,
                &req("layout")?,
                &req("walkable")?,
                &req("plans")?,
                storey,
            )?;
            if let Some(w) = opt.get("wifi") {
                let text = fs::read_to_string(w).map_err(|e| format!("cannot read {w}: {e}"))?;
                let refs: Vec<navigation_format::WifiRef> =
                    serde_json::from_str(&text).map_err(|e| format!("{w}: {e}"))?;
                b.references.get_or_insert_with(Default::default).wifi_floor = refs;
            }
            let mut df = DataFile::default();
            df.buildings.insert(req("building")?, b);
            write(&req("out")?, &df.to_bytes())
        }
        "dump" => {
            let df = read(&arg0()?)?;
            match opt.get("out") {
                Some(o) => write(o, df.to_text().as_bytes()),
                None => {
                    print!("{}", df.to_text());
                    Ok(())
                }
            }
        }
        "pack" => {
            let text = fs::read_to_string(arg0()?).map_err(|e| e.to_string())?;
            let df = DataFile::from_text(&text).map_err(|e| e.to_string())?;
            write(&req("out")?, &df.to_bytes())
        }
        "check" => check(&arg0()?),
        "route" => {
            let df = read(&arg0()?)?;
            let name = req("building")?;
            let b = df
                .buildings
                .get(&name)
                .ok_or(format!("no building {name}"))?;
            let router = navigation_routing::Router::new(b, Default::default())
                .map_err(|e| e.to_string())?;
            let opt = navigation_routing::RouteOptions {
                step_free: opt.get("step-free").is_some_and(|v| v != "0"),
            };
            let t = std::time::Instant::now();
            let r = router
                .route(&place(&req("from")?)?, &place(&req("to")?)?, opt)
                .map_err(|e| e.to_string())?;
            println!("{:.1} m in {} ms", r.length_m, t.elapsed().as_millis());
            for l in &r.legs {
                let pts: Vec<String> = l
                    .points
                    .iter()
                    .map(|p| format!("({:.1},{:.1})", p.0, p.1))
                    .collect();
                println!("  floor {}: {}", l.floor, pts.join(" "));
            }
            println!("  {:?}", r.steps);
            Ok(())
        }
        other => Err(format!("unknown command {other}")),
    }
}

fn place(s: &str) -> Res<navigation_routing::Place> {
    let Some((floor, xy)) = s.split_once(':') else {
        return Ok(navigation_routing::Place::Room(s.to_string()));
    };
    let (x, y) = xy.split_once(',').ok_or(format!("bad place {s}"))?;
    let num = |v: &str| v.parse::<f64>().map_err(|_| format!("bad place {s}"));
    Ok(navigation_routing::Place::Point {
        floor: floor_number(floor).ok_or(format!("bad floor in {s}"))?,
        x: num(x)?,
        y: num(y)?,
    })
}

fn read(path: &str) -> Res<DataFile> {
    let bytes = fs::read(path).map_err(|e| format!("cannot read {path}: {e}"))?;
    DataFile::from_bytes(&bytes).map_err(|e| e.to_string())
}

fn write(path: &str, bytes: &[u8]) -> Res<()> {
    fs::write(path, bytes).map_err(|e| format!("cannot write {path}: {e}"))
}

fn check(path: &str) -> Res<()> {
    let bytes = fs::read(path).map_err(|e| format!("cannot read {path}: {e}"))?;
    let index = Index::parse(&bytes).map_err(|e| e.to_string())?;
    println!("{path}: {} bytes, index {} bytes", bytes.len(), index.len);
    for e in &index.entries {
        let ok = navigation_format::section_bytes(&bytes, e)
            .map(|_| "ok")
            .unwrap_or("CORRUPT");
        let name = e.layer().map_or("unknown", Layer::name);
        println!(
            "  {} {name} v{}: {} bytes, {ok}",
            e.building, e.version, e.len
        );
    }
    let df = DataFile::from_bytes(&bytes).map_err(|e| e.to_string())?;
    if df.to_bytes() != bytes {
        return Err("rewriting the file does not give the same bytes".into());
    }
    println!("  reads back identically");
    Ok(())
}

#[derive(Deserialize)]
struct Walkable {
    grids: Vec<GridSource>,
}

#[derive(Deserialize)]
struct Plan {
    floor: String,
    rooms: Vec<(f64, f64, String, String)>,
}

fn floor_number(name: &str) -> Option<i32> {
    match name {
        "T" => Some(0),
        "1i" => Some(-1),
        s => s.parse().ok(),
    }
}

fn build(venue: &str, layout: &str, walkable: &str, plans: &str, storey: f64) -> Res<Building> {
    let grids = serde_json::from_str::<Walkable>(
        &fs::read_to_string(walkable).map_err(|e| format!("cannot read {walkable}: {e}"))?,
    )
    .map_err(|e| format!("{walkable}: {e}"))?
    .grids;
    let mut names = BTreeMap::new();
    let mut rooms = vec![];
    let mut files: Vec<_> = fs::read_dir(plans)
        .map_err(|e| format!("cannot read {plans}: {e}"))?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
        .collect();
    files.sort();
    for f in files {
        let plan: Plan = serde_json::from_str(&fs::read_to_string(&f).map_err(|e| e.to_string())?)
            .map_err(|e| format!("{}: {e}", f.display()))?;
        let Some(floor) = floor_number(&plan.floor) else {
            continue;
        };
        names.insert(floor, plan.floor.clone());
        for (x, y, code, category) in plan.rooms {
            rooms.push(Room {
                code,
                floor,
                x,
                y,
                category,
            });
        }
    }
    let levels = grids
        .iter()
        .map(|g| Level {
            floor: g.floor,
            name: names
                .get(&g.floor)
                .cloned()
                .unwrap_or_else(|| g.floor.to_string()),
            elevation_m: storey * g.floor as f64,
        })
        .collect();
    let beacons = navigation_replay::read_beacons(Path::new(venue), layout, -60.0, 2.0)?
        .into_iter()
        .map(|b| BeaconRef {
            label: b.label,
            ids: b.ids,
            floor: b.floor,
            x: b.x,
            y: b.y,
            z: b.z,
            p1m: b.p1m,
            n: b.n,
        })
        .collect();
    Ok(Building {
        geometry: Some(Geometry { levels, grids }),
        semantics: Some(Semantics { rooms }),
        references: Some(References {
            beacons,
            wifi_floor: vec![],
        }),
    })
}
