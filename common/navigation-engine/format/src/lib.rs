//! The navigation data file: the whole campus in one file, cut into sections per building and
//! layer. A reader takes the index and then only the sections it needs; every section carries
//! its own version and checksum. A text dump converts both ways without loss.
//!
//! Layout, little-endian:
//! `MAGIC`, container version (u16), section count (u32), then one index entry per section:
//! building name (u16 length + UTF-8), layer (u8), section version (u16), offset and length
//! from the start of the file (u64 each), CRC-32 of the payload (u32). The payloads follow.
//! A payload is the layer as compact JSON for now: the spec leaves the record encoding to be
//! chosen by measuring a real building, and this keeps the first version easy to inspect.

use std::collections::BTreeMap;

use navigation_core::{Beacon, FloorGrid, GridSource, Venue, WifiFingerprint};
use serde::{de::DeserializeOwned, Deserialize, Serialize};

pub const MAGIC: &[u8; 8] = b"MBNAVDAT";
pub const CONTAINER_VERSION: u16 = 1;

/// Everything known about the campus.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct DataFile {
    pub buildings: BTreeMap<String, Building>,
}

/// One building's layers; a reader may load any subset.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Building {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub geometry: Option<Geometry>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub semantics: Option<Semantics>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub references: Option<References>,
}

/// Levels and the walkable grid of each floor, in the building's metre frame.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Geometry {
    pub levels: Vec<Level>,
    pub grids: Vec<GridSource>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Level {
    /// The engine's floor number: ground floor 0, basement -1.
    pub floor: i32,
    /// The name on the building's signs, such as "T" or "1i".
    pub name: String,
    /// Height of the floor above the ground floor, metres.
    pub elevation_m: f64,
}

/// Rooms and other places people ask for by name.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Semantics {
    pub rooms: Vec<Room>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Room {
    /// The official code, such as "2001".
    pub code: String,
    pub floor: i32,
    /// Where the code is drawn on the plan, metres.
    pub x: f64,
    pub y: f64,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub category: String,
}

/// Fixed radio references: beacons, and Wi-Fi scans of known floor.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct References {
    pub beacons: Vec<BeaconRef>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub wifi_floor: Vec<WifiRef>,
}

/// A Wi-Fi scan recorded on a survey walk: its floor and dBm by BSSID.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct WifiRef {
    pub floor: i32,
    pub aps: BTreeMap<String, f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct BeaconRef {
    pub label: String,
    pub ids: Vec<String>,
    pub floor: i32,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub p1m: f64,
    pub n: f64,
}

/// The kinds of section a building can have.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Layer {
    Geometry = 1,
    Semantics = 2,
    References = 3,
}

impl Layer {
    pub const ALL: [Layer; 3] = [Layer::Geometry, Layer::Semantics, Layer::References];

    fn from_u8(v: u8) -> Option<Layer> {
        Layer::ALL.into_iter().find(|l| *l as u8 == v)
    }

    /// The newest version of each layer this reader understands.
    pub fn version(self) -> u16 {
        1
    }

