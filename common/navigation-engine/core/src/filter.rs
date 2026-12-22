//! Particle filter: steps move particles, beacon windows weigh them.

use std::collections::BTreeMap;

use rand_chacha::ChaCha8Rng;

use crate::grid::CellClass;
use crate::maths::{deg, normal, uniform, wrap_angle, TAU};
use crate::signal::{BeaconWindow, Step};
use crate::venue::Venue;

#[derive(Clone, Debug)]
pub struct FilterConfig {
    pub particles: usize,
    pub heading_noise: f64,
    pub phi_walk: f64,
    pub step_len_mean: f64,
    pub step_len_sd: f64,
    pub step_len_walk: f64,
    pub step_len_min: f64,
    pub step_len_max: f64,
    pub wall_penalty: f64,
    /// Beacon residual σ when the reading is stronger / weaker than predicted, dB.
    pub sigma_high: f64,
    pub sigma_low: f64,
    pub outlier_weight: f64,
    pub kappa_beacon: f64,
    /// Not heard for this long counts as "not heard".
    pub miss_after_s: f64,
    pub miss_l_strong: f64,
    pub miss_l_medium: f64,
    /// Beacons this many floors away also count when missed, through the slab: without them a
    /// floor's end with no beacons of its own costs nothing to sit in.
    pub miss_floors: i32,
    /// Missed beacons count only while the packets of a window reach this share of the recent
    /// usual: when the scanner is starved, every beacon looks missed, most of all where they are.
    pub miss_min_packet_share: f64,
    pub phone_height: f64,
    pub idle_diffusion: f64,
    pub roughen_xy: f64,
    pub roughen_phi: f64,
    pub roughen_s: f64,
    /// Spread of the signal offset a new particle starts with, dB: phones and carry modes differ by
    /// 10-15 dB, and a pocket can't be told from distance by one reading.
    pub bias_prior_sd: f64,
    /// Random walk of each particle's offset per beacon window, dB.
    pub bias_walk: f64,
    /// The reported circle is sqrt(floor^2 + (scale * spread)^2): a tight cloud is still about
    /// 2 m off, and a wide one overstates its error. Fitted on visits 2-5 to hold the truth 68%.
    pub radius_floor_m: f64,
    pub radius_scale: f64,
    /// Exponent on a Wi-Fi scan's floor odds: below 1 because scans a few seconds apart repeat
    /// much of the same evidence.
    pub wifi_floor_weight: f64,
    pub roughen_bias: f64,
    /// Share of particles redrawn from the beacon proposal every window.
    pub reinject_share: f64,
    /// Share redrawn when the fit has been poor for 5 windows.
    pub recovery_share: f64,
    /// How far (nats per heard beacon) the short-term fit must fall below the long-term one.
    pub recovery_drop: f64,
    /// Share of the starting cloud spread evenly over the walkable floor rather than around the
    /// beacons heard: one weak first packet says little about where the phone is.
    pub init_uniform_share: f64,
    /// The same for particles redrawn by recovery and reinjection.
    pub reinject_uniform_share: f64,
    /// Share of new particles placed in rooms rather than in corridors, stairs and lifts.
    pub room_share: f64,
    /// Weight kept by a particle that steps from a corridor into a room: most people walk past.
    pub room_entry: f64,
    /// Height of one storey, metres, and what its slab takes off a beacon's signal, dB.
    pub storey_m: f64,
    pub slab_loss_db: f64,
    /// Only a beacon at least this strong says which floor new particles go on, dBm: weaker ones are
    /// heard through the slab.
    pub same_floor_dbm: f64,
    /// Weight kept by particles away from any stairs or lift when the barometer reports a change.
    pub floor_change_penalty: f64,
}

impl Default for FilterConfig {
    fn default() -> Self {
        FilterConfig {
            particles: 2000,
            heading_noise: deg(4.0),
            phi_walk: deg(0.5),
            step_len_mean: 0.65,
            step_len_sd: 0.15,
            step_len_walk: 0.005,
            step_len_min: 0.3,
            step_len_max: 1.1,
            wall_penalty: 0.01,
            sigma_high: 6.0,
            sigma_low: 7.0,
            outlier_weight: 0.1,
            kappa_beacon: 1.5,
            miss_after_s: 3.0,
            miss_l_strong: 0.2,
            miss_l_medium: 0.5,
            miss_floors: 1,
            miss_min_packet_share: 0.3,
            phone_height: 1.0,
            idle_diffusion: 0.05,
            roughen_xy: 0.1,
            roughen_phi: deg(2.0),
            roughen_s: 0.01,
            bias_prior_sd: 6.0,
            bias_walk: 0.2,
            radius_floor_m: 1.9,
            radius_scale: 0.5,
            wifi_floor_weight: 0.5,
            roughen_bias: 0.3,
            reinject_share: 0.02,
            recovery_share: 0.2,
            recovery_drop: 0.7,
            init_uniform_share: 0.5,
            reinject_uniform_share: 0.25,
            room_share: 0.02,
            room_entry: 0.02,
            storey_m: 4.9,
            slab_loss_db: 15.0,
            same_floor_dbm: -80.0,
            floor_change_penalty: 0.05,
        }
    }
}

