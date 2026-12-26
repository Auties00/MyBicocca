//! Front end: raw rows in, `Step` and `BeaconWindow` events out.

use std::collections::{BTreeMap, VecDeque};

/// A detected step, stamped at its peak, with the mean yaw over the step.
#[derive(Clone, Debug, PartialEq)]
pub struct Step {
    pub t_ns: i64,
    pub yaw: f64,
    pub amplitude: f64,
}

/// One second of beacon packets: per beacon index, mean dBm and packet count.
#[derive(Clone, Debug, PartialEq)]
pub struct BeaconWindow {
    /// End of the window.
    pub t_ns: i64,
    pub readings: BTreeMap<usize, (f64, u32)>,
}

const NS: f64 = 1e9;
/// Game rotation older than this counts as stopped.
const GAME_ROTATION_STALE_NS: i64 = 500_000_000;
/// After a longer jump in time, the windows in between are skipped instead of emitted one by one.
const MAX_CATCH_UP_WINDOWS: i64 = 5;

/// Up vector from the low-passed accelerometer, and yaw as the integral of the rotation rate
/// about it, with the gyro bias re-estimated whenever the phone lies still.
pub struct YawTracker {
    up: Option<[f64; 3]>,
    last_acc_ns: Option<i64>,
    last_gyro_ns: Option<i64>,
    pub yaw: f64,
    bias: f64,
    /// (t, |a|, ω_v) over the last 2 s, for the stillness check.
    still_win: VecDeque<(i64, f64, f64)>,
    last_step_ns: i64,
    up_tau_s: f64,
    last_q: Option<[f64; 4]>,
    last_q_ns: Option<i64>,
}

impl YawTracker {
    pub fn new() -> Self {
        YawTracker {
            up: None,
            last_acc_ns: None,
            last_gyro_ns: None,
            yaw: 0.0,
            bias: 0.0,
            still_win: VecDeque::new(),
            last_step_ns: i64::MIN / 2,
            up_tau_s: 0.5,
            last_q: None,
            last_q_ns: None,
        }
    }

    pub fn on_accel(&mut self, t: i64, a: [f64; 3]) {
        let up = match (self.up, self.last_acc_ns) {
            (Some(u), Some(t0)) => {
                let dt = ((t - t0) as f64 / NS).max(0.0);
                let k = dt / (self.up_tau_s + dt);
                [
                    u[0] + k * (a[0] - u[0]),
                    u[1] + k * (a[1] - u[1]),
                    u[2] + k * (a[2] - u[2]),
                ]
            }
            _ => a,
        };
        self.up = Some(up);
        self.last_acc_ns = Some(t);
        let mag = libm::sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
        self.still_win.push_back((t, mag, f64::NAN));
        self.trim(t);
    }

    pub fn on_gyro(&mut self, t: i64, w: [f64; 3]) {
        if self.game_rotation_live(t) {
            self.last_gyro_ns = Some(t);
            return;
        }
        let Some(u) = self.up else { return };
        let n = libm::sqrt(u[0] * u[0] + u[1] * u[1] + u[2] * u[2]);
        if n < 1e-6 {
            return;
        }
        let wv = (w[0] * u[0] + w[1] * u[1] + w[2] * u[2]) / n;
        if let Some(t0) = self.last_gyro_ns {
            let dt = ((t - t0) as f64 / NS).clamp(0.0, 0.1);
            self.yaw += (wv - self.bias) * dt;
        }
        self.last_gyro_ns = Some(t);
        self.still_win.push_back((t, f64::NAN, wv));
        self.trim(t);
        self.maybe_update_bias(t);
    }

