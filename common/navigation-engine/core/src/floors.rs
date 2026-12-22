//! Floor changes from the barometer. Absolute pressure drifts by a full storey in about ten minutes,
//! a phone warming up or cooling down drifts by several in one, and squeezing a sealed phone makes
//! spikes of a storey or more. So a change only counts when the height leaves one level and settles
//! on another: either standing still, as in a lift, or while walking on, as off a flight of stairs.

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
    /// While walking, the height may wander this share of a storey around the floor's level
    /// before it counts as leaving it.
    pub walk_band: f64,
    /// While walking, the height has arrived once its smoothed value stays within this range for
    /// [`WALK_SETTLE_BINS`] seconds, metres.
    pub walk_settle_m: f64,
    /// Steps needed during a change seen while walking: a phone cooling down takes none.
    pub walk_min_steps: u32,
    /// Share of a storey the smoothed height must have moved in the [`WALK_ARRIVE_BINS`] seconds
    /// before it settled. Stairs and lifts stop abruptly; a phone cooling down slows down gradually.
    pub walk_arrive: f64,
    /// The most one step on the stairs can climb, metres. Faster changes while walking are drift.
    pub walk_max_rise_m: f64,
}

impl Default for FloorDetectorConfig {
    fn default() -> Self {
        FloorDetectorConfig {
            // Measured on U14's lift and main staircase, 21 Dec 2026.
            storey_m: 4.9,
            trigger: 0.6,
            steady_m: 0.2,
            adopt_s: 10.0,
            max_motion_s: 60.0,
            walk_band: 0.4,
            walk_settle_m: 0.4,
            walk_min_steps: 8,
            walk_arrive: 0.25,
            walk_max_rise_m: 0.22,
        }
    }
}

const BIN_NS: i64 = 1_000_000_000;
const STEADY_BINS: usize = 5;
const GAP_NS: i64 = 4_000_000_000;
const WALK_SETTLE_BINS: usize = 6;
const WALK_ARRIVE_BINS: usize = 12;
/// A change is reported this many seconds after the stairs end at most: smoothing plus settling.
const LATE_BINS: usize = STEADY_BINS + WALK_SETTLE_BINS;
/// How fast the walking level follows drift, per second: slow enough that a climb outruns it.
const WALK_FOLLOW: f64 = 0.02;

/// A departure from the walking level that has not settled yet.
struct Excursion {
    from: f64,
    seconds: f64,
    steps: u32,
}

