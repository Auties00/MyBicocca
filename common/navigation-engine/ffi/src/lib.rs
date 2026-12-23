//! JNI bridge for Android clients: one engine per handle, fed raw events, polled for the latest
//! estimate.

use std::sync::Mutex;

use jni::objects::{JClass, JDoubleArray, JString};
use jni::sys::{jboolean, jdouble, jlong, JNI_FALSE, JNI_TRUE};
use jni::JNIEnv;
use navigation_core::{
    Beacon, Engine, EngineConfig, Estimate, FloorGrid, GridSource, SensorEvent, Venue, WalkableArea,
};
use serde::Deserialize;

#[derive(Deserialize)]
struct BeaconJson {
    label: String,
    ids: Vec<String>,
    floor: i32,
    x: f64,
    y: f64,
    #[serde(default = "default_z")]
    z: f64,
    #[serde(default = "default_p1m")]
    p1m: f64,
    #[serde(default = "default_n")]
    n: f64,
}

fn default_z() -> f64 {
    1.6
}
fn default_p1m() -> f64 {
    -60.0
}
fn default_n() -> f64 {
    2.0
}

#[derive(Deserialize)]
struct AreaJson {
    floor: i32,
    vertices: Vec<[f64; 2]>,
}

#[derive(Deserialize, Default)]
struct WalkableJson {
    #[serde(default)]
    areas: Vec<AreaJson>,
    #[serde(default)]
    grids: Vec<GridSource>,
}

/// One running engine.
pub struct Session {
    engine: Engine,
}