#[derive(Clone, Debug)]
struct Particle {
    x: f64,
    y: f64,
    floor: i32,
    phi: f64,
    s: f64,
    /// Signal offset of this phone and carry mode, dB, added to every predicted reading.
    b: f64,
    logw: f64,
}

/// The filter's answer at one moment.
#[derive(Clone, Debug, PartialEq)]
pub struct Estimate {
    pub t_ns: i64,
    pub x: f64,
    pub y: f64,
    pub floor: i32,
    pub heading: Option<f64>,
    pub radius68: f64,
    pub confidence: f64,
    pub bias_db: f64,
}

pub struct ParticleFilter {
    cfg: FilterConfig,
    ps: Vec<Particle>,
    rng: ChaCha8Rng,
    /// Per beacon index: last time it was heard.
    last_heard: BTreeMap<usize, i64>,
    /// End of the first window seen: the miss clock of beacons never heard starts here.
    first_window_ns: Option<i64>,
    /// Packets per window, slowly averaged.
    usual_packets: Option<f64>,
    last_motion_ns: i64,
    yaw_now: f64,
    pub bias_db: f64,
    fit_short: Option<f64>,
    fit_long: Option<f64>,
    poor_windows: u32,
    pub recoveries: u32,
    pub floor_changes: u32,
}

impl ParticleFilter {
    pub fn new(cfg: FilterConfig, rng: ChaCha8Rng) -> Self {
        ParticleFilter {
            cfg,
            ps: Vec::new(),
            rng,
            last_heard: BTreeMap::new(),
            first_window_ns: None,
            usual_packets: None,
            last_motion_ns: 0,
            yaw_now: 0.0,
            bias_db: 0.0,
            fit_short: None,
            fit_long: None,
            poor_windows: 0,
            recoveries: 0,
            floor_changes: 0,
        }
    }

    pub fn initialised(&self) -> bool {
        !self.ps.is_empty()
    }

    fn predicted(&self, venue: &Venue, j: usize, floor: i32, x: f64, y: f64, bias: f64) -> f64 {
        let b = &venue.beacons[j];
        let floors = floor - b.floor;
        let dz = self.cfg.phone_height - b.z + self.cfg.storey_m * floors as f64;
        let d = libm::sqrt((x - b.x) * (x - b.x) + (y - b.y) * (y - b.y) + dz * dz).max(0.5);
        b.p1m - 10.0 * b.n * libm::log10(d) + bias
            - self.cfg.slab_loss_db * floors.unsigned_abs() as f64
    }

    /// A random walkable point of `floor`, mostly in its corridors when the plan tells them apart;
    /// None when nothing is known about the floor.
    fn uniform_walkable(&mut self, venue: &Venue, floor: i32) -> Option<(f64, f64)> {
        if let Some(g) = venue.grid(floor) {
            let public = uniform(&mut self.rng) >= self.cfg.room_share;
            let u = uniform(&mut self.rng);
            return g.pick(public, u).or_else(|| g.pick(!public, u));
        }
        let (mut x0, mut y0, mut x1, mut y1) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
        for a in venue.walkable.iter().filter(|a| a.floor == floor) {
            for &(x, y) in &a.vertices {
                (x0, y0, x1, y1) = (x0.min(x), y0.min(y), x1.max(x), y1.max(y));
            }
        }
        if x0 > x1 {
            return None;
        }
        for _ in 0..1000 {
            let x = x0 + (x1 - x0) * uniform(&mut self.rng);
            let y = y0 + (y1 - y0) * uniform(&mut self.rng);
            if venue.is_walkable(floor, x, y) {
                return Some((x, y));
            }
        }
        None
    }