pub struct FloorDetector {
    cfg: FloorDetectorConfig,
    bin_end: Option<i64>,
    bin: Vec<f64>,
    heights: VecDeque<f64>,
    /// The steady level of the floor the phone is on; None until there has been one.
    level: Option<f64>,
    steady_s: f64,
    moving_s: f64,
    /// The level the smoothed height wanders around while walking.
    walk_level: Option<f64>,
    smoothed: VecDeque<f64>,
    excursion: Option<Excursion>,
    steps_in_bin: u32,
    late_steps: VecDeque<u32>,
    last_span_s: f64,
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
            walk_level: None,
            smoothed: VecDeque::new(),
            excursion: None,
            steps_in_bin: 0,
            late_steps: VecDeque::new(),
            last_span_s: 0.0,
        }
    }

    /// How long before the latest reported change the height began to leave the old floor, seconds.
    pub fn last_change_span_s(&self) -> f64 {
        self.last_span_s
    }

    /// Steps taken in the last seconds, by which a just-reported change lags behind the stairs.
    pub fn recent_steps(&self) -> u32 {
        self.late_steps.iter().sum()
    }

    /// A step taken by the walker.
    pub fn on_step(&mut self) {
        self.steps_in_bin += 1;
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
                self.walk_level = None;
                self.smoothed.clear();
                self.excursion = None;
            }
            self.bin.clear();
            self.bin_end = Some(t + BIN_NS);
        }
        self.bin.push(hpa);
        out
    }

    fn on_height(&mut self, h: f64) -> Option<i32> {
        let still = self.on_height_still(h);
        let walking = self.on_height_walking();
        self.late_steps.push_back(self.steps_in_bin);
        if self.late_steps.len() > LATE_BINS {
            self.late_steps.pop_front();
        }
        self.steps_in_bin = 0;
        let change = still.or(walking)?;
        // Both rules restart from where the phone is now, so one change is never reported twice.
        let here = *self.smoothed.back()?;
        self.level = Some(self.heights.back().copied().unwrap_or(here));
        self.walk_level = Some(here);
        self.excursion = None;
        Some(change)
    }

    fn floors_between(&self, from: f64, to: f64) -> Option<i32> {
        let up = to - from;
        let n = (up.abs() / self.cfg.storey_m + 1.0 - self.cfg.trigger) as i32;
        (n > 0).then_some(if up > 0.0 { n } else { -n })
    }

    /// The height smoothed over the last few seconds, which hides the pumping of a phone in a
    /// pocket, follows a level while walking.
    fn on_height_walking(&mut self) -> Option<i32> {
        if self.heights.len() < STEADY_BINS {
            return None;
        }
        let mut w: Vec<f64> = self.heights.iter().copied().collect();
        w.sort_by(|a, b| a.total_cmp(b));
        let s = w[w.len() / 2];
        self.smoothed.push_back(s);
        if self.smoothed.len() > WALK_SETTLE_BINS + WALK_ARRIVE_BINS {
            self.smoothed.pop_front();
        }
        let band = self.cfg.walk_band * self.cfg.storey_m;
        let level = self.walk_level.get_or_insert(s);
        let Some(ex) = self.excursion.as_mut() else {
            if (s - *level).abs() <= band {
                *level += WALK_FOLLOW * (s - *level);
            } else {
                self.excursion = Some(Excursion {
                    from: *level,
                    seconds: 0.0,
                    steps: self.steps_in_bin,
                });
            }
            return None;
        };
        ex.seconds += BIN_NS as f64 / 1e9;
        ex.steps += self.steps_in_bin;
        if (s - ex.from).abs() <= band || ex.seconds > self.cfg.max_motion_s {
            self.walk_level = Some(s);
            self.excursion = None;
            return None;
        }
        let n = self.smoothed.len();
        let (lo, hi) = self
            .smoothed
            .range(n.saturating_sub(WALK_SETTLE_BINS)..)
            .fold((f64::MAX, f64::MIN), |(lo, hi), v| (lo.min(*v), hi.max(*v)));
        if ex.seconds < WALK_SETTLE_BINS as f64 || hi - lo > self.cfg.walk_settle_m {
            return None;
        }
        let (from, steps) = (ex.from, ex.steps);
        // The smoothed height leaves the band some seconds into the climb, and lags it by half a window.
        self.last_span_s = ex.seconds + (STEADY_BINS + WALK_SETTLE_BINS) as f64;
        self.walk_level = Some(s);
        self.excursion = None;
        let arrived_fast = n == WALK_SETTLE_BINS + WALK_ARRIVE_BINS
            && (self.smoothed[WALK_ARRIVE_BINS] - self.smoothed[0]).abs()
                >= self.cfg.walk_arrive * self.cfg.storey_m;
        // Steps are counted from the moment the height left the band.
        let climbed = (s - from).abs() - band;
        let enough_steps =
            steps >= self.cfg.walk_min_steps && steps as f64 * self.cfg.walk_max_rise_m >= climbed;
        if !enough_steps || !arrived_fast {
            return None;
        }
        self.floors_between(from, s)
    }

    fn on_height_still(&mut self, h: f64) -> Option<i32> {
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
        if arrived {
            self.last_span_s = self.moving_s + STEADY_BINS as f64;
        }
        self.moving_s = 0.0;
        self.steady_s += BIN_NS as f64 / 1e9;
        let here = (lo + hi) / 2.0;
        let level = *self.level.get_or_insert(here);
        if arrived {
            if let Some(n) = self.floors_between(level, here) {
                self.level = Some(here);
                return Some(n);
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

    /// Feeds a height profile in metres, sampled at 10 Hz with a step every `step_s` seconds
    /// (none if 0), and returns the floor changes reported.
    fn run_with_steps(height_at: impl Fn(f64) -> f64, seconds: usize, step_s: f64) -> Vec<i32> {
        let mut d = FloorDetector::new(FloorDetectorConfig::default());
        let mut next_step = step_s;
        (0..seconds * 10)
            .filter_map(|i| {
                let s = i as f64 / 10.0;
                if step_s > 0.0 && s >= next_step {
                    d.on_step();
                    next_step += step_s;
                }
                let hpa = 990.0 - height_at(s) / 8.5 + 0.01 * libm::sin(37.0 * s);
                d.on_pressure((s * 1e9) as i64, hpa)
            })
            .collect()
    }

    fn run(height_at: impl Fn(f64) -> f64, seconds: usize) -> Vec<i32> {
        run_with_steps(height_at, seconds, 0.0)
    }

    /// One storey, metres.
    fn storey() -> f64 {
        FloorDetectorConfig::default().storey_m
    }

    fn ramp(s: f64, from: f64, to: f64, h: f64) -> f64 {
        h * ((s - from) / (to - from)).clamp(0.0, 1.0)
    }

    #[test]
    fn one_flight_up_and_back_down() {
        let f = 0.95 * storey();
        let h = |s| ramp(s, 20.0, 38.0, f) - ramp(s, 80.0, 96.0, f);
        assert_eq!(run(h, 140), [1, -1]);
    }

    #[test]
    fn a_pause_on_the_landing_still_counts() {
        let f = 0.475 * storey();
        let h = |s| ramp(s, 20.0, 28.0, f) + ramp(s, 35.0, 43.0, f);
        assert_eq!(run(h, 80), [1]);
    }

    #[test]
    fn a_lift_over_three_floors() {
        let f = 2.85 * storey();
        assert_eq!(run(|s| ramp(s, 20.0, 32.0, f), 60), [3]);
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

    /// Walking pumps a phone's pressure about once a step and sways it more slowly: on visit 5 the
    /// height moved 0.35-1.1 m within any 5 s of walking.
    fn pumping(s: f64) -> f64 {
        let tau = 2.0 * core::f64::consts::PI;
        0.6 * libm::sin(tau * 1.8 * s) + 0.35 * libm::sin(tau * 0.23 * s)
    }

    #[test]
    fn walking_straight_off_the_stairs_counts() {
        let f = storey();
        let up = |s: f64| ramp(s, 20.0, 45.0, f) + pumping(s);
        assert_eq!(run_with_steps(up, 100, 0.55), [1]);
        let down = |s: f64| -ramp(s, 20.0, 45.0, f) + pumping(s);
        assert_eq!(run_with_steps(down, 100, 0.55), [-1]);
    }

    #[test]
    fn two_flights_without_stopping() {
        let f = 2.0 * storey();
        assert_eq!(
            run_with_steps(|s| ramp(s, 20.0, 60.0, f) + pumping(s), 120, 0.55),
            [2]
        );
    }

    #[test]
    fn walking_down_a_corridor_is_not_a_floor_change() {
        assert_eq!(run_with_steps(pumping, 300, 0.55), []);
    }

    #[test]
    fn a_phone_cooling_down_while_walking_is_not_a_floor_change() {
        assert_eq!(
            run_with_steps(|s| 22.0 * libm::exp(-s / 90.0) + pumping(s), 400, 0.55),
            []
        );
    }

    #[test]
    fn a_barometer_drifting_faster_than_anyone_climbs_is_not_a_floor_change() {
        // A warm phone on visit 2: 36 m in a minute of walking, a third of a metre a step.
        let h = |s: f64| -ramp(s, 20.0, 80.0, 36.0) + pumping(s);
        assert_eq!(run_with_steps(h, 160, 0.55), []);
    }
}