    /// Yaw from the platform's game rotation vector: the twist about world up between consecutive
    /// orientations, accumulated, so it works whatever way the phone is held. While it keeps
    /// arriving the gyro integration pauses; after a gap the gyro takes over again.
    pub fn on_game_rotation(&mut self, t: i64, q: [f64; 4]) {
        let fresh = self.game_rotation_live(t);
        if let (true, Some(p)) = (fresh, self.last_q) {
            // delta = q * conj(p), expressed in the world frame; its twist about z is the yaw change.
            let (x1, y1, z1, w1) = (q[0], q[1], q[2], q[3]);
            let (x2, y2, z2, w2) = (-p[0], -p[1], -p[2], p[3]);
            let dw = w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2;
            let dz = w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2;
            let d = 2.0 * libm::atan2(dz, dw);
            self.yaw += crate::maths::wrap_angle(d);
        }
        self.last_q = Some(q);
        self.last_q_ns = Some(t);
    }

    fn game_rotation_live(&self, t: i64) -> bool {
        self.last_q_ns
            .is_some_and(|tq| t - tq <= GAME_ROTATION_STALE_NS)
    }

    pub fn note_step(&mut self, t: i64) {
        self.last_step_ns = t;
    }

    fn trim(&mut self, t: i64) {
        while let Some(&(t0, _, _)) = self.still_win.front() {
            if t - t0 > 2 * 1_000_000_000 {
                self.still_win.pop_front();
            } else {
                break;
            }
        }
    }

    fn maybe_update_bias(&mut self, t: i64) {
        if t - self.last_step_ns < 2 * 1_000_000_000 {
            return;
        }
        let Some(&(t0, _, _)) = self.still_win.front() else {
            return;
        };
        if t - t0 < 1_900_000_000 {
            return;
        }
        let (mut n, mut s, mut s2, mut nw, mut sw) = (0.0, 0.0, 0.0, 0.0, 0.0);
        for &(_, m, wv) in &self.still_win {
            if !m.is_nan() {
                n += 1.0;
                s += m;
                s2 += m * m;
            }
            if !wv.is_nan() {
                nw += 1.0;
                sw += wv;
            }
        }
        if n < 10.0 || nw < 10.0 {
            return;
        }
        let var = (s2 / n - (s / n) * (s / n)).max(0.0);
        if libm::sqrt(var) < 0.05 {
            self.bias = sw / nw;
        }
    }
}

impl Default for YawTracker {
    fn default() -> Self {
        Self::new()
    }
}

/// 2nd-order Butterworth low-pass as a biquad, designed for a fixed sample rate.
struct Biquad {
    b: [f64; 3],
    a: [f64; 2],
    x: [f64; 2],
    y: [f64; 2],
}

impl Biquad {
    fn lowpass(fc: f64, fs: f64) -> Self {
        let k = libm::tan(core::f64::consts::PI * fc / fs);
        let q = core::f64::consts::FRAC_1_SQRT_2;
        let norm = 1.0 / (1.0 + k / q + k * k);
        let b0 = k * k * norm;
        Biquad {
            b: [b0, 2.0 * b0, b0],
            a: [2.0 * (k * k - 1.0) * norm, (1.0 - k / q + k * k) * norm],
            x: [0.0; 2],
            y: [0.0; 2],
        }
    }

    fn run(&mut self, v: f64) -> f64 {
        let y = self.b[0] * v + self.b[1] * self.x[0] + self.b[2] * self.x[1]
            - self.a[0] * self.y[0]
            - self.a[1] * self.y[1];
        self.x = [v, self.x[0]];
        self.y = [y, self.y[0]];
        y
    }
}

#[derive(Clone, Debug)]
pub struct StepConfig {
    /// The least a peak must rise above the mean acceleration, m/s².
    pub min_peak: f64,
    /// A higher peak is the phone being shaken or knocked, not a step, m/s².
    pub max_peak: f64,
    /// Steps in a row before a walk counts; they are then all reported at once.
    pub confirm: usize,
}

impl Default for StepConfig {
    fn default() -> Self {
        // Of 5400 steps recorded in U14, 99.9% peak under 11.5; shakes reach 20 to 40.
        StepConfig {
            min_peak: 0.6,
            max_peak: 15.0,
            confirm: 3,
        }
    }
}