    /// Beacon proposal: a `uniform_share` of particles spread over the strongest beacon's floor,
    /// the rest 80% around the strongest beacon and 20% around the next two.
    fn propose(
        &mut self,
        venue: &Venue,
        w: &BeaconWindow,
        n: usize,
        uniform_share: f64,
    ) -> Vec<Particle> {
        let mut heard: Vec<(usize, f64)> = w.readings.iter().map(|(k, v)| (*k, v.0)).collect();
        heard.sort_by(|a, b| b.1.total_cmp(&a.1).then(a.0.cmp(&b.0)));
        let n_uniform = ((n as f64) * uniform_share) as usize;
        let strongest = &venue.beacons[heard[0].0];
        let here = self.main_floor();
        // Through a slab the beacons still say where along the building, on the floor we are on.
        let floor_for = |j: usize| match here {
            Some(f) if heard[0].1 < self.cfg.same_floor_dbm => f,
            _ => venue.beacons[j].floor,
        };
        let floor_uniform = match here {
            Some(f) if heard[0].1 < self.cfg.same_floor_dbm => f,
            _ => strongest.floor,
        };
        let floors: Vec<i32> = heard.iter().map(|(j, _)| floor_for(*j)).collect();
        let mut ps = Vec::with_capacity(n);
        for i in 0..n {
            if i < n_uniform {
                let floor = floor_uniform;
                if let Some((x, y)) = self.uniform_walkable(venue, floor) {
                    let bias = self.draw_bias();
                    let p = self.fresh_particle(x, y, floor, bias);
                    ps.push(p);
                    continue;
                }
            }
            let pick = if i < n * 8 / 10 || heard.len() == 1 {
                0
            } else {
                1 + (i % 2).min(heard.len() - 2)
            };
            let (j, r) = heard[pick];
            let b = &venue.beacons[j];
            let floor = floors[pick];
            let bias = self.draw_bias();
            let slab = self.cfg.slab_loss_db * (floor - b.floor).unsigned_abs() as f64;
            let in_room = uniform(&mut self.rng) < self.cfg.room_share;
            let d_est = libm::pow(10.0, (b.p1m + bias - slab - r) / (10.0 * b.n));
            let radius = d_est.clamp(1.0, 8.0) + 2.0;
            let mut placed = None;
            for _ in 0..200 {
                let rr = radius * libm::sqrt(uniform(&mut self.rng));
                let a = TAU * uniform(&mut self.rng);
                let (x, y) = (b.x + rr * libm::cos(a), b.y + rr * libm::sin(a));
                let ok = match venue.grid(floor).map(|g| g.class_at(x, y)) {
                    Some(CellClass::Blocked) => false,
                    Some(CellClass::Room) => in_room,
                    Some(_) => !in_room,
                    None => venue.is_walkable(floor, x, y),
                };
                if ok {
                    placed = Some((x, y));
                    break;
                }
            }
            let (x, y) = placed.unwrap_or_else(|| venue.nearest_walkable(floor, b.x, b.y));
            let p = self.fresh_particle(x, y, floor, bias);
            ps.push(p);
        }
        ps
    }

    /// A starting offset around the cloud's current one.
    fn draw_bias(&mut self) -> f64 {
        (self.bias_db + self.cfg.bias_prior_sd * normal(&mut self.rng)).clamp(-25.0, 25.0)
    }

    fn fresh_particle(&mut self, x: f64, y: f64, floor: i32, b: f64) -> Particle {
        let s = (self.cfg.step_len_mean + self.cfg.step_len_sd * normal(&mut self.rng))
            .clamp(self.cfg.step_len_min, self.cfg.step_len_max);
        Particle {
            x,
            y,
            floor,
            phi: TAU * uniform(&mut self.rng),
            s,
            b,
            logw: 0.0,
        }
    }

    fn initialise(&mut self, venue: &Venue, w: &BeaconWindow) {
        let n = self.cfg.particles;
        self.ps = self.propose(venue, w, n, self.cfg.init_uniform_share);
        self.last_motion_ns = w.t_ns;
    }

    /// Recovery: replace a few random particles with fresh draws from the beacon proposal
    /// every window, and many more while the fit has stayed poor. They join at the mean weight, so
    /// they only take over if the beacons keep preferring them.
    fn reinject(&mut self, venue: &Venue, w: &BeaconWindow, fit: f64) {
        if w.readings.is_empty() {
            return;
        }
        let a_short = 1.0 / 3.0;
        let a_long = 1.0 / 30.0;
        self.fit_short = Some(self.fit_short.map_or(fit, |v| v + a_short * (fit - v)));
        self.fit_long = Some(self.fit_long.map_or(fit, |v| v + a_long * (fit - v)));
        let poor = self.fit_short.unwrap() < self.fit_long.unwrap() - self.cfg.recovery_drop;
        self.poor_windows = if poor { self.poor_windows + 1 } else { 0 };
        let share = if self.poor_windows >= 5 {
            self.poor_windows = 0;
            self.recoveries += 1;
            self.cfg.recovery_share
        } else {
            self.cfg.reinject_share
        };
        let n = ((self.ps.len() as f64) * share) as usize;
        if n == 0 {
            return;
        }
        let mean_lw = libm::log(1.0 / self.ps.len() as f64);
        let fresh = self.propose(venue, w, n, self.cfg.reinject_uniform_share);
        for mut p in fresh {
            let i = (uniform(&mut self.rng) * self.ps.len() as f64) as usize % self.ps.len();
            p.logw = mean_lw;
            self.ps[i] = p;
        }
        self.normalise();
    }

    /// The floor holding most of the weight.
    fn main_floor(&self) -> Option<i32> {
        let mut by_floor: BTreeMap<i32, f64> = BTreeMap::new();
        for p in &self.ps {
            *by_floor.entry(p.floor).or_insert(0.0) += libm::exp(p.logw);
        }
        by_floor
            .into_iter()
            .max_by(|a, b| a.1.total_cmp(&b.1))
            .map(|(f, _)| f)
    }

