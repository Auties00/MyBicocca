use crate::filter::Estimate;

#[derive(Clone, Debug)]
pub struct DisplayConfig {
    /// How long a beacon correction takes to fade to a third while walking, seconds.
    pub fade_s: f64,
    /// The same while standing, when corrections are mostly noise around one spot.
    pub still_fade_s: f64,
    /// A correction this long or longer is shown at once, metres.
    pub snap_m: f64,
    /// The floor shown changes at most once in this long, seconds.
    pub floor_hold_s: f64,
}

impl Default for DisplayConfig {
    fn default() -> Self {
        // Tuned on the replays of visits 2 to 5 (fieldwork tracks.py).
        DisplayConfig {
            fade_s: 0.7,
            still_fade_s: 6.0,
            snap_m: 8.0,
            floor_hold_s: 3.0,
        }
    }
}

/// No step for this long counts as standing.
const STILL_AFTER_NS: i64 = 1_500_000_000;

/// The position to draw. Steps move it at once, the jump a beacon window makes is spread over the
/// next second or so, and the floor shown changes at most once per [`DisplayConfig::floor_hold_s`]
/// unless the barometer moves it, since around stairs the estimate flips between floors.
#[derive(Clone, Debug)]
pub struct DisplaySmoother {
    cfg: DisplayConfig,
    offset: (f64, f64),
    offset_floor: i32,
    offset_ns: i64,
    last_step_ns: i64,
    /// The last position shown, and since when its floor is.
    shown: Option<(Estimate, i64)>,
}

impl DisplaySmoother {
    pub fn new(cfg: DisplayConfig) -> Self {
        DisplaySmoother {
            cfg,
            offset: (0.0, 0.0),
            offset_floor: i32::MIN,
            offset_ns: 0,
            last_step_ns: i64::MIN / 2,
            shown: None,
        }
    }

    pub fn on_step(&mut self, t_ns: i64) {
        self.last_step_ns = t_ns;
    }

    fn offset_at(&self, t_ns: i64) -> (f64, f64) {
        let dt = (t_ns - self.offset_ns).max(0) as f64 * 1e-9;
        let fade = if t_ns - self.last_step_ns > STILL_AFTER_NS {
            self.cfg.still_fade_s
        } else {
            self.cfg.fade_s
        };
        let k = libm::exp(-dt / fade);
        (self.offset.0 * k, self.offset.1 * k)
    }

    /// A beacon window moved the estimate from `before` to `after`.
    pub fn on_correction(&mut self, before: &Estimate, after: &Estimate) {
        let (ox, oy) = self.offset_at(after.t_ns);
        let o = (ox + before.x - after.x, oy + before.y - after.y);
        self.offset = if before.floor != after.floor || libm::hypot(o.0, o.1) >= self.cfg.snap_m {
            (0.0, 0.0)
        } else {
            o
        };
        self.offset_floor = after.floor;
        self.offset_ns = after.t_ns;
    }

    /// The barometer moved the estimate to another floor: show it as it is, and let it stay.
    pub fn on_floor_change(&mut self) {
        self.offset = (0.0, 0.0);
        self.shown = None;
    }

    /// What to draw for the estimate `e`.
    pub fn show(&mut self, e: Estimate) -> Estimate {
        let t = e.t_ns;
        let since = match self.shown {
            Some((last, since)) if last.floor != e.floor => {
                if t - since < (self.cfg.floor_hold_s * 1e9) as i64 {
                    return Estimate { t_ns: t, ..last };
                }
                t
            }
            Some((_, since)) => since,
            None => t,
        };
        let mut out = e;
        if e.floor == self.offset_floor {
            let (ox, oy) = self.offset_at(t);
            out.x += ox;
            out.y += oy;
        }
        self.shown = Some((out, since));
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(t_s: f64, x: f64, floor: i32) -> Estimate {
        Estimate {
            t_ns: (t_s * 1e9) as i64,
            x,
            y: 0.0,
            floor,
            heading: None,
            radius68: 2.0,
            confidence: 1.0,
            bias_db: 0.0,
        }
    }

    fn walking() -> DisplaySmoother {
        let mut s = DisplaySmoother::new(DisplayConfig {
            fade_s: 1.0,
            ..DisplayConfig::default()
        });
        s.on_step(0);
        s
    }

    #[test]
    fn a_correction_fades_in_instead_of_hopping() {
        let mut s = walking();
        s.on_correction(&at(1.0, 10.0, 1), &at(1.0, 13.0, 1));
        assert!((s.show(at(1.0, 13.0, 1)).x - 10.0).abs() < 1e-9);
        s.on_step(1_900_000_000);
        let later = s.show(at(2.0, 13.0, 1)).x;
        assert!(later > 11.8 && later < 12.0, "{later}");
    }

    #[test]
    fn corrections_fade_slower_while_standing() {
        let mut s = walking();
        s.on_correction(&at(10.0, 10.0, 1), &at(10.0, 13.0, 1));
        let standing = s.show(at(11.0, 13.0, 1)).x;
        assert!(standing < 10.6, "{standing}");
    }

    #[test]
    fn long_jumps_show_at_once() {
        let mut s = walking();
        s.on_correction(&at(1.0, 0.0, 1), &at(1.0, 20.0, 1));
        assert_eq!(s.show(at(1.0, 20.0, 1)).x, 20.0);
    }

    #[test]
    fn a_quick_flip_back_to_the_last_floor_is_not_shown() {
        let mut s = walking();
        s.show(at(0.0, 5.0, 2));
        assert_eq!(s.show(at(3.5, 6.0, 1)).floor, 1);
        let back = s.show(at(4.5, 7.0, 2));
        assert_eq!((back.floor, back.x, back.t_ns), (1, 6.0, 4_500_000_000));
        assert_eq!(s.show(at(7.0, 8.0, 2)).floor, 2);
    }

    #[test]
    fn a_barometer_change_shows_at_once() {
        let mut s = walking();
        s.show(at(0.0, 5.0, 1));
        s.on_floor_change();
        assert_eq!(s.show(at(0.5, 5.0, 2)).floor, 2);
    }
}
