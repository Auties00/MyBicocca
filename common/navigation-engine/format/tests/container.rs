use navigation_format::*;
use rand_chacha::ChaCha8Rng;
use rand_core::{RngCore, SeedableRng};

fn sample() -> DataFile {
    let mut df = DataFile::default();
    for (name, floors) in [("U1", 2), ("U14", 3)] {
        let b = Building {
            geometry: Some(Geometry {
                levels: (0..floors)
                    .map(|f| Level {
                        floor: f,
                        name: if f == 0 { "T".into() } else { f.to_string() },
                        elevation_m: 4.9 * f as f64,
                    })
                    .collect(),
                grids: (0..floors)
                    .map(|f| navigation_core::GridSource {
                        floor: f,
                        x0: -0.5,
                        y0: 0.1,
                        cell: 0.1,
                        width: 20,
                        rows: vec!["8c2s10r".into(), "4.16c".into()],
                    })
                    .collect(),
            }),
            semantics: Some(Semantics {
                rooms: vec![Room {
                    code: "2001".into(),
                    floor: 2,
                    x: 12.3456789,
                    y: 0.1 + 0.2,
                    category: "classroom".into(),
                }],
            }),
            references: Some(References {
                beacons: vec![BeaconRef {
                    label: "B1".into(),
                    ids: vec!["ed:0011:22".into()],
                    floor: 1,
                    x: 2.39,
                    y: 6.19,
                    z: 1.6,
                    p1m: -60.0,
                    n: 2.0,
                }],
                wifi_floor: vec![WifiRef {
                    floor: 2,
                    aps: [("aa:bb:cc:00:11:22".to_string(), -61.0)]
                        .into_iter()
                        .collect(),
                }],
            }),
        };
        df.buildings.insert(name.into(), b);
    }
    df
}

#[test]
fn binary_and_text_convert_both_ways_without_loss() {
    let df = sample();
    let bytes = df.to_bytes();
    assert_eq!(DataFile::from_bytes(&bytes).unwrap(), df);
    let text = df.to_text();
    assert_eq!(DataFile::from_text(&text).unwrap(), df);
    assert_eq!(DataFile::from_text(&text).unwrap().to_bytes(), bytes);
    assert_eq!(DataFile::from_bytes(&bytes).unwrap().to_text(), text);
}

#[test]
fn one_section_is_read_from_the_head_and_its_own_bytes() {
    let df = sample();
    let bytes = df.to_bytes();
    let index = Index::parse(&bytes).unwrap();
    assert_eq!(index.buildings(), ["U1", "U14"]);
    let e = index.find("U14", Layer::Semantics).unwrap();
    // A web reader fetches only up to the end of this section; later sections are absent.
    let upto = (e.offset + e.len) as usize;
    let partial = &bytes[..upto];
    let s: Semantics = read_section(partial, e).unwrap();
    assert_eq!(&s, df.buildings["U14"].semantics.as_ref().unwrap());
    let later = index.find("U14", Layer::References).unwrap();
    assert!(read_section::<References>(partial, later).is_err());
}

#[test]
fn a_flipped_byte_is_reported_not_read() {
    let bytes = sample().to_bytes();
    let index = Index::parse(&bytes).unwrap();
    let e = index.find("U1", Layer::Geometry).unwrap();
    let mut bad = bytes.clone();
    bad[e.offset as usize + 3] ^= 0x20;
    match DataFile::from_bytes(&bad) {
        Err(FormatError::BadChecksum { building, layer }) => {
            assert_eq!((building.as_str(), layer), ("U1", "geometry"))
        }
        other => panic!("{other:?}"),
    }
}

#[test]
fn a_newer_section_fails_clearly() {
    let mut bytes = sample().to_bytes();
    // The first entry's version sits after magic, container version, count, name length, name, layer.
    let at = 8 + 2 + 4 + 2 + "U1".len() + 1;
    bytes[at..at + 2].copy_from_slice(&9u16.to_le_bytes());
    assert!(matches!(
        DataFile::from_bytes(&bytes),
        Err(FormatError::NewerSection { version: 9, .. })
    ));
}

#[test]
fn the_engine_venue_comes_from_the_file() {
    let v = sample().buildings["U14"].venue().unwrap();
    assert_eq!(v.beacons.len(), 1);
    assert_eq!(v.wifi.len(), 1);
    assert!(v.has_floor(2) && v.grid(2).is_some());
}

/// Random corruption and truncation never panic the reader, which runs inside the apps.
#[test]
fn damaged_files_never_panic() {
    let good = sample().to_bytes();
    let mut rng = ChaCha8Rng::seed_from_u64(7);
    for i in 0..20_000 {
        let mut b = good.clone();
        match i % 3 {
            0 => b.truncate((rng.next_u32() as usize) % (good.len() + 1)),
            1 => {
                for _ in 0..1 + rng.next_u32() % 8 {
                    let k = (rng.next_u32() as usize) % b.len();
                    b[k] = rng.next_u32() as u8;
                }
            }
            _ => {
                let k = (rng.next_u32() as usize) % 200.min(b.len());
                b[k] = 0xFF;
            }
        }
        let _ = DataFile::from_bytes(&b);
        let _ = Index::parse(&b);
    }
    let mut junk = vec![0u8; 4096];
    for _ in 0..2_000 {
        rng.fill_bytes(&mut junk);
        junk[..8].copy_from_slice(MAGIC);
        let _ = DataFile::from_bytes(&junk);
    }
}