    /// The barometer saw the phone go `delta` floors from floor `from`, where it was when the
    /// climb began. Particles near stairs or a lift on `from` go to the new floor, those already
    /// there stay, and the others lose weight, so a pressure jump from a door or window does not
    /// move the position when nobody is near the stairs.
    /// `reach_m`: how far from the stairs or lift a particle may be and still have taken them,
    /// which grows with the steps walked since the change began.
    pub fn on_floor_change(&mut self, venue: &Venue, from: Option<i32>, delta: i32, reach_m: f64) {
        self.normalise();
        let Some(here) = from.or_else(|| self.main_floor()) else {
            return;
        };
        let target = here + delta;
        let can_move = |p: &Particle| {
            p.floor == here
                && venue.has_floor(target)
                && venue.connector_distance(p.floor, p.x, p.y) <= reach_m
        };
        let near: f64 = self
            .ps
            .iter()
            .filter(|p| can_move(p) || p.floor == target)
            .map(|p| libm::exp(p.logw))
            .sum();
        // Where no beacon can correct the position, the change itself is the best landmark.
        let snap =
            near < 0.02 && !venue.beacon_floors().contains(&here) && venue.has_floor(here + delta);
        if near < 0.02 && !snap {
            return;
        }
        let lw_away = libm::log(self.cfg.floor_change_penalty);
        for p in self.ps.iter_mut() {
            if p.floor == target {
                continue;
            }
            if snap && p.floor == here {
                if let Some((x, y)) = venue
                    .grid(p.floor)
                    .and_then(|g| g.nearest(p.x, p.y, CellClass::is_connector))
                {
                    (p.x, p.y) = (x, y);
                }
            } else if !can_move(p) {
                p.logw += lw_away;
                continue;
            }
            p.floor = target;
            (p.x, p.y) = venue.nearest_walkable(p.floor, p.x, p.y);
        }
        self.normalise();
        self.floor_changes += 1;
    }

    /// A Wi-Fi scan's odds for each floor reweigh the particles; floors it did not vote on keep
    /// the smallest odds given.
    pub fn on_floor_odds(&mut self, odds: &BTreeMap<i32, f64>) {
        if self.ps.is_empty() || odds.is_empty() {
            return;
        }
        let least = odds.values().copied().fold(f64::INFINITY, f64::min);
        let w = self.cfg.wifi_floor_weight;
        for p in self.ps.iter_mut() {
            p.logw += w * libm::log(odds.get(&p.floor).copied().unwrap_or(least));
        }
        self.normalise();
    }

    pub fn on_yaw(&mut self, yaw: f64) {
        self.yaw_now = yaw;
    }

    pub fn on_step(&mut self, venue: &Venue, st: &Step) {
        self.last_motion_ns = st.t_ns;
        if self.ps.is_empty() {
            return;
        }
        let c = &self.cfg;
        for p in self.ps.iter_mut() {
            let th = st.yaw + p.phi + c.heading_noise * normal(&mut self.rng);
            let d = p.s * (1.0 + 0.05 * normal(&mut self.rng));
            let (nx, ny) = (p.x + d * libm::cos(th), p.y + d * libm::sin(th));
            if venue.move_is_walkable(p.floor, p.x, p.y, nx, ny) {
                if let Some(g) = venue.grid(p.floor) {
                    if g.class_at(nx, ny) == CellClass::Room
                        && g.class_at(p.x, p.y) != CellClass::Room
                    {
                        p.logw += libm::log(c.room_entry);
                    }
                }
                p.x = nx;
                p.y = ny;
            } else {
                p.logw += libm::log(c.wall_penalty);
            }
            p.phi = wrap_angle(p.phi + c.phi_walk * normal(&mut self.rng));
            p.s = (p.s + c.step_len_walk * normal(&mut self.rng))
                .clamp(c.step_len_min, c.step_len_max);
        }
    }