    pub fn name(self) -> &'static str {
        match self {
            Layer::Geometry => "geometry",
            Layer::Semantics => "semantics",
            Layer::References => "references",
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum FormatError {
    NotADataFile,
    UnsupportedContainer(u16),
    Truncated(&'static str),
    OutOfBounds {
        building: String,
        layer: u8,
    },
    BadChecksum {
        building: String,
        layer: &'static str,
    },
    NewerSection {
        building: String,
        layer: &'static str,
        version: u16,
    },
    DuplicateSection {
        building: String,
        layer: &'static str,
    },
    BadName,
    Payload {
        building: String,
        layer: &'static str,
        error: String,
    },
    Text(String),
    Venue(String),
}

impl core::fmt::Display for FormatError {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        match self {
            FormatError::NotADataFile => write!(f, "not a navigation data file"),
            FormatError::UnsupportedContainer(v) => {
                write!(f, "container version {v} is newer than this reader")
            }
            FormatError::Truncated(what) => write!(f, "file ends inside the {what}"),
            FormatError::OutOfBounds { building, layer } => {
                write!(
                    f,
                    "{building} section {layer} points past the end of the file"
                )
            }
            FormatError::BadChecksum { building, layer } => {
                write!(f, "{building} {layer} is corrupt (checksum mismatch)")
            }
            FormatError::NewerSection {
                building,
                layer,
                version,
            } => write!(
                f,
                "{building} {layer} is version {version}, newer than this reader"
            ),
            FormatError::DuplicateSection { building, layer } => {
                write!(f, "{building} has two {layer} sections")
            }
            FormatError::BadName => write!(f, "a building name is not UTF-8"),
            FormatError::Payload {
                building,
                layer,
                error,
            } => {
                write!(f, "{building} {layer} cannot be read: {error}")
            }
            FormatError::Text(e) => write!(f, "text dump cannot be read: {e}"),
            FormatError::Venue(e) => write!(f, "{e}"),
        }
    }
}

impl std::error::Error for FormatError {}

/// One section as the index describes it.
#[derive(Clone, Debug, PartialEq)]
pub struct Entry {
    pub building: String,
    /// The raw layer number: a newer writer may use layers this reader does not know.
    pub layer: u8,
    pub version: u16,
    pub offset: u64,
    pub len: u64,
    pub crc: u32,
}

impl Entry {
    pub fn layer(&self) -> Option<Layer> {
        Layer::from_u8(self.layer)
    }
}

/// The index at the head of a file: enough to fetch single sections by byte range.
#[derive(Clone, Debug, PartialEq)]
pub struct Index {
    pub entries: Vec<Entry>,
    /// Bytes from the start of the file to the end of the index.
    pub len: u64,
}

const ENTRY_MIN: usize = 2 + 1 + 2 + 8 + 8 + 4;

struct Cursor<'a> {
    b: &'a [u8],
    at: usize,
}

impl<'a> Cursor<'a> {
    fn take(&mut self, n: usize, what: &'static str) -> Result<&'a [u8], FormatError> {
        let end = self.at.checked_add(n).ok_or(FormatError::Truncated(what))?;
        let s = self
            .b
            .get(self.at..end)
            .ok_or(FormatError::Truncated(what))?;
        self.at = end;
        Ok(s)
    }
    fn u8(&mut self, what: &'static str) -> Result<u8, FormatError> {
        Ok(self.take(1, what)?[0])
    }
    fn u16(&mut self, what: &'static str) -> Result<u16, FormatError> {
        Ok(u16::from_le_bytes(self.take(2, what)?.try_into().unwrap()))
    }
    fn u32(&mut self, what: &'static str) -> Result<u32, FormatError> {
        Ok(u32::from_le_bytes(self.take(4, what)?.try_into().unwrap()))
    }
    fn u64(&mut self, what: &'static str) -> Result<u64, FormatError> {
        Ok(u64::from_le_bytes(self.take(8, what)?.try_into().unwrap()))
    }
}

impl Index {
    /// Reads the index from the head of a file; `head` may stop anywhere after the index.
    pub fn parse(head: &[u8]) -> Result<Index, FormatError> {
        let mut c = Cursor { b: head, at: 0 };
        if c.take(MAGIC.len(), "header")
            .map_err(|_| FormatError::NotADataFile)?
            != MAGIC
        {
            return Err(FormatError::NotADataFile);
        }
        let v = c.u16("header")?;
        if v > CONTAINER_VERSION {
            return Err(FormatError::UnsupportedContainer(v));
        }
        let n = c.u32("header")? as usize;
        // A count the remaining bytes cannot hold is a truncated or forged file, not an allocation.
        if n > (head.len() - c.at) / ENTRY_MIN + 1 {
            return Err(FormatError::Truncated("index"));
        }
        let mut entries = Vec::with_capacity(n);
        for _ in 0..n {
            let name_len = c.u16("index")? as usize;
            let name = core::str::from_utf8(c.take(name_len, "index")?)
                .map_err(|_| FormatError::BadName)?
                .to_string();
            entries.push(Entry {
                building: name,
                layer: c.u8("index")?,
                version: c.u16("index")?,
                offset: c.u64("index")?,
                len: c.u64("index")?,
                crc: c.u32("index")?,
            });
        }
        Ok(Index {
            entries,
            len: c.at as u64,
        })
    }

    pub fn find(&self, building: &str, layer: Layer) -> Option<&Entry> {
        self.entries
            .iter()
            .find(|e| e.building == building && e.layer == layer as u8)
    }

    pub fn buildings(&self) -> Vec<&str> {
        let mut b: Vec<&str> = self.entries.iter().map(|e| e.building.as_str()).collect();
        b.dedup();
        b
    }
}

/// The payload of one section, checked against its checksum; `file` is the whole file, or any
/// buffer that starts at offset 0 and reaches the end of the section.
pub fn section_bytes<'a>(file: &'a [u8], e: &Entry) -> Result<&'a [u8], FormatError> {
    let oob = || FormatError::OutOfBounds {
        building: e.building.clone(),
        layer: e.layer,
    };
    let start = usize::try_from(e.offset).map_err(|_| oob())?;
    let len = usize::try_from(e.len).map_err(|_| oob())?;
    let end = start.checked_add(len).ok_or_else(oob)?;
    let s = file.get(start..end).ok_or_else(oob)?;
    if crc32(s) != e.crc {
        return Err(FormatError::BadChecksum {
            building: e.building.clone(),
            layer: e.layer().map_or("unknown layer", Layer::name),
        });
    }
    Ok(s)
}

/// Reads one section without touching the others.
pub fn read_section<T: DeserializeOwned>(file: &[u8], e: &Entry) -> Result<T, FormatError> {
    let layer = e.layer().map_or("unknown layer", Layer::name);
    if let Some(l) = e.layer() {
        if e.version > l.version() {
            return Err(FormatError::NewerSection {
                building: e.building.clone(),
                layer,
                version: e.version,
            });
        }
    }
    let s = section_bytes(file, e)?;
    serde_json::from_slice(s).map_err(|err| FormatError::Payload {
        building: e.building.clone(),
        layer,
        error: err.to_string(),
    })
}

