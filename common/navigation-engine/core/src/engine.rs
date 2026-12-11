use rand_chacha::ChaCha8Rng;
use rand_core::SeedableRng;

use crate::event::SensorEvent;
use crate::filter::{Estimate, FilterConfig, ParticleFilter};
use crate::signal::{BeaconAggregator, StepDetector, YawTracker};
use crate::venue::Venue;

#[derive(Clone, Debug, Default)]
pub struct EngineConfig {
    pub filter: FilterConfig,
}

/// Signal front end plus particle filter. Feed it raw events in time order with [`Engine::push`];
/// it answers once per second, at the end of each beacon window.
pub struct Engine {
    venue: Venue,
    yaw: YawTracker,
    steps: StepDetector,
    beacons: BeaconAggregator,
    pf: ParticleFilter,
    steps_taken: u64,
}

impl Engine {
    pub fn new(venue: Venue, config: EngineConfig, seed: u64) -> Self {
        Engine {
            venue,
            yaw: YawTracker::new(),
            steps: StepDetector::new(),
            beacons: BeaconAggregator::new(),
            pf: ParticleFilter::new(config.filter, ChaCha8Rng::seed_from_u64(seed)),
            steps_taken: 0,
        }
    }

    pub fn venue(&self) -> &Venue {
        &self.venue
    }

    pub fn steps_taken(&self) -> u64 {
        self.steps_taken
    }

    /// Returns the estimates of the beacon windows this event closed (usually none, at most a few).
    pub fn push(&mut self, ev: &SensorEvent) -> Vec<Estimate> {
        let mut out = Vec::new();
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
            SensorEvent::Pressure { .. } => {}
        }
        out
    }
}