/// Longest gap between two steps of one walk.
const MAX_STEP_GAP_NS: i64 = 1_500_000_000;

/// Peak detector on the band-limited acceleration magnitude.
pub struct StepDetector {
    cfg: StepConfig,
    fs: Option<f64>,
    warmup: Vec<i64>,
    lp: Option<Biquad>,
    mean_win: VecDeque<(i64, f64)>,
    mean_sum: f64,
    std_win: VecDeque<(i64, f64)>,
    prev: [(i64, f64); 2],
    /// Peak waiting for its following minimum: (t, value, threshold).
    pending: Option<(i64, f64, f64)>,
    pending_min: f64,
    last_step_ns: Option<i64>,
    /// The first steps after a pause, until there are enough to call it walking.
    held: Vec<Step>,
    walking: bool,
    yaw_hist: VecDeque<(i64, f64)>,
}

impl StepDetector {
    pub fn new(cfg: StepConfig) -> Self {
        StepDetector {
            cfg,
            fs: None,
            warmup: Vec::new(),
            lp: None,
            mean_win: VecDeque::new(),
            mean_sum: 0.0,
            std_win: VecDeque::new(),
            prev: [(0, 0.0); 2],
            pending: None,
            pending_min: f64::INFINITY,
            last_step_ns: None,
            held: Vec::new(),
            walking: false,
            yaw_hist: VecDeque::new(),
        }
    }

    /// Feed one accelerometer sample with the current yaw; returns the steps it confirms.
    pub fn on_accel(&mut self, t: i64, a: [f64; 3], yaw: f64) -> Vec<Step> {
        self.yaw_hist.push_back((t, yaw));
        while let Some(&(t0, _)) = self.yaw_hist.front() {
            if t - t0 > 3 * 1_000_000_000 {
                self.yaw_hist.pop_front();
            } else {
                break;
            }
        }
        let mag = libm::sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
        if self.fs.is_none() {
            self.warmup.push(t);
            if self.warmup.len() < 50 {
                return vec![];
            }
            let mut dts: Vec<i64> = self
                .warmup
                .windows(2)
                .map(|w| w[1] - w[0])
                .filter(|d| *d > 0)
                .collect();
            dts.sort_unstable();
            let dt = dts.get(dts.len() / 2).copied().unwrap_or(10_000_000) as f64 / NS;
            let fs = (1.0 / dt).clamp(20.0, 1000.0);
            self.fs = Some(fs);
            self.lp = Some(Biquad::lowpass(3.0, fs));
        }
        self.mean_win.push_back((t, mag));
        self.mean_sum += mag;
        while let Some(&(t0, v)) = self.mean_win.front() {
            if t - t0 > 1_000_000_000 {
                self.mean_sum -= v;
                self.mean_win.pop_front();
            } else {
                break;
            }
        }
        let centred = mag - self.mean_sum / self.mean_win.len() as f64;
        let f = self.lp.as_mut().unwrap().run(centred);
        self.std_win.push_back((t, f));
        while let Some(&(t0, _)) = self.std_win.front() {
            if t - t0 > 2 * 1_000_000_000 {
                self.std_win.pop_front();
            } else {
                break;
            }
        }

        let mut out = Vec::new();
        if let Some((tp, vp, thr)) = self.pending {
            self.pending_min = self.pending_min.min(f);
            if vp - self.pending_min >= thr {
                self.pending = None;
                out.extend(self.accept(tp, vp - self.pending_min));
            } else if t - tp > 500_000_000 {
                self.pending = None;
            }
        }

        let [(t1, v1), (_, v2)] = self.prev;
        if v1 > v2 && v1 >= f && self.pending.is_none() {
            let n = self.std_win.len() as f64;
            let m = self.std_win.iter().map(|p| p.1).sum::<f64>() / n;
            let sd = libm::sqrt(
                self.std_win
                    .iter()
                    .map(|p| (p.1 - m) * (p.1 - m))
                    .sum::<f64>()
                    / n,
            );
            let thr = self.cfg.min_peak.max(0.5 * sd);
            let gap_ok = self.last_step_ns.is_none_or(|ls| t1 - ls >= 300_000_000);
            if v1 > self.cfg.max_peak {
                self.held.clear();
                self.walking = false;
                self.last_step_ns = None;
            } else if v1 > thr && gap_ok {
                self.pending = Some((t1, v1, thr));
                self.pending_min = f;
            }
        }
        self.prev = [(t, f), (t1, v1)];
        out
    }