impl DataFile {
    /// The binary file. The same data always gives the same bytes.
    pub fn to_bytes(&self) -> Vec<u8> {
        let mut sections: Vec<(&str, Layer, Vec<u8>)> = vec![];
        for (name, b) in &self.buildings {
            if let Some(g) = &b.geometry {
                sections.push((name, Layer::Geometry, json(g)));
            }
            if let Some(s) = &b.semantics {
                sections.push((name, Layer::Semantics, json(s)));
            }
            if let Some(r) = &b.references {
                sections.push((name, Layer::References, json(r)));
            }
        }
        let index_len: usize = MAGIC.len()
            + 2
            + 4
            + sections
                .iter()
                .map(|(n, _, _)| ENTRY_MIN + n.len())
                .sum::<usize>();
        let mut out =
            Vec::with_capacity(index_len + sections.iter().map(|s| s.2.len()).sum::<usize>());
        out.extend_from_slice(MAGIC);
        out.extend_from_slice(&CONTAINER_VERSION.to_le_bytes());
        out.extend_from_slice(&(sections.len() as u32).to_le_bytes());
        let mut offset = index_len as u64;
        for (name, layer, payload) in &sections {
            out.extend_from_slice(&(name.len() as u16).to_le_bytes());
            out.extend_from_slice(name.as_bytes());
            out.push(*layer as u8);
            out.extend_from_slice(&layer.version().to_le_bytes());
            out.extend_from_slice(&offset.to_le_bytes());
            out.extend_from_slice(&(payload.len() as u64).to_le_bytes());
            out.extend_from_slice(&crc32(payload).to_le_bytes());
            offset += payload.len() as u64;
        }
        for (_, _, payload) in &sections {
            out.extend_from_slice(payload);
        }
        out
    }

    /// Reads every section this reader knows; sections of unknown layers are skipped.
    pub fn from_bytes(file: &[u8]) -> Result<DataFile, FormatError> {
        let index = Index::parse(file)?;
        let mut df = DataFile::default();
        for e in &index.entries {
            let Some(layer) = e.layer() else { continue };
            let b = df.buildings.entry(e.building.clone()).or_default();
            let dup = || FormatError::DuplicateSection {
                building: e.building.clone(),
                layer: layer.name(),
            };
            match layer {
                Layer::Geometry if b.geometry.is_some() => return Err(dup()),
                Layer::Semantics if b.semantics.is_some() => return Err(dup()),
                Layer::References if b.references.is_some() => return Err(dup()),
                Layer::Geometry => b.geometry = Some(read_section(file, e)?),
                Layer::Semantics => b.semantics = Some(read_section(file, e)?),
                Layer::References => b.references = Some(read_section(file, e)?),
            }
        }
        Ok(df)
    }

    /// The text dump: indented JSON, one trailing newline.
    pub fn to_text(&self) -> String {
        let mut s = serde_json::to_string_pretty(self).expect("data file types always serialise");
        s.push('\n');
        s
    }

    pub fn from_text(text: &str) -> Result<DataFile, FormatError> {
        serde_json::from_str(text).map_err(|e| FormatError::Text(e.to_string()))
    }
}

fn json<T: Serialize>(v: &T) -> Vec<u8> {
    serde_json::to_vec(v).expect("data file types always serialise")
}

impl Building {
    /// The engine's view of the building: beacons and floor grids.
    pub fn venue(&self) -> Result<Venue, FormatError> {
        let beacons = self
            .references
            .as_ref()
            .map(|r| r.beacons.iter().map(BeaconRef::to_beacon).collect())
            .unwrap_or_default();
        let grids = match &self.geometry {
            Some(g) => g
                .grids
                .iter()
                .map(FloorGrid::from_source)
                .collect::<Result<Vec<_>, _>>()
                .map_err(FormatError::Venue)?,
            None => vec![],
        };
        let wifi = self
            .references
            .iter()
            .flat_map(|r| &r.wifi_floor)
            .map(|w| WifiFingerprint {
                floor: w.floor,
                aps: w.aps.clone(),
            })
            .collect();
        Ok(Venue::new(beacons, vec![])
            .with_grids(grids)
            .with_wifi(wifi))
    }
}

impl BeaconRef {
    pub fn to_beacon(&self) -> Beacon {
        Beacon {
            label: self.label.clone(),
            ids: self.ids.clone(),
            floor: self.floor,
            x: self.x,
            y: self.y,
            z: self.z,
            p1m: self.p1m,
            n: self.n,
        }
    }
}

/// CRC-32 (IEEE 802.3, as in zip and PNG).
pub fn crc32(data: &[u8]) -> u32 {
    let mut crc = !0u32;
    for &b in data {
        crc ^= b as u32;
        for _ in 0..8 {
            crc = if crc & 1 != 0 {
                (crc >> 1) ^ 0xEDB8_8320
            } else {
                crc >> 1
            };
        }
    }
    !crc
}
