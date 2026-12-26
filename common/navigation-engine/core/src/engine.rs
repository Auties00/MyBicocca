use std::collections::VecDeque;

use rand_chacha::ChaCha8Rng;
use rand_core::SeedableRng;

use crate::display::{DisplayConfig, DisplaySmoother};
use crate::event::SensorEvent;
use crate::filter::{Estimate, FilterConfig, ParticleFilter};
use crate::floors::{FloorDetector, FloorDetectorConfig};
use crate::signal::{BeaconAggregator, StepConfig, StepDetector, YawTracker};
use crate::venue::Venue;

#[derive(Clone, Debug, Default)]
pub struct EngineConfig {
    pub steps: StepConfig,
    pub filter: FilterConfig,
    pub floors: FloorDetectorConfig,
    pub display: DisplayConfig,
}

/// How far from the stairs or lift a particle may be when the change is reported at once, metres.
const CONNECTOR_REACH_M: f64 = 3.0;
/// A typical step, metres: the change is reported after some walking on, which widens the reach.
const STEP_M: f64 = 0.7;
const MAX_REACH_M: f64 = 15.0;
/// Longer than any climb: two minutes of estimates.
const FLOOR_MEMORY_NS: i64 = 120_000_000_000;

/// Signal front end plus particle filter. Feed it raw events in time order with [`Engine::push`];
/// it answers once per second, at the end of each beacon window.
pub struct Engine {
    venue: Venue,
    yaw: YawTracker,
    steps: StepDetector,
    beacons: BeaconAggregator,
    floors: FloorDetector,
    last_ns: i64,
    pf: ParticleFilter,
    steps_taken: u64,
    last_floor_change: Option<(i64, i32)>,
    floor_changes_seen: u32,
    /// The floor of each recent estimate, to know where a climb reported late began.
    recent_floors: VecDeque<(i64, i32)>,
    display: DisplaySmoother,
}

impl Engine {
    pub fn new(venue: Venue, config: EngineConfig, seed: u64) -> Self {
        Engine {
            venue,
            yaw: YawTracker::new(),
            steps: StepDetector::new(config.steps),
            beacons: BeaconAggregator::new(),
            floors: FloorDetector::new(config.floors),
            last_ns: 0,
            pf: ParticleFilter::new(config.filter, ChaCha8Rng::seed_from_u64(seed)),
            steps_taken: 0,
            last_floor_change: None,
            floor_changes_seen: 0,
            recent_floors: VecDeque::new(),
            display: DisplaySmoother::new(config.display),
        }
    }

    pub fn venue(&self) -> &Venue {
        &self.venue
    }

    pub fn steps_taken(&self) -> u64 {
        self.steps_taken
    }

    /// How many floor changes the barometer has reported so far, taken by the filter or not.
    pub fn floor_changes_seen(&self) -> u32 {
        self.floor_changes_seen
    }

    /// The latest floor change the barometer reported: when, and how many floors up.
    pub fn last_floor_change(&self) -> Option<(i64, i32)> {
        self.last_floor_change
    }

    /// Floor changes taken from the barometer so far.
    pub fn floor_changes(&self) -> u32 {
        self.pf.floor_changes
    }

    /// The position now, steps since the last beacon window included.
    pub fn current(&self) -> Option<Estimate> {
        self.pf.estimate(&self.venue, self.last_ns)
    }

    /// The position to draw now: [`Engine::current`] through the [`DisplaySmoother`].
    pub fn display(&mut self) -> Option<Estimate> {
        let e = self.current()?;
        Some(self.display.show(e))
    }

    /// Returns the estimates of the beacon windows this event closed (usually none, at most a few).
    pub fn push(&mut self, ev: &SensorEvent) -> Vec<Estimate> {
        let mut out = Vec::new();
        self.last_ns = self.last_ns.max(ev.t_ns());
        for w in self.beacons.advance(ev.t_ns()) {
            let before = self.pf.estimate(&self.venue, w.t_ns);
            if let Some(e) = self.pf.on_window(&self.venue, &w) {
                if let Some(b) = before {
                    self.display.on_correction(&b, &e);
                }
                self.recent_floors.push_back((e.t_ns, e.floor));
                while self
                    .recent_floors
                    .front()
                    .is_some_and(|f| e.t_ns - f.0 > FLOOR_MEMORY_NS)
                {
                    self.recent_floors.pop_front();
                }
                out.push(e);
            }
        }
        match ev {
            SensorEvent::Accel { t_ns, x, y, z } => {
                let a = [*x, *y, *z];
                self.yaw.on_accel(*t_ns, a);
                for st in self.steps.on_accel(*t_ns, a, self.yaw.yaw) {
                    self.yaw.note_step(st.t_ns);
                    self.steps_taken += 1;
                    self.display.on_step(st.t_ns);
                    self.floors.on_step();
                    self.pf.on_step(&self.venue, &st);
                }
            }
            SensorEvent::Gyro { t_ns, x, y, z } => {
                self.yaw.on_gyro(*t_ns, [*x, *y, *z]);
                self.pf.on_yaw(self.yaw.yaw);
            }
            SensorEvent::Beacon { id, rssi, .. } => {
                if let Some(j) = self.venue.beacon_index(id) {
                    self.beacons.on_packet(j, *rssi);
                }
            }
            SensorEvent::GameRotation { t_ns, x, y, z, w } => {
                self.yaw.on_game_rotation(*t_ns, [*x, *y, *z, *w]);
                self.pf.on_yaw(self.yaw.yaw);
            }
            SensorEvent::Pressure { t_ns, hpa } => {
                if let Some(delta) = self.floors.on_pressure(*t_ns, *hpa) {
                    self.last_floor_change = Some((*t_ns, delta));
                    self.floor_changes_seen += 1;
                    let reach = (CONNECTOR_REACH_M + STEP_M * self.floors.recent_steps() as f64)
                        .min(MAX_REACH_M);
                    let began = *t_ns - (self.floors.last_change_span_s() * 1e9) as i64;
                    let from = self
                        .recent_floors
                        .iter()
                        .rev()
                        .find(|f| f.0 <= began)
                        .or(self.recent_floors.front())
                        .map(|f| f.1);
                    self.pf.on_floor_change(&self.venue, from, delta, reach);
                    self.display.on_floor_change();
                }
            }
        }
        out
    }
}
