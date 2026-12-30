use std::fs::File;
use std::path::Path;
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::{DecoderOptions, CODEC_TYPE_NULL, CODEC_TYPE_OPUS};
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;

pub const WAVEFORM_BARS: usize = 120;

/// Decode normalized RMS amplitude peaks (`0.0..=1.0`, length `WAVEFORM_BARS`) for `audio_path`.
/// Uses fast packet striding so even long FLACs analyze in milliseconds without blocking playback.
pub fn compute_waveform(audio_path: &Path) -> Result<Vec<f32>, String> {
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
    let track_id = track.id;
    let params = track.codec_params.clone();

    if params.codec == CODEC_TYPE_OPUS {
        // Return a clean smooth envelope fallback for Opus packets not decoded via symphonia
        let mut out = vec![0.35_f32; WAVEFORM_BARS];
        let mut i = 0usize;
        while let Ok(pkt) = format.next_packet() {
            if pkt.track_id() != track_id {
                continue;
            }
            let len_norm = ((pkt.data.len() as f32) / 260.0).clamp(0.12, 1.0);
            let bucket = (i * WAVEFORM_BARS) / (i + 200).max(1);
            if bucket < WAVEFORM_BARS {
                out[bucket] = 0.7 * out[bucket] + 0.3 * len_norm;
            }
            i += 1;
        }
        return Ok(normalize_levels(&out));
    }

    let mut decoder = symphonia::default::get_codecs()
        .make(&params, &DecoderOptions::default())
        .map_err(|e| format!("decoder: {e}"))?;

    let est_frames = params.n_frames.unwrap_or(44_100 * 180) as usize;
    let mut sums = vec![0.0_f64; WAVEFORM_BARS];
    let mut counts = vec![0u64; WAVEFORM_BARS];
    let mut total_frames = 0usize;
    let mut pkt_idx = 0usize;

    loop {
        let packet = match format.next_packet() {
            Ok(p) => p,
            Err(_) => break,
        };
        if packet.track_id() != track_id {
            continue;
        }
        pkt_idx += 1;
        // Stride every 2nd packet on long files to stay ultra-fast & RAM-friendly
        if est_frames > 44_100 * 90 && pkt_idx % 2 == 1 {
            continue;
        }
        let Ok(decoded) = decoder.decode(&packet) else {
            continue;
        };
        let frames = decoded.frames();
        if frames == 0 {
            continue;
        }
        let spec = *decoded.spec();
        let ch = spec.channels.count().max(1);
        let mut buf = SampleBuffer::<f32>::new(decoded.capacity() as u64, spec);
        buf.copy_interleaved_ref(decoded);
        let samples = buf.samples();

        let mut energy = 0.0_f64;
        let step = (frames / 32).max(1);
        let mut sc = 0u64;
        for f in (0..frames).step_by(step) {
            let s = samples[f * ch] as f64;
            energy += s * s;
            sc += 1;
        }
        let rms = if sc > 0 { (energy / sc as f64).sqrt() } else { 0.0 };
        let bucket = ((total_frames as f64 / est_frames.max(1) as f64) * (WAVEFORM_BARS - 1) as f64)
            .clamp(0.0, (WAVEFORM_BARS - 1) as f64) as usize;
        sums[bucket] += rms;
        counts[bucket] += 1;
        total_frames += frames * if est_frames > 44_100 * 90 { 2 } else { 1 };
    }

    let raw: Vec<f32> = sums
        .iter()
        .zip(counts.iter())
        .map(|(&s, &c)| if c > 0 { (s / c as f64) as f32 } else { 0.0 })
        .collect();

    Ok(normalize_levels(&raw))
}

fn normalize_levels(raw: &[f32]) -> Vec<f32> {
    let max = raw.iter().copied().fold(0.001_f32, f32::max);
    let mut filled = raw.to_vec();
    // Fill any empty strided buckets with neighbors
    for i in 1..filled.len() {
        if filled[i] <= 0.0001 {
            filled[i] = filled[i - 1];
        }
    }
    filled
        .into_iter()
        .map(|v| (v / max).powf(0.75).clamp(0.12, 1.0))
        .collect()
}