    fn mean_yaw(&self, from: i64, to: i64) -> f64 {
        let (mut s, mut n) = (0.0, 0.0);
        for &(t, y) in &self.yaw_hist {
            if t >= from && t <= to {
                s += y;
                n += 1.0;
            }
        }
        if n > 0.0 {
            s / n
        } else {
            self.yaw_hist.back().map_or(0.0, |p| p.1)
        }
    }

    fn accept(&mut self, t: i64, amplitude: f64) -> Vec<Step> {
        let prev = self
            .last_step_ns
            .replace(t)
            .filter(|p| t - p <= MAX_STEP_GAP_NS);
        if prev.is_none() {
            self.held.clear();
            self.walking = false;
        }
        self.held.push(Step {
            t_ns: t,
            yaw: self.mean_yaw(prev.unwrap_or(t - 600_000_000), t),
            amplitude,
        });
        self.walking |= self.held.len() >= self.cfg.confirm;
        if self.walking {
            core::mem::take(&mut self.held)
        } else {
            vec![]
        }
    }
}

impl Default for StepDetector {
    fn default() -> Self {
        Self::new(StepConfig::default())
    }
}

/// Groups packets per beacon in 1 s windows aligned to whole seconds of the clock.
pub struct BeaconAggregator {
    window_end: Option<i64>,
    acc: BTreeMap<usize, (f64, u32)>,
}

impl BeaconAggregator {
    pub fn new() -> Self {
        BeaconAggregator {
            window_end: None,
            acc: BTreeMap::new(),
        }
    }

    /// Call with every event time so windows close even when no packet arrives.
    pub fn advance(&mut self, t: i64) -> Vec<BeaconWindow> {
        let mut out = Vec::new();
        let end = match self.window_end {
            Some(e) => e,
            None => {
                self.window_end = Some((t / 1_000_000_000 + 1) * 1_000_000_000);
                return out;
            }
        };
        let mut e = end;
        if t - e >= MAX_CATCH_UP_WINDOWS * 1_000_000_000 {
            // A jump in time: close the open window, then resume at the window holding `t`.
            let readings = core::mem::take(&mut self.acc)
                .into_iter()
                .map(|(k, (sum, n))| (k, (sum / n as f64, n)))
                .collect();
            out.push(BeaconWindow { t_ns: e, readings });
            e = (t / 1_000_000_000) * 1_000_000_000;
        }
        while t >= e {
            let readings = core::mem::take(&mut self.acc)
                .into_iter()
                .map(|(k, (sum, n))| (k, (sum / n as f64, n)))
                .collect();
            out.push(BeaconWindow { t_ns: e, readings });
            e += 1_000_000_000;
        }
        self.window_end = Some(e);
        out
    }

    pub fn on_packet(&mut self, beacon: usize, rssi: f64) {
        if !rssi.is_finite() {
            return;
        }
        let e = self.acc.entry(beacon).or_insert((0.0, 0));
        e.0 += rssi;
        e.1 += 1;
    }
}

impl Default for BeaconAggregator {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 100 Hz walking-like signal: 2 steps/s of 2 m/s² bumps on gravity.
    #[test]
    fn counts_synthetic_steps() {
        let mut d = StepDetector::default();
        let mut steps = 0;
        for i in 0..2000 {
            let t = i as i64 * 10_000_000;
            let s = i as f64 / 100.0;
            let z = 9.81 + 2.0 * libm::sin(core::f64::consts::TAU * 2.0 * s);
            steps += d.on_accel(t, [0.0, 0.0, z], 0.0).len();
        }
        // 20 s at 2 Hz = 40 steps, minus the warm-up and the held first step.
        assert!((35..=41).contains(&steps), "steps = {steps}");
    }