impl Session {
    /// Builds a session from the beacons and walkable areas as JSON (see the Lab client).
    pub fn from_json(beacons: &str, walkable: &str, seed: u64) -> Result<Session, String> {
        let beacons: Vec<BeaconJson> = serde_json::from_str(beacons).map_err(|e| e.to_string())?;
        let walkable: WalkableJson = if walkable.trim().is_empty() {
            WalkableJson::default()
        } else {
            serde_json::from_str(walkable).map_err(|e| e.to_string())?
        };
        let beacons = beacons
            .into_iter()
            .map(|b| Beacon {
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
        let grids = walkable
            .grids
            .iter()
            .map(FloorGrid::from_source)
            .collect::<Result<Vec<_>, _>>()?;
        let areas = walkable
            .areas
            .into_iter()
            .map(|a| WalkableArea {
                floor: a.floor,
                vertices: a.vertices.into_iter().map(|v| (v[0], v[1])).collect(),
            })
            .collect();
        Ok(Session {
            engine: Engine::new(
                Venue::new(beacons, areas).with_grids(grids),
                EngineConfig::default(),
                seed,
            ),
        })
    }

    pub fn push(&mut self, ev: &SensorEvent) {
        self.engine.push(ev);
    }

    pub fn latest(&self) -> Option<Estimate> {
        self.engine.current()
    }

    pub fn shown(&mut self) -> Option<Estimate> {
        self.engine.display()
    }

    pub fn steps(&self) -> u64 {
        self.engine.steps_taken()
    }
}

fn with<R>(handle: jlong, f: impl FnOnce(&mut Session) -> R) -> Option<R> {
    if handle == 0 {
        return None;
    }
    // SAFETY: the handle came from `create` and is freed only by `destroy`.
    let m = unsafe { &*(handle as *const Mutex<Session>) };
    m.lock().ok().map(|mut s| f(&mut s))
}

fn string(env: &mut JNIEnv, s: &JString) -> String {
    env.get_string(s).map(|v| v.into()).unwrap_or_default()
}

#[no_mangle]
pub extern "system" fn Java_it_unimib_indoornav_lab_nav_NativeEngine_create(
    mut env: JNIEnv,
    _class: JClass,
    beacons: JString,
    walkable: JString,
    seed: jlong,
) -> jlong {
    let (b, w) = (string(&mut env, &beacons), string(&mut env, &walkable));
    match Session::from_json(&b, &w, seed as u64) {
        Ok(s) => Box::into_raw(Box::new(Mutex::new(s))) as jlong,
        Err(e) => {
            let _ = env.throw_new("java/lang/IllegalArgumentException", e);
            0
        }
    }
}

#[no_mangle]
pub extern "system" fn Java_it_unimib_indoornav_lab_nav_NativeEngine_destroy(
    _env: JNIEnv,
    _class: JClass,
    handle: jlong,
) {
    if handle != 0 {
        // SAFETY: see `with`; the client calls this once.
        drop(unsafe { Box::from_raw(handle as *mut Mutex<Session>) });
    }
}

#[no_mangle]
pub extern "system" fn Java_it_unimib_indoornav_lab_nav_NativeEngine_pushAccel(
    _env: JNIEnv,
    _class: JClass,
    handle: jlong,
    t_ns: jlong,
    x: jdouble,
    y: jdouble,
    z: jdouble,
) {
    with(handle, |s| s.push(&SensorEvent::Accel { t_ns, x, y, z }));
}

#[no_mangle]
pub extern "system" fn Java_it_unimib_indoornav_lab_nav_NativeEngine_pushGyro(
    _env: JNIEnv,
    _class: JClass,
    handle: jlong,
    t_ns: jlong,
    x: jdouble,
    y: jdouble,
    z: jdouble,
) {
    with(handle, |s| s.push(&SensorEvent::Gyro { t_ns, x, y, z }));
}

#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub extern "system" fn Java_it_unimib_indoornav_lab_nav_NativeEngine_pushGameRotation(
    _env: JNIEnv,
    _class: JClass,
    handle: jlong,
    t_ns: jlong,
    x: jdouble,
    y: jdouble,
    z: jdouble,
    w: jdouble,
) {
    with(handle, |s| {
        s.push(&SensorEvent::GameRotation { t_ns, x, y, z, w })
    });
}

#[no_mangle]
pub extern "system" fn Java_it_unimib_indoornav_lab_nav_NativeEngine_pushPressure(
    _env: JNIEnv,
    _class: JClass,
    handle: jlong,
    t_ns: jlong,
    hpa: jdouble,
) {
    with(handle, |s| s.push(&SensorEvent::Pressure { t_ns, hpa }));
}

#[no_mangle]
pub extern "system" fn Java_it_unimib_indoornav_lab_nav_NativeEngine_pushBeacon(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    t_ns: jlong,
    id: JString,
    rssi: jdouble,
) {
    let id = string(&mut env, &id);
    with(handle, |s| s.push(&SensorEvent::Beacon { t_ns, id, rssi }));
}

/// Fills `out` with t_ns, x, y, floor, heading (NaN when unknown), radius68, confidence, bias_db,
/// steps, then the position to draw: x, y, floor. A shorter `out` gets the first values only.
/// False while there is no estimate yet.
#[no_mangle]
pub extern "system" fn Java_it_unimib_indoornav_lab_nav_NativeEngine_latest(
    env: JNIEnv,
    _class: JClass,
    handle: jlong,
    out: JDoubleArray,
) -> jboolean {
    let v = with(handle, |s| {
        let shown = s.shown()?;
        s.latest().map(|e| {
            [
                e.t_ns as f64,
                e.x,
                e.y,
                e.floor as f64,
                e.heading.unwrap_or(f64::NAN),
                e.radius68,
                e.confidence,
                e.bias_db,
                s.steps() as f64,
                shown.x,
                shown.y,
                shown.floor as f64,
            ]
        })
    })
    .flatten();
    let len = env.get_array_length(&out).unwrap_or(0).max(0) as usize;
    match v {
        Some(vals)
            if env
                .set_double_array_region(&out, 0, &vals[..len.min(vals.len())])
                .is_ok() =>
        {
            JNI_TRUE
        }
        _ => JNI_FALSE,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_from_json_and_answers() {
        let beacons = r#"[{"label":"B1","ids":["ed:a:1"],"floor":1,"x":2.0,"y":7.0},
                          {"label":"B2","ids":["ed:a:2"],"floor":1,"x":10.0,"y":7.0}]"#;
        let mut s = Session::from_json(beacons, "", 1).unwrap();
        for k in 0..30 {
            let t = k * 100_000_000;
            s.push(&SensorEvent::Beacon {
                t_ns: t,
                id: "ed:a:1".into(),
                rssi: -62.0,
            });
        }
        let e = s.latest().expect("estimate");
        assert!((e.x - 2.0).abs() < 6.0, "x = {}", e.x);
        assert_eq!(s.shown().expect("shown").floor, e.floor);
    }
}