    /// Weighs particles on one beacon window; initialises on the first window that hears anything.
    /// Returns the estimate after the update.
    pub fn on_window(&mut self, venue: &Venue, w: &BeaconWindow) -> Option<Estimate> {
        for k in w.readings.keys() {
            self.last_heard.insert(*k, w.t_ns);
        }
        let first_window_ns = *self.first_window_ns.get_or_insert(w.t_ns);
        if self.ps.is_empty() {
            if w.readings.is_empty() {
                return None;
            }
            self.initialise(venue, w);
        }

        // Idle diffusion for shuffling and missed steps.
        let idle_s = ((w.t_ns - self.last_motion_ns) as f64 / 1e9).min(1.0);
        if idle_s > 0.5 {
            let sd = self.cfg.idle_diffusion * libm::sqrt(idle_s);
            for p in self.ps.iter_mut() {
                let (nx, ny) = (
                    p.x + sd * normal(&mut self.rng),
                    p.y + sd * normal(&mut self.rng),
                );
                if venue.is_walkable(p.floor, nx, ny) {
                    p.x = nx;
                    p.y = ny;
                }
            }
        }

        let c = self.cfg.clone();
        let norm = 2.0 / (libm::sqrt(TAU) * (c.sigma_low + c.sigma_high));
        let miss_ns = (c.miss_after_s * 1e9) as i64;
        let packets: f64 = w.readings.values().map(|(_, n)| *n as f64).sum();
        let usual = *self.usual_packets.get_or_insert(packets);
        let starved = packets < c.miss_min_packet_share * usual;
        self.usual_packets = Some(usual + 0.05 * (packets - usual));
        let missing: Vec<usize> = (0..venue.beacons.len())
            .filter(|_| !starved)
            .filter(|j| !w.readings.contains_key(j))
            .filter(|j| {
                self.last_heard
                    .get(j)
                    .map_or(w.t_ns - first_window_ns >= miss_ns, |t| {
                        w.t_ns - t >= miss_ns
                    })
            })
            .collect();
        let mut fit_terms = Vec::with_capacity(self.ps.len());
        for i in 0..self.ps.len() {
            let (floor, x, y, pb) = (self.ps[i].floor, self.ps[i].x, self.ps[i].y, self.ps[i].b);
            let mut ll_heard = 0.0;
            for (j, (r, _)) in &w.readings {
                let e = r - self.predicted(venue, *j, floor, x, y, pb);
                let sg = if e > 0.0 { c.sigma_high } else { c.sigma_low };
                let pdf = norm * libm::exp(-0.5 * e * e / (sg * sg));
                ll_heard += libm::log((1.0 - c.outlier_weight) * pdf + c.outlier_weight / 60.0);
            }
            let mut ll_missed = 0.0;
            for j in &missing {
                if (venue.beacons[*j].floor - floor).abs() > c.miss_floors {
                    continue;
                }
                let mu = self.predicted(venue, *j, floor, x, y, pb);
                if mu > -70.0 {
                    ll_missed += libm::log(c.miss_l_strong);
                } else if mu > -80.0 {
                    ll_missed += libm::log(c.miss_l_medium);
                }
            }
            // The fit covers heard readings only, so fewer packets alone don't look like a poor fit.
            fit_terms.push(self.ps[i].logw + ll_heard);
            self.ps[i].logw += (ll_heard + ll_missed) / c.kappa_beacon;
        }
        // Weighted mean likelihood of the readings, per reading: how well the cloud explains them.
        let m = fit_terms.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        let fit = (m + libm::log(fit_terms.iter().map(|v| libm::exp(v - m)).sum::<f64>()))
            / (w.readings.len().max(1) as f64);
        self.normalise();
        self.reinject(venue, w, fit);
        self.update_bias();
        let est = self.estimate(venue, w.t_ns);
        self.maybe_resample(venue);
        est
    }

    fn normalise(&mut self) {
        let m = self
            .ps
            .iter()
            .map(|p| p.logw)
            .fold(f64::NEG_INFINITY, f64::max);
        let mut sum = 0.0;
        for p in self.ps.iter_mut() {
            p.logw = if m.is_finite() { p.logw - m } else { 0.0 };
            sum += libm::exp(p.logw);
        }
        let ls = libm::log(sum);
        for p in self.ps.iter_mut() {
            p.logw -= ls;
        }
    }

    fn weights(&self) -> Vec<f64> {
        self.ps.iter().map(|p| libm::exp(p.logw)).collect()
    }

    fn maybe_resample(&mut self, venue: &Venue) {
        let w = self.weights();
        let n = self.ps.len();
        let neff = 1.0 / w.iter().map(|v| v * v).sum::<f64>();
        if neff >= n as f64 / 2.0 {
            return;
        }
        let step = 1.0 / n as f64;
        let mut u = uniform(&mut self.rng) * step;
        let mut cum = w[0];
        let mut i = 0;
        let mut out = Vec::with_capacity(n);
        for _ in 0..n {
            while u > cum && i + 1 < n {
                i += 1;
                cum += w[i];
            }
            out.push(self.ps[i].clone());
            u += step;
        }
        let c = &self.cfg;
        let lw = -libm::log(n as f64);
        for p in out.iter_mut() {
            p.logw = lw;
            p.phi = wrap_angle(p.phi + c.roughen_phi * normal(&mut self.rng));
            p.s = (p.s + c.roughen_s * normal(&mut self.rng)).clamp(c.step_len_min, c.step_len_max);
            p.b = (p.b + c.roughen_bias * normal(&mut self.rng)).clamp(-25.0, 25.0);
            let (nx, ny) = (
                p.x + c.roughen_xy * normal(&mut self.rng),
                p.y + c.roughen_xy * normal(&mut self.rng),
            );
            if venue.is_walkable(p.floor, nx, ny) {
                p.x = nx;
                p.y = ny;
            }
        }
        self.ps = out;
    }

