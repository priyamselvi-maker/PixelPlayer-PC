use crate::db::Database;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RankedItem {
    pub id: Option<i64>,
    pub name: String,
    pub subtitle: String,
    pub art_hash: Option<String>,
    pub plays: i64,
    pub total_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListeningStats {
    pub total_plays: i64,
    pub total_minutes: u64,
    pub unique_tracks: i64,
    pub unique_artists: i64,
    pub streak_days: i64,
    pub range_label: String,
    pub top_tracks: Vec<RankedItem>,
    pub top_artists: Vec<RankedItem>,
    pub top_albums: Vec<RankedItem>,
}

pub fn compute_listening_stats(db: &Database, range: &str) -> Result<ListeningStats, String> {
    let cutoff = match range {
        "7d" => Some(chrono_now_secs() - 7 * 86_400),
        "30d" => Some(chrono_now_secs() - 30 * 86_400),
        "90d" => Some(chrono_now_secs() - 90 * 86_400),
        "365d" => Some(chrono_now_secs() - 365 * 86_400),
        _ => None,
    };
    let range_label = match range {
        "7d" => "Last 7 Days",
        "30d" => "Last 30 Days",
        "90d" => "Last 90 Days",
        "365d" => "This Year",
        _ => "All Time",
    }
    .to_string();

    db.compute_stats(cutoff, &range_label)
}

fn chrono_now_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}
