use rand_chacha::ChaCha8Rng;
use rand_core::SeedableRng;

use crate::event::SensorEvent;
use crate::filter::{Estimate, FilterConfig, ParticleFilter};
use crate::floors::{FloorDetector, FloorDetectorConfig};
use crate::signal::{BeaconAggregator, StepDetector, YawTracker};
use crate::venue::Venue;

#[derive(Clone, Debug, Default)]
pub struct EngineConfig {
    pub filter: FilterConfig,
    pub floors: FloorDetectorConfig,
}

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
}

impl Engine {
    pub fn new(venue: Venue, config: EngineConfig, seed: u64) -> Self {
        Engine {
            venue,
            yaw: YawTracker::new(),
            steps: StepDetector::new(),
            beacons: BeaconAggregator::new(),
            floors: FloorDetector::new(config.floors),
            last_ns: 0,
            pf: ParticleFilter::new(config.filter, ChaCha8Rng::seed_from_u64(seed)),
            steps_taken: 0,
            last_floor_change: None,
            floor_changes_seen: 0,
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

    /// Returns the estimates of the beacon windows this event closed (usually none, at most a few).
    pub fn push(&mut self, ev: &SensorEvent) -> Vec<Estimate> {
        let mut out = Vec::new();
        self.last_ns = self.last_ns.max(ev.t_ns());
        for w in self.beacons.advance(ev.t_ns()) {
            if let Some(e) = self.pf.on_window(&self.venue, &w) {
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
                    self.pf.on_floor_change(&self.venue, delta);
                }
            }
        }
        out
    }
}
