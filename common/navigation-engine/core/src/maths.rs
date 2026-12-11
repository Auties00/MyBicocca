use rand_chacha::ChaCha8Rng;
use rand_core::RngCore;

pub const TAU: f64 = core::f64::consts::TAU;

/// Uniform in [0, 1).
pub fn uniform(rng: &mut ChaCha8Rng) -> f64 {
    (rng.next_u64() >> 11) as f64 * (1.0 / (1u64 << 53) as f64)
}

/// Standard normal (Box-Muller, one value per call so the stream stays simple to reason about).
pub fn normal(rng: &mut ChaCha8Rng) -> f64 {
    let u1 = uniform(rng).max(1e-300);
    let u2 = uniform(rng);
    libm::sqrt(-2.0 * libm::log(u1)) * libm::cos(TAU * u2)
}

pub fn wrap_angle(a: f64) -> f64 {
    a - TAU * libm::floor((a + core::f64::consts::PI) / TAU)
}

pub fn deg(d: f64) -> f64 {
    d * core::f64::consts::PI / 180.0
}