    /// Heaviest cluster of 2 m cells.
    pub fn estimate(&self, venue: &Venue, t_ns: i64) -> Option<Estimate> {
        if self.ps.is_empty() {
            return None;
        }
        let mut w = self.weights();
        // Between beacon windows wall hits leave the weights unnormalised.
        let total: f64 = w.iter().sum();
        w.iter_mut().for_each(|v| *v /= total);
        let mut cells: BTreeMap<(i32, i64, i64), (f64, Vec<usize>)> = BTreeMap::new();
        for (i, p) in self.ps.iter().enumerate() {
            let key = (
                p.floor,
                libm::floor(p.x / 2.0) as i64,
                libm::floor(p.y / 2.0) as i64,
            );
            let e = cells.entry(key).or_insert((0.0, Vec::new()));
            e.0 += w[i];
            e.1.push(i);
        }
        let mut cluster_of: BTreeMap<(i32, i64, i64), usize> = BTreeMap::new();
        let mut clusters: Vec<(f64, Vec<usize>)> = Vec::new();
        let keys: Vec<_> = cells.keys().copied().collect();
        for k in keys {
            if cluster_of.contains_key(&k) {
                continue;
            }
            let id = clusters.len();
            clusters.push((0.0, Vec::new()));
            let mut stack = vec![k];
            cluster_of.insert(k, id);
            while let Some(c) = stack.pop() {
                let (cw, idx) = &cells[&c];
                clusters[id].0 += cw;
                clusters[id].1.extend(idx.iter().copied());
                for dx in -1..=1 {
                    for dy in -1..=1 {
                        let nk = (c.0, c.1 + dx, c.2 + dy);
                        if cells.contains_key(&nk) && !cluster_of.contains_key(&nk) {
                            cluster_of.insert(nk, id);
                            stack.push(nk);
                        }
                    }
                }
            }
        }
        let (cw, idx) = clusters
            .iter()
            .enumerate()
            .max_by(|a, b| a.1 .0.total_cmp(&b.1 .0).then(b.0.cmp(&a.0)))
            .map(|(_, c)| c)?;
        let (mut mx, mut my) = (0.0, 0.0);
        for &i in idx {
            mx += w[i] * self.ps[i].x;
            my += w[i] * self.ps[i].y;
        }
        mx /= cw;
        my /= cw;
        let (mut sxx, mut syy, mut sxy) = (0.0, 0.0, 0.0);
        let (mut hs, mut hc) = (0.0, 0.0);
        for &i in idx {
            let (dx, dy) = (self.ps[i].x - mx, self.ps[i].y - my);
            sxx += w[i] * dx * dx;
            syy += w[i] * dy * dy;
            sxy += w[i] * dx * dy;
            let h = self.yaw_now + self.ps[i].phi;
            hs += w[i] * libm::sin(h);
            hc += w[i] * libm::cos(h);
        }
        sxx /= cw;
        syy /= cw;
        sxy /= cw;
        let tr = sxx + syy;
        let det = sxx * syy - sxy * sxy;
        let l1 = tr / 2.0 + libm::sqrt((tr * tr / 4.0 - det).max(0.0));
        let floor = self.ps[idx[0]].floor;
        let (x, y) = venue.nearest_walkable(floor, mx, my);
        // Mean resultant length above cos(30°)-ish spread means the heading has locked.
        let rlen = libm::sqrt(hs * hs + hc * hc) / cw;
        let heading = if rlen > 0.87 {
            Some(wrap_angle(libm::atan2(hs, hc)))
        } else {
            None
        };
        Some(Estimate {
            t_ns,
            x,
            y,
            floor,
            heading,
            radius68: libm::hypot(
                self.cfg.radius_floor_m,
                self.cfg.radius_scale * 1.52 * libm::sqrt(l1),
            ),
            confidence: *cw,
            bias_db: self.bias_db,
        })
    }

