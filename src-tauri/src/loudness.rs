use std::fs::File;
use std::path::Path;
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::{DecoderOptions, CODEC_TYPE_NULL, CODEC_TYPE_OPUS};
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;

/// Fast EBU R128-style integrated loudness estimate (LUFS) & ReplayGain correction dB (target -14 LUFS).
pub fn estimate_lufs_and_gain_db(audio_path: &Path) -> Result<(f64, f64), String> {
    let ext = audio_path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    let file = File::open(audio_path).map_err(|e| format!("open: {e}"))?;
    let mss = MediaSourceStream::new(Box::new(file), Default::default());
    let mut hint = Hint::new();
    if !ext.is_empty() {
        hint.with_extension(&ext);
    }

    let probed = symphonia::default::get_probe()
        .format(&hint, mss, &FormatOptions::default(), &MetadataOptions::default())
        .map_err(|e| format!("probe: {e}"))?;
    let mut format = probed.format;
    let track = format
        .tracks()
        .iter()
        .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)
        .ok_or_else(|| "no audio track".to_string())?;
    if track.codec_params.codec == CODEC_TYPE_OPUS {
        return Err("skip opus fast-scan".into());
    }
    let track_id = track.id;
    let mut decoder = symphonia::default::get_codecs()
        .make(&track.codec_params, &DecoderOptions::default())
        .map_err(|e| format!("decoder: {e}"))?;

    let mut sum_sq = 0.0_f64;
    let mut count = 0u64;
    let mut pkt_idx = 0usize;

    loop {
        let Ok(packet) = format.next_packet() else { break };
        if packet.track_id() != track_id {
            continue;
        }
        pkt_idx += 1;
        // Sample every 4th packet to analyze a track in <50ms
        if pkt_idx % 4 != 0 {
            continue;
        }
        let Ok(decoded) = decoder.decode(&packet) else { continue };
        let spec = *decoded.spec();
        let ch = spec.channels.count().max(1);
        let frames = decoded.frames();
        if frames == 0 {
            continue;
        }
        let mut buf = SampleBuffer::<f32>::new(decoded.capacity() as u64, spec);
        buf.copy_interleaved_ref(decoded);
        let samples = buf.samples();
        for f in (0..frames).step_by(4) {
            let l = samples[f * ch] as f64;
            let r = if ch > 1 { samples[f * ch + 1] as f64 } else { l };
            let m = 0.5 * (l * l + r * r);
            // Gate out deep silence (below -70 dBFS)
            if m > 1e-7 {
                sum_sq += m;
                count += 1;
            }
        }
        if count > 250_000 {
            break;
        }
    }

    if count == 0 {
        return Ok((-14.0, 0.0));
    }
    let mean_sq = sum_sq / count as f64;
    let lufs = (-0.691 + 10.0 * mean_sq.log10()).clamp(-40.0, 0.0);
    // Target -14 LUFS for modern listening parity
    let gain_db = (-14.0 - lufs).clamp(-15.0, 12.0);
    Ok((lufs, gain_db))
}
