use std::fs;
use std::path::PathBuf;

use navigation_replay::*;

fn tmp(name: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("nav-replay-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&d);
    fs::create_dir_all(&d).unwrap();
    d
}

const HEADER: &str =
    "layout,label,beacon_id,alt_ids,floor,x,y,z,wall,tx_power,interval_ms,frames,status\n";

#[test]
fn layouts_parsing() {
    let d = tmp("layouts");
    let mut csv = String::from(HEADER);
    csv += "L1,B1,ed:a:1,aa:bb;cc,T,1.0,2.0,,n,0,100,f,mounted\n";
    csv += "L1,B2,ed:a:2,,1,3.0,4.0,2.5,n,0,100,f,mounted\n";
    csv += "L1,B3,ed:a:3,,1,3.0,4.0,,n,0,100,f,spare\n";
    csv += "L1,B4,ed:a:4,,1,,,,n,0,100,f,mounted\n";
    csv += "L2,B5,ed:a:5,,1,1.0,1.0,,n,0,100,f,mounted\n";
    fs::write(d.join("layouts.csv"), csv).unwrap();
    let b = read_beacons(&d, "L1", -60.0, 2.0).unwrap();
    assert_eq!(b.len(), 2);
    assert_eq!(b[0].floor, 0);
    assert_eq!(b[0].ids, vec!["ed:a:1", "aa:bb", "cc"]);
    assert_eq!(b[0].z, 1.6);
    assert_eq!(b[1].z, 2.5);
}

#[test]
fn keep_every_two() {
    let d = tmp("keep");
    let mut csv = String::from(HEADER);
    for i in [3, 1, 5, 2, 4] {
        csv += &format!("L1,B{i},ed:a:{i},,1,{i}.0,0.0,,n,0,100,f,mounted\n");
    }
    fs::write(d.join("layouts.csv"), csv).unwrap();
    let b = keep_every(read_beacons(&d, "L1", -60.0, 2.0).unwrap(), 2);
    let labels: Vec<_> = b.iter().map(|b| b.label.as_str()).collect();
    assert_eq!(labels, ["B1", "B3", "B5"]);
}

#[test]
fn end_to_end() {
    let root = tmp("e2e");
    let venue = root.join("venue");
    let sess = root.join("sessions").join("s1");
    fs::create_dir_all(&venue).unwrap();
    fs::create_dir_all(&sess).unwrap();
    fs::write(
        venue.join("layouts.csv"),
        format!("{HEADER}L1,B1,ed:a:1,,1,5.0,5.0,,n,0,100,f,mounted\n"),
    )
    .unwrap();
    fs::write(
        root.join("walkable.json"),
        r#"{"areas":[{"floor":1,"vertices":[[0,0],[20,0],[20,20],[0,20]]}]}"#,
    )
    .unwrap();
    fs::write(
        sess.join("manifest.json"),
        r#"{"setup":{"test_id":"E5-01"}}"#,
    )
    .unwrap();
    let mut acc = String::from("t_ns,rx_ns,x,y,z\n");
    let mut gyro = String::from("t_ns,rx_ns,x,y,z\n");
    for i in 0..200 {
        let t = i * 10_000_000i64;
        acc += &format!("{t},{t},0.0,0.0,9.81\n");
        gyro += &format!("{t},{t},0.0,0.0,0.0\n");
    }
    let mut ble = String::from(
        "t_ns,rx_ns,addr,rssi,frame,beacon_id,tx_power_adv,tlm_batt_mv,tlm_temp_c,adv_hex\n",
    );
    for i in 0..5 {
        let t = 100_000_000i64 + i * 400_000_000;
        ble += &format!("{t},{t},aa,-65,ed,ed:a:1,,,,00\n");
    }
    fs::write(sess.join("acc.csv"), acc).unwrap();
    fs::write(sess.join("gyro.csv"), gyro).unwrap();
    fs::write(sess.join("ble.csv"), ble).unwrap();

    let s = |p: PathBuf| p.to_string_lossy().to_string();
    let argv: Vec<String> = [
        "--venue",
        &s(venue),
        "--layout",
        "L1",
        "--walkable",
        &s(root.join("walkable.json")),
        "--sessions",
        &s(root.join("sessions")),
        "--out",
        &s(root.join("out")),
    ]
    .iter()
    .map(|x| x.to_string())
    .collect();
    run(&parse_args(&argv).unwrap()).unwrap();
    let est = fs::read_to_string(root.join("out/s1/est.csv")).unwrap();
    let mut lines = est.lines();
    assert_eq!(
        lines.next().unwrap(),
        "t_ns,x,y,floor,heading,radius68,confidence,bias_db"
    );
    assert!(lines.count() >= 1, "no estimate rows");
}
