/// One raw sensor reading, on the recording phone's monotonic clock (nanoseconds).
///
/// Accelerometer and gyroscope are in the phone's own axes, as Android reports them: at rest the
/// accelerometer reads about +9.81 m/s² pointing up.
#[derive(Clone, Debug, PartialEq)]
pub enum SensorEvent {
    /// m/s², gravity included.
    Accel { t_ns: i64, x: f64, y: f64, z: f64 },
    /// rad/s, calibrated.
    Gyro { t_ns: i64, x: f64, y: f64, z: f64 },
    /// One advertising packet. `id` is the beacon's identity as the recorder writes it,
    /// e.g. `ed:<namespace>:<instance>`.
    Beacon { t_ns: i64, id: String, rssi: f64 },
    /// hPa.
    Pressure { t_ns: i64, hpa: f64 },
    /// Orientation from gyro and accelerometer only (Android `GAME_ROTATION_VECTOR`), as a unit
    /// quaternion from the phone's axes to a frame whose z points up and whose yaw zero is arbitrary.
    /// The platform removes the gyro bias, so when present it is the yaw source.
    GameRotation {
        t_ns: i64,
        x: f64,
        y: f64,
        z: f64,
        w: f64,
    },
    /// One Wi-Fi scan, when it completed: the access points heard, dBm by BSSID. Results the
    /// platform cached from an older scan are left out by the caller.
    WifiScan { t_ns: i64, aps: Vec<(String, f64)> },
}

impl SensorEvent {
    pub fn t_ns(&self) -> i64 {
        match self {
            SensorEvent::Accel { t_ns, .. }
            | SensorEvent::Gyro { t_ns, .. }
            | SensorEvent::Beacon { t_ns, .. }
            | SensorEvent::Pressure { t_ns, .. }
            | SensorEvent::GameRotation { t_ns, .. }
            | SensorEvent::WifiScan { t_ns, .. } => *t_ns,
        }
    }
}
