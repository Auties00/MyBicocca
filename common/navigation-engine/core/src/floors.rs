//! Floor changes from the barometer. Absolute pressure drifts by a full storey in about ten minutes,
//! a phone warming up or cooling down drifts by several in one, and squeezing a sealed phone makes
//! spikes of a storey or more. So a change only counts when the height leaves one steady level and
//! settles on another.

use std::collections::VecDeque;

#[derive(Clone, Debug)]
pub struct FloorDetectorConfig {
    /// Assumed height of one storey, metres.
    pub storey_m: f64,
    /// Share of a storey that counts as having changed floor.
    pub trigger: f64,
    /// The level is steady while the last [`STEADY_BINS`] seconds stay within this range, metres.
    pub steady_m: f64,
    /// A steady level replaces the old one after this long, seconds. A shorter pause, as on a
    /// landing, keeps the height already climbed.
    pub adopt_s: f64,
    /// Nobody rides or climbs longer than this without a steady second in between.
    pub max_motion_s: f64,
}

impl Default for FloorDetectorConfig {
    fn default() -> Self {
        FloorDetectorConfig {
            storey_m: 4.0,
            trigger: 0.6,
            steady_m: 0.2,
            adopt_s: 10.0,
            max_motion_s: 60.0,
        }
    }
}

const BIN_NS: i64 = 1_000_000_000;
const STEADY_BINS: usize = 5;
const GAP_NS: i64 = 4_000_000_000;

pub struct FloorDetector {
    cfg: FloorDetectorConfig,
    bin_end: Option<i64>,
    bin: Vec<f64>,
    heights: VecDeque<f64>,
    /// The steady level of the floor the phone is on; None until there has been one.
    level: Option<f64>,
    steady_s: f64,
    moving_s: f64,
}

/// Height above the 1013.25 hPa level in the standard atmosphere, metres.
fn altitude(hpa: f64) -> f64 {
    44_330.0 * (1.0 - libm::pow(hpa / 1013.25, 0.190_3))
}

impl FloorDetector {
    pub fn new(cfg: FloorDetectorConfig) -> Self {
        FloorDetector {
            cfg,
            bin_end: None,
            bin: Vec::new(),
            heights: VecDeque::new(),
            level: None,
            steady_s: 0.0,
            moving_s: 0.0,
        }
    }

    /// Returns how many floors the phone has just gone up (positive) or down, once it has arrived.
    pub fn on_pressure(&mut self, t: i64, hpa: f64) -> Option<i32> {
        if !(300.0..1200.0).contains(&hpa) {
            return None;
        }
        let end = *self.bin_end.get_or_insert(t + BIN_NS);
        let mut out = None;
        if t >= end {
            if !self.bin.is_empty() {
                self.bin.sort_by(|a, b| a.total_cmp(b));
                out = self.on_height(altitude(self.bin[self.bin.len() / 2]));
            }
            if t - end > GAP_NS {
                self.heights.clear();
                self.level = None;
            }
            self.bin.clear();
            self.bin_end = Some(t + BIN_NS);
        }
        self.bin.push(hpa);
        out
    }

    fn on_height(&mut self, h: f64) -> Option<i32> {
        self.heights.push_back(h);
        if self.heights.len() > STEADY_BINS {
            self.heights.pop_front();
        }
        let (lo, hi) = self
            .heights
            .iter()
            .fold((f64::MAX, f64::MIN), |(lo, hi), v| (lo.min(*v), hi.max(*v)));
        if self.heights.len() < STEADY_BINS || hi - lo > self.cfg.steady_m {
            self.steady_s = 0.0;
            self.moving_s += BIN_NS as f64 / 1e9;
            if self.moving_s > self.cfg.max_motion_s {
                self.level = None;
            }
            return None;
        }
        let arrived = self.moving_s > 0.0;
        self.moving_s = 0.0;
        self.steady_s += BIN_NS as f64 / 1e9;
        let here = (lo + hi) / 2.0;
        let level = *self.level.get_or_insert(here);
        if arrived {
            let up = here - level;
            let n = (up.abs() / self.cfg.storey_m + 1.0 - self.cfg.trigger) as i32;
            if n > 0 {
                self.level = Some(here);
                return Some(if up > 0.0 { n } else { -n });
            }
        }
        if self.steady_s >= self.cfg.adopt_s {
            self.level = Some(here);
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Feeds a height profile in metres, sampled at 10 Hz, and returns the floor changes reported.
    fn run(height_at: impl Fn(f64) -> f64, seconds: usize) -> Vec<i32> {
        let mut d = FloorDetector::new(FloorDetectorConfig::default());
        (0..seconds * 10)
            .filter_map(|i| {
                let s = i as f64 / 10.0;
                let hpa = 990.0 - height_at(s) / 8.5 + 0.01 * libm::sin(37.0 * s);
                d.on_pressure((s * 1e9) as i64, hpa)
            })
            .collect()
    }

    fn ramp(s: f64, from: f64, to: f64, h: f64) -> f64 {
        h * ((s - from) / (to - from)).clamp(0.0, 1.0)
    }

    #[test]
    fn one_flight_up_and_back_down() {
        let h = |s| ramp(s, 20.0, 38.0, 3.8) - ramp(s, 80.0, 96.0, 3.8);
        assert_eq!(run(h, 140), [1, -1]);
    }

    #[test]
    fn a_pause_on_the_landing_still_counts() {
        let h = |s| ramp(s, 20.0, 28.0, 1.9) + ramp(s, 35.0, 43.0, 1.9);
        assert_eq!(run(h, 80), [1]);
    }

    #[test]
    fn a_lift_over_three_floors() {
        assert_eq!(run(|s| ramp(s, 20.0, 32.0, 11.4), 60), [3]);
    }

    #[test]
    fn drift_is_not_a_floor_change() {
        // 0.06 hPa a minute for ten minutes: five metres, all of it drift.
        assert_eq!(run(|s| s / 60.0 * 0.5, 600), []);
    }

    #[test]
    fn a_phone_just_off_the_charger_is_not_a_lift() {
        // 2.6 hPa recovered with a time constant of 20 s, and of 90 s.
        for tau in [20.0, 90.0] {
            assert_eq!(run(|s| 22.0 * libm::exp(-s / tau), 400), []);
        }
    }

    #[test]
    fn squeezing_the_phone_into_a_pocket_is_not_a_floor_change() {
        let h = |s: f64| match s as i64 {
            20 | 21 => -3.5,
            22 | 23 => 4.0,
            24 => -1.5,
            _ => 0.0,
        };
        assert_eq!(run(h, 60), []);
    }
}