    /// Each particle's offset takes a small random walk; the reported offset is the cloud's mean.
    fn update_bias(&mut self) {
        let c = &self.cfg;
        let mut mean = 0.0;
        for p in self.ps.iter_mut() {
            mean += libm::exp(p.logw) * p.b;
            p.b = (p.b + c.bias_walk * normal(&mut self.rng)).clamp(-25.0, 25.0);
        }
        self.bias_db = mean;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::venue::{Beacon, WalkableArea};
    use rand_core::SeedableRng;

    fn corridor() -> Venue {
        let beacons = (0..25)
            .map(|i| Beacon {
                label: format!("B{i}"),
                ids: vec![format!("id{i}")],
                floor: 1,
                x: 2.0 + 4.0 * i as f64,
                y: 7.0,
                z: 2.5,
                p1m: -60.0,
                n: 2.0,
            })
            .collect();
        let walkable = vec![WalkableArea {
            floor: 1,
            vertices: vec![(0.0, 5.9), (100.0, 5.9), (100.0, 8.1), (0.0, 8.1)],
        }];
        Venue::new(beacons, walkable)
    }

    /// A walker going +x at 1.3 m/s from x = 10 for 40 s, with yaw reported as 0 and beacons heard
    /// 75% of the time with 4 dB noise. Returns the last estimate and the true x at that moment.
    fn walk(seed: u64) -> (Vec<Estimate>, f64) {
        let venue = corridor();
        let mut pf = ParticleFilter::new(FilterConfig::default(), ChaCha8Rng::seed_from_u64(seed));
        let mut sim = ChaCha8Rng::seed_from_u64(99);
        let mut out = vec![];
        let mut x = 10.0;
        for k in 1..=80 {
            let t = k as i64 * 500_000_000;
            if k > 4 {
                x += 0.65;
                pf.on_step(
                    &venue,
                    &Step {
                        t_ns: t,
                        yaw: 0.0,
                        amplitude: 1.0,
                    },
                );
            }
            if k % 2 == 0 {
                let mut readings = BTreeMap::new();
                for (j, b) in venue.beacons.iter().enumerate() {
                    let d = libm::sqrt((x - b.x) * (x - b.x) + 1.5 * 1.5);
                    let mu = b.p1m - 10.0 * b.n * libm::log10(d);
                    if d < 20.0 && uniform(&mut sim) < 0.75 {
                        readings.insert(j, (mu + 4.0 * normal(&mut sim), 1));
                    }
                }
                if let Some(e) = pf.on_window(&venue, &BeaconWindow { t_ns: t, readings }) {
                    out.push(e);
                }
            }
        }
        (out, x)
    }

    #[test]
    fn tracks_a_corridor_walk() {
        let (est, x) = walk(1);
        let last = est.last().expect("estimates");
        assert!((last.x - x).abs() < 3.0, "x = {}, true {x}", last.x);
        assert!((5.9..=8.1).contains(&last.y), "y = {}", last.y);
    }

    #[test]
    fn same_seed_same_answers() {
        assert_eq!(walk(7).0, walk(7).0);
    }

    #[test]
    fn unheard_beacons_get_a_grace_period() {
        // B0 heard, B1 4 m to its right not heard yet. Within the first 3 s that silence must not
        // push the cloud away from B1.
        let mut venue = corridor();
        venue = Venue::new(venue.beacons[5..7].to_vec(), venue.walkable.clone());
        let cfg = FilterConfig {
            init_uniform_share: 0.0,
            ..FilterConfig::default()
        };
        let mut pf = ParticleFilter::new(cfg, ChaCha8Rng::seed_from_u64(1));
        let mut readings = BTreeMap::new();
        readings.insert(0, (-62.0, 1));
        let e = pf
            .on_window(
                &venue,
                &BeaconWindow {
                    t_ns: 1_000_000_000,
                    readings,
                },
            )
            .unwrap();
        assert!((e.x - venue.beacons[0].x).abs() < 0.15, "x = {}", e.x);
    }

    /// Two floors of a 100 m corridor with stairs at x 60-64; beacons on floor 1 only.
    fn two_floors() -> Venue {
        let grid = |floor| {
            crate::grid::FloorGrid::from_source(&crate::grid::GridSource {
                floor,
                x0: 0.0,
                y0: 5.9,
                cell: 0.2,
                width: 500,
                rows: vec!["300c20s180c".to_string(); 11],
            })
            .unwrap()
        };
        let v = corridor();
        Venue::new(v.beacons, vec![]).with_grids(vec![grid(1), grid(2)])
    }

    /// Stands at `x` on floor 1 for 15 s, then the barometer reports one floor up.
    fn stand_then_climb(x: f64) -> (Venue, ParticleFilter) {
        let venue = two_floors();
        let mut pf = ParticleFilter::new(FilterConfig::default(), ChaCha8Rng::seed_from_u64(3));
        for k in 1..=15 {
            let w = BeaconWindow {
                t_ns: k * 1_000_000_000,
                readings: readings_at(&venue, x, 0.0),
            };
            pf.on_window(&venue, &w);
        }
        pf.on_floor_change(&venue, None, 1, 3.0);
        (venue, pf)
    }

    fn readings_at(venue: &Venue, x: f64, loss: f64) -> BTreeMap<usize, (f64, u32)> {
        venue
            .beacons
            .iter()
            .enumerate()
            .filter(|(_, b)| (b.x - x).abs() < 10.0)
            .map(|(j, b)| {
                let d = libm::sqrt((x - b.x) * (x - b.x) + 2.0);
                (j, (b.p1m - 20.0 * libm::log10(d) - loss, 1))
            })
            .collect()
    }

    #[test]
    fn climbing_at_the_stairs_changes_floor_and_stays_there() {
        let (venue, mut pf) = stand_then_climb(62.0);
        assert_eq!(pf.estimate(&venue, 0).unwrap().floor, 2);
        // Upstairs the same beacons come faintly through the slab.
        let mut last = None;
        for k in 16..=40 {
            let w = BeaconWindow {
                t_ns: k * 1_000_000_000,
                readings: readings_at(&venue, 62.0, 25.0),
            };
            last = pf.on_window(&venue, &w);
        }
        assert_eq!(last.unwrap().floor, 2);
    }

    #[test]
    fn a_change_reported_late_counts_from_the_floor_the_climb_began_on() {
        let (venue, mut pf) = stand_then_climb(62.0);
        let on_floor = |f| {
            let mut g = venue.grid(1).unwrap().clone();
            g.floor = f;
            g
        };
        let venue = Venue::new(venue.beacons.clone(), vec![]).with_grids(vec![
            on_floor(1),
            on_floor(2),
            on_floor(3),
        ]);
        assert_eq!(pf.estimate(&venue, 0).unwrap().floor, 2);
        // The same climb from floor 1, reported again: the cloud is already on floor 2 and stays.
        pf.on_floor_change(&venue, Some(1), 1, 3.0);
        assert_eq!(pf.estimate(&venue, 0).unwrap().floor, 2);
    }

    #[test]
    fn walking_on_past_the_stairs_needs_a_wider_reach() {
        // 6 m past the stairs, which end at x 64.
        let venue = two_floors();
        let floor_after = |reach| {
            let mut pf = ParticleFilter::new(FilterConfig::default(), ChaCha8Rng::seed_from_u64(3));
            for k in 1..=15 {
                let w = BeaconWindow {
                    t_ns: k * 1_000_000_000,
                    readings: readings_at(&venue, 70.0, 0.0),
                };
                pf.on_window(&venue, &w);
            }
            pf.on_floor_change(&venue, Some(1), 1, reach);
            pf.estimate(&venue, 0).unwrap().floor
        };
        assert_eq!(floor_after(3.0), 1);
        assert_eq!(floor_after(10.0), 2);
    }

    #[test]
    fn the_circle_never_claims_better_than_its_floor() {
        let (venue, pf) = stand_then_climb(20.0);
        let e = pf.estimate(&venue, 0).unwrap();
        assert!(
            e.radius68 >= FilterConfig::default().radius_floor_m,
            "r = {}",
            e.radius68
        );
    }

    #[test]
    fn wifi_floor_odds_move_weight_between_floors_without_moving_particles() {
        let (venue, mut pf) = stand_then_climb(62.0);
        let before = pf.estimate(&venue, 0).unwrap();
        assert_eq!(before.floor, 2);
        let odds: BTreeMap<i32, f64> = [(1, 0.95), (2, 0.05)].into_iter().collect();
        for _ in 0..6 {
            pf.on_floor_odds(&odds);
        }
        assert_eq!(pf.estimate(&venue, 0).unwrap().floor, 1);
    }

    #[test]
    fn a_pressure_jump_away_from_stairs_is_ignored() {
        let (venue, pf) = stand_then_climb(20.0);
        assert_eq!(pf.estimate(&venue, 0).unwrap().floor, 1);
    }

    #[test]
    fn beacons_undo_a_wrong_floor_change() {
        let (venue, mut pf) = stand_then_climb(62.0);
        let mut last = None;
        for k in 16..=25 {
            let w = BeaconWindow {
                t_ns: k * 1_000_000_000,
                readings: readings_at(&venue, 62.0, 0.0),
            };
            last = pf.on_window(&venue, &w);
        }
        assert_eq!(last.unwrap().floor, 1);
    }

    /// A corridor (y 6-8) with a room above it, joined by a door at x 30-31.
    fn corridor_and_room() -> Venue {
        let mut rows = vec!["500c".to_string(); 10];
        rows.push("150.5c345.".into());
        rows.extend(vec!["125.50r325.".to_string(); 24]);
        let grid = crate::grid::GridSource {
            floor: 1,
            x0: 0.0,
            y0: 6.0,
            cell: 0.2,
            width: 500,
            rows,
        };
        Venue::new(corridor().beacons, vec![])
            .with_grids(vec![crate::grid::FloorGrid::from_source(&grid).unwrap()])
    }

    #[test]
    fn follows_someone_through_a_door() {
        let venue = corridor_and_room();
        let mut pf = ParticleFilter::new(FilterConfig::default(), ChaCha8Rng::seed_from_u64(5));
        let (mut x, mut y, mut last) = (10.0, 7.0, None);
        for k in 1..=90i64 {
            // Along the corridor to the door, then 3.3 m into the room, then still.
            let yaw = if x < 30.4 {
                0.0
            } else {
                core::f64::consts::FRAC_PI_2
            };
            if k > 6 && y < 10.2 {
                x += 0.65 * libm::cos(yaw);
                y += 0.65 * libm::sin(yaw);
                let t_ns = k * 500_000_000;
                pf.on_step(
                    &venue,
                    &Step {
                        t_ns,
                        yaw,
                        amplitude: 1.0,
                    },
                );
            }
            if k % 2 == 0 {
                let readings = venue
                    .beacons
                    .iter()
                    .enumerate()
                    .map(|(j, b)| (j, libm::hypot(x - b.x, y - b.y)))
                    .filter(|(_, d)| *d < 10.0)
                    .map(|(j, d)| (j, (-60.0 - 20.0 * libm::log10(d.max(1.0)), 1)))
                    .collect();
                last = pf.on_window(
                    &venue,
                    &BeaconWindow {
                        t_ns: k * 500_000_000,
                        readings,
                    },
                );
            }
        }
        let e = last.unwrap();
        assert!(e.y > 8.2, "still in the corridor at y = {}", e.y);
        assert!(
            libm::hypot(e.x - x, e.y - y) < 2.5,
            "({}, {}) vs ({x}, {y})",
            e.x,
            e.y
        );
    }
}
