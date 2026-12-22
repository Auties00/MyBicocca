//! Floors from Wi-Fi. A scan is compared with reference scans of known floor, recorded on survey
//! walks; the nearest ones vote. On visit 5 this told floor 1 from floor 2 in 98% of scans, while
//! as a position it is several times coarser than the beacons, so it only weighs floors.

use std::collections::BTreeMap;

/// One reference scan: the floor it was recorded on and the access points heard, dBm by BSSID.
#[derive(Clone, Debug, PartialEq)]
pub struct WifiFingerprint {
    pub floor: i32,
    pub aps: BTreeMap<String, f64>,
}

/// An access point not heard counts as this, dBm.
const UNHEARD_DBM: f64 = -100.0;
/// A scan sharing fewer access points than this with the references says nothing.
const MIN_SHARED: usize = 3;
/// Votes added to every floor, so one scan never rules a floor out.
const PRIOR_VOTES: f64 = 0.5;

/// The share of the `k` nearest references on each floor, or None when the scan cannot be placed.
pub fn floor_odds(
    refs: &[WifiFingerprint],
    scan: &[(String, f64)],
    k: usize,
) -> Option<BTreeMap<i32, f64>> {
    if refs.is_empty() || k == 0 {
        return None;
    }
    let heard: BTreeMap<&str, f64> = scan.iter().map(|(b, r)| (b.as_str(), *r)).collect();
    let shared = heard
        .keys()
        .filter(|b| refs.iter().any(|r| r.aps.contains_key(**b)))
        .count();
    if shared < MIN_SHARED {
        return None;
    }
    let mut d: Vec<(f64, usize)> = refs
        .iter()
        .enumerate()
        .map(|(i, r)| {
            let mut sum = 0.0;
            for (b, v) in &heard {
                let e = v - r.aps.get(*b).copied().unwrap_or(UNHEARD_DBM);
                sum += e * e;
            }
            for (b, v) in &r.aps {
                if !heard.contains_key(b.as_str()) {
                    let e = v - UNHEARD_DBM;
                    sum += e * e;
                }
            }
            (sum, i)
        })
        .collect();
    d.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
    let mut votes: BTreeMap<i32, f64> = refs.iter().map(|r| (r.floor, PRIOR_VOTES)).collect();
    for (_, i) in d.iter().take(k) {
        *votes.get_mut(&refs[*i].floor).unwrap() += 1.0;
    }
    let total: f64 = votes.values().sum();
    Some(votes.into_iter().map(|(f, v)| (f, v / total)).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fp(floor: i32, aps: &[(&str, f64)]) -> WifiFingerprint {
        WifiFingerprint {
            floor,
            aps: aps.iter().map(|(b, r)| (b.to_string(), *r)).collect(),
        }
    }

    fn scan(aps: &[(&str, f64)]) -> Vec<(String, f64)> {
        aps.iter().map(|(b, r)| (b.to_string(), *r)).collect()
    }

    #[test]
    fn the_nearest_scans_vote_for_their_floor() {
        let refs = vec![
            fp(1, &[("a", -50.0), ("b", -60.0), ("c", -80.0)]),
            fp(1, &[("a", -52.0), ("b", -62.0), ("c", -78.0)]),
            fp(2, &[("a", -80.0), ("b", -55.0), ("c", -50.0)]),
        ];
        let o = floor_odds(&refs, &scan(&[("a", -51.0), ("b", -61.0), ("c", -79.0)]), 2).unwrap();
        assert!(o[&1] > 0.7 && o[&2] > 0.0, "{o:?}");
        assert!((o.values().sum::<f64>() - 1.0).abs() < 1e-12);
    }

    #[test]
    fn a_scan_with_too_little_in_common_says_nothing() {
        let refs = vec![fp(1, &[("a", -50.0), ("b", -60.0), ("c", -80.0)])];
        assert_eq!(
            floor_odds(&refs, &scan(&[("a", -50.0), ("x", -60.0)]), 3),
            None
        );
        assert_eq!(floor_odds(&[], &scan(&[("a", -50.0)]), 3), None);
    }
}