    /// Steps found in `seconds` of a 2 Hz bounce of `amplitude` m/s², at 100 Hz after 3 s at rest.
    fn steps_in(d: &mut StepDetector, from_s: i64, seconds: f64, amplitude: f64) -> Vec<Step> {
        let mut out = Vec::new();
        for i in 0..1000 {
            let s = i as f64 / 100.0 - 3.0;
            let bounce = if (0.0..seconds).contains(&s) {
                amplitude * libm::sin(core::f64::consts::TAU * 2.0 * s)
            } else {
                0.0
            };
            let t = from_s * 1_000_000_000 + i as i64 * 10_000_000;
            out.extend(d.on_accel(t, [0.0, 0.0, 9.81 + bounce], 0.0));
        }
        out
    }

    #[test]
    fn two_bumps_are_not_a_walk_but_a_few_strides_all_count() {
        let mut d = StepDetector::default();
        assert!(steps_in(&mut d, 0, 1.0, 2.5).is_empty());
        let n = steps_in(&mut d, 10, 3.0, 2.5).len();
        assert!((5..=6).contains(&n), "steps = {n}");
    }

    #[test]
    fn shaking_the_phone_is_not_walking() {
        let mut d = StepDetector::default();
        let n = steps_in(&mut d, 0, 4.0, 40.0).len();
        assert!(n <= 1, "steps = {n}");
        let n = steps_in(&mut d, 10, 4.0, 2.5).len();
        assert!((7..=8).contains(&n), "steps = {n}");
    }

    #[test]
    fn yaw_integrates_about_up() {
        let mut y = YawTracker::new();
        for i in 0..100 {
            let t = i as i64 * 10_000_000;
            y.on_accel(t, [0.0, 0.0, 9.81]);
            y.on_gyro(t, [0.0, 0.0, 1.0]);
        }
        assert!((y.yaw - 0.99).abs() < 0.02, "yaw = {}", y.yaw);
    }

    #[test]
    fn windows_align_to_seconds() {
        let mut a = BeaconAggregator::new();
        assert!(a.advance(1_200_000_000).is_empty());
        a.on_packet(3, -60.0);
        a.on_packet(3, -70.0);
        let w = a.advance(2_100_000_000);
        assert_eq!(w.len(), 1);
        assert_eq!(w[0].t_ns, 2_000_000_000);
        assert_eq!(w[0].readings[&3], (-65.0, 2));
    }
}

#[cfg(test)]
mod fix_tests {
    use super::*;

    #[test]
    fn gyro_takes_over_when_game_rotation_stops() {
        let mut y = YawTracker::new();
        y.on_accel(0, [0.0, 0.0, 9.81]);
        y.on_game_rotation(0, [0.0, 0.0, 0.0, 1.0]);
        y.on_gyro(100_000_000, [0.0, 0.0, 1.0]);
        assert_eq!(y.yaw, 0.0, "gyro ignored while game rotation is live");
        for i in 0..100 {
            let t = 1_000_000_000 + i as i64 * 10_000_000;
            y.on_accel(t, [0.0, 0.0, 9.81]);
            y.on_gyro(t, [0.0, 0.0, 1.0]);
        }
        assert!(y.yaw > 0.9, "yaw = {}", y.yaw);
    }

    #[test]
    fn a_jump_in_time_skips_the_empty_windows() {
        let mut a = BeaconAggregator::new();
        a.advance(1_200_000_000);
        a.on_packet(1, -60.0);
        a.on_packet(1, f64::NAN);
        let w = a.advance(3_600_000_000_000);
        assert_eq!(w.len(), 2);
        assert_eq!(w[0].readings[&1], (-60.0, 1));
        assert_eq!(w[1].t_ns, 3_600_000_000_000);
    }
}
