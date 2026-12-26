//! Indoor positioning core: a signal front end that turns raw sensor rows into steps and beacon
//! windows, and a particle filter that turns those into a position estimate.
//!
//! Determinism: maths goes through `libm`, randomness through one seeded ChaCha generator, and
//! every map is ordered, so a recording replays identically on every platform.

pub mod display;
pub mod engine;
pub mod event;
pub mod filter;
pub mod floors;
pub mod grid;
pub mod maths;
pub mod signal;
pub mod venue;

pub use display::{DisplayConfig, DisplaySmoother};
pub use engine::{Engine, EngineConfig};
pub use event::SensorEvent;
pub use filter::Estimate;
pub use grid::{CellClass, FloorGrid, GridSource};
pub use venue::{Beacon, Venue, WalkableArea};
