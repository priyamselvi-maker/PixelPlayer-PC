use crate::dsp::{FilterKind, ParametricFilter};
use flate2::read::GzDecoder;
use serde::{Deserialize, Serialize};
use std::io::Read;
use std::sync::OnceLock;

const AUTOEQ_GZIP: &[u8] = include_bytes!("../assets/autoeq_profiles.tsv.gzip");

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoEqProfile {
    pub name: String,
    pub source: String,
    pub rig: String,
    pub recommended: bool,
    pub preamp_db: f64,
    pub filters: Vec<ParametricFilter>,
}

static PROFILES: OnceLock<Vec<AutoEqProfile>> = OnceLock::new();

fn load_profiles() -> &'static [AutoEqProfile] {
    PROFILES.get_or_init(|| {
        let mut decoder = GzDecoder::new(AUTOEQ_GZIP);
        let mut raw = String::new();
        if decoder.read_to_string(&mut raw).is_err() {
            return Vec::new();
        }
        let mut list = Vec::with_capacity(4096);
        for line in raw.lines() {
            if line.is_empty() || line.starts_with('#') {
                continue;
            }
            let cols: Vec<&str> = line.split('\t').collect();
            if cols.len() < 6 {
                continue;
            }
            let preamp_db = cols[4].parse::<f64>().unwrap_or(0.0);
            let mut filters = Vec::new();
            for spec in cols[5].split(',') {
                let parts: Vec<&str> = spec.split(':').collect();
                if parts.len() < 4 {
                    continue;
                }
                let kind = match parts[0] {
                    "L" => FilterKind::LowShelf,
                    "H" => FilterKind::HighShelf,
                    "P" => FilterKind::Peak,
                    _ => continue,
                };
                if let (Ok(freq_hz), Ok(gain_db), Ok(q)) = (
                    parts[1].parse::<f64>(),
                    parts[2].parse::<f64>(),
                    parts[3].parse::<f64>(),
                ) {
                    filters.push(ParametricFilter { kind, freq_hz, gain_db, q, enabled: true });
                }
            }
            if !filters.is_empty() {
                list.push(AutoEqProfile {
                    name: cols[0].to_string(),
                    source: cols[1].to_string(),
                    rig: cols[2].to_string(),
                    recommended: cols[3] == "1",
                    preamp_db,
                    filters,
                });
            }
        }
        list
    })
}

pub fn profile_count() -> usize {
    load_profiles().len()
}

pub fn search_profiles(query: &str, rig_filter: Option<&str>, limit: usize) -> Vec<AutoEqProfile> {
    let all = load_profiles();
    let q = query.trim().to_ascii_lowercase();
    let rf = rig_filter.map(|r| r.trim().to_ascii_lowercase()).filter(|r| !r.is_empty() && r != "all");
    let terms: Vec<&str> = q.split_whitespace().collect();
    all.iter()
        .filter(|p| {
            if let Some(ref rig_q) = rf {
                if !p.rig.to_ascii_lowercase().contains(rig_q) {
                    return false;
                }
            }
            if terms.is_empty() {
                return true;
            }
            let hay = format!("{} {} {}", p.name, p.source, p.rig).to_ascii_lowercase();
            terms.iter().all(|t| hay.contains(t))
        })
        .take(limit)
        .cloned()
        .collect()
}
