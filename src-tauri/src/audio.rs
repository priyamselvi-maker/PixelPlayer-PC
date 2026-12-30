use crate::dsp::{EqSettings, EqualizerDsp};
use crate::models::AudioDiagnostics;
use crate::sola::SolaTimeStretch;
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{SampleFormat, Stream, StreamConfig};
use parking_lot::Mutex;
use rtrb::{Consumer, RingBuffer};
use rustfft::{num_complex::Complex, FftPlanner};
use std::fs::File;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::{Decoder, DecoderOptions, CODEC_TYPE_NULL, CODEC_TYPE_OPUS};
use symphonia::core::errors::Error as SymphError;
use symphonia::core::formats::{FormatOptions, FormatReader, SeekMode, SeekTo};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;
use symphonia::core::units::Time;

const FFT_SIZE: usize = 1024;
const VIS_BANDS: usize = 32;

enum AudioCmd {
    Load {
        epoch: u64,
        track_id: i64,
        path: PathBuf,
        autoplay: bool,
        start_ms: u64,
        replay_gain_db: f64,
    },
    QueueNext {
        epoch: u64,
        track_id: i64,
        path: PathBuf,
        replay_gain_db: f64,
        transition_override: Option<(f32, String)>,
    },
    ClearNext,
    Play {
        epoch: u64,
    },
    Pause {
        epoch: u64,
    },
    Seek {
        epoch: u64,
        position_ms: u64,
    },
    Stop {
        epoch: u64,
    },
    SetEq(EqSettings),
    SetCrossfadeSecs(f32),
    SetFadeMs(u32),
    SetPlaybackSpeed(f32),
    SetSkipSilence(bool),
    SetOutputDevice(Option<String>),
}

/// Clamp seek target cleanly before EOF so seeking to 99.9% never double-skips.
pub fn clamp_seek_ms(position_ms: u64, duration_ms: u64) -> u64 {
    if duration_ms > 300 {
        position_ms.min(duration_ms.saturating_sub(150))
    } else if duration_ms > 0 {
        position_ms.min(duration_ms.saturating_sub(50))
    } else {
        position_ms
    }
}

/// Safe crossfade duration clamped to <= 1/3 of the shorter track, and disabled
/// for short tracks (< 10s) so short clips never break or double-skip.
pub fn effective_crossfade_ms(cfg_secs: f32, cur_dur_ms: u64, next_dur_ms: u64) -> u64 {
    if !cfg_secs.is_finite() || cfg_secs < 0.5 || cur_dur_ms == 0 {
        return 0;
    }
    let shorter_ms = if next_dur_ms > 0 {
        cur_dur_ms.min(next_dur_ms)
    } else {
        cur_dur_ms
    };
    if shorter_ms < 10_000 {
        return 0;
    }
    let max_xfade_ms = shorter_ms / 3;
    let eff = ((cfg_secs * 1000.0) as u64).min(max_xfade_ms);
    if eff >= 300 { eff } else { 0 }
}

/// Pure helper checking whether an event/snapshot epoch is valid for the active epoch.
#[inline]
pub fn is_epoch_current(event_epoch: u64, current_epoch: u64) -> bool {
    event_epoch == current_epoch
}

/// Coalesces a batch of pending commands so rapid Back/Next skipping ONLY opens
/// and decodes the single latest `Load` matching `current_epoch`, dropping every
/// stale intermediate `Load`, `QueueNext`, `Seek`, `Play`, and `Pause`.
fn coalesce_audio_cmds(pending: Vec<AudioCmd>, current_epoch: u64) -> Vec<AudioCmd> {
    let newest_load_epoch = pending
        .iter()
        .filter_map(|c| match c {
            AudioCmd::Load { epoch, .. } => Some(*epoch),
            _ => None,
        })
        .max();

    let min_epoch = newest_load_epoch
        .map(|e| e.max(current_epoch))
        .unwrap_or(current_epoch);

    let mut kept_newest_load = false;
    let mut rev_out = Vec::with_capacity(pending.len());
    for cmd in pending.into_iter().rev() {
        match &cmd {
            AudioCmd::Load { epoch, .. } => {
                if *epoch < current_epoch || kept_newest_load || Some(*epoch) != newest_load_epoch {
                    continue;
                }
                kept_newest_load = true;
                rev_out.push(cmd);
            }
            AudioCmd::QueueNext { epoch, .. } => {
                if *epoch < min_epoch {
                    continue;
                }
                rev_out.push(cmd);
            }
            AudioCmd::Seek { epoch, .. }
            | AudioCmd::Play { epoch }
            | AudioCmd::Pause { epoch } => {
                if *epoch < min_epoch {
                    continue;
                }
                rev_out.push(cmd);
            }
            AudioCmd::Stop { epoch } => {
                if *epoch < current_epoch {
                    continue;
                }
                rev_out.push(cmd);
            }
            AudioCmd::ClearNext
            | AudioCmd::SetEq(_)
            | AudioCmd::SetCrossfadeSecs(_)
            | AudioCmd::SetFadeMs(_)
            | AudioCmd::SetPlaybackSpeed(_)
            | AudioCmd::SetSkipSilence(_)
            | AudioCmd::SetOutputDevice(_) => {
                rev_out.push(cmd);
            }
        }
    }
    rev_out.reverse();
    rev_out
}

pub struct SharedAudioState {
    pub track_id: Mutex<Option<i64>>,
    pub is_playing: AtomicBool,
    pub position_ms: AtomicU64,
    pub duration_ms: AtomicU64,
    pub volume_bits: AtomicU32,
    pub muted: AtomicBool,
    pub error: Mutex<Option<String>>,
    /// Set when a track finishes naturally without a gapless/crossfade successor: `(playback_epoch, track_id)`.
    pub ended_track_id: Mutex<Option<(u64, i64)>>,
    /// Set when the engine seamlessly transitioned to a pre-buffered next track: `(playback_epoch, track_id)`.
    pub transitioned_to: Mutex<Option<(u64, i64)>>,
    /// Monotonic authoritative epoch incremented on every explicit Load / Stop.
    pub playback_epoch: AtomicU64,
    /// Incremented whenever the ring buffer must be flushed (hard load / seek / stop).
    pub flush_epoch: AtomicU64,
    /// Updated by the CPAL callback after draining the ring buffer & resetting `frames_played`.
    pub flush_acked_epoch: AtomicU64,
    /// Incremented on every load/seek so the frontend can ignore stale position ticks.
    pub seek_epoch: AtomicU64,
    /// Toggleable live visualizer feed (zero FFT CPU cost when false).
    pub visualizer_enabled: AtomicBool,
    pub spectrum: Mutex<[f32; VIS_BANDS]>,
    pub output_sample_rate: AtomicU32,
    pub fade_ms: AtomicU32,
    pub play_fade_ms: AtomicU32,
    pub pause_fade_ms: AtomicU32,
    pub pitch_preserve: AtomicBool,
    pub output_disconnected: AtomicBool,
    pub fade_gain_bits: AtomicU32,
    pub speed_bits: AtomicU32,
    pub skip_silence: AtomicBool,
    pub underrun_count: AtomicU64,
    pub active_decoder_name: Mutex<String>,
    pub active_codec_name: Mutex<String>,
    pub source_sample_rate: AtomicU32,
    pub buffer_frames: AtomicU32,
    pub crossfade_bits: AtomicU32,
    pub dsp_eq_enabled: AtomicBool,
    pub dsp_parametric_active: AtomicU32,
    pub dsp_autoeq_name: Mutex<Option<String>>,
    pub dsp_crossfeed_label: Mutex<String>,
    pub dsp_night_label: Mutex<String>,
    pub dsp_virtualizer_pct: AtomicU32,
    pub dsp_loudness_bits: AtomicU64,
    pub dsp_balance_bits: AtomicU64,
}

impl SharedAudioState {
    fn new() -> Self {
        Self {
            track_id: Mutex::new(None),
            is_playing: AtomicBool::new(false),
            position_ms: AtomicU64::new(0),
            duration_ms: AtomicU64::new(0),
            volume_bits: AtomicU32::new(0.85_f32.to_bits()),
            muted: AtomicBool::new(false),
            error: Mutex::new(None),
            ended_track_id: Mutex::new(None),
            transitioned_to: Mutex::new(None),
            playback_epoch: AtomicU64::new(0),
            flush_epoch: AtomicU64::new(0),
            flush_acked_epoch: AtomicU64::new(0),
            seek_epoch: AtomicU64::new(0),
            visualizer_enabled: AtomicBool::new(false),
            spectrum: Mutex::new([0.0; VIS_BANDS]),
            output_sample_rate: AtomicU32::new(48_000),
            fade_ms: AtomicU32::new(50),
            play_fade_ms: AtomicU32::new(60),
            pause_fade_ms: AtomicU32::new(50),
            pitch_preserve: AtomicBool::new(false),
            output_disconnected: AtomicBool::new(false),
            fade_gain_bits: AtomicU32::new(0.0_f32.to_bits()),
            speed_bits: AtomicU32::new(1.0_f32.to_bits()),
            skip_silence: AtomicBool::new(false),
            underrun_count: AtomicU64::new(0),
            active_decoder_name: Mutex::new("Idle".into()),
            active_codec_name: Mutex::new("-".into()),
            source_sample_rate: AtomicU32::new(0),
            buffer_frames: AtomicU32::new(96_000),
            crossfade_bits: AtomicU32::new(0.0_f32.to_bits()),
            dsp_eq_enabled: AtomicBool::new(false),
            dsp_parametric_active: AtomicU32::new(0),
            dsp_autoeq_name: Mutex::new(None),
            dsp_crossfeed_label: Mutex::new("Off".into()),
            dsp_night_label: Mutex::new("Off".into()),
            dsp_virtualizer_pct: AtomicU32::new(0),
            dsp_loudness_bits: AtomicU64::new(0.0_f64.to_bits()),
            dsp_balance_bits: AtomicU64::new(0.0_f64.to_bits()),
        }
    }

    pub fn volume(&self) -> f32 {
        f32::from_bits(self.volume_bits.load(Ordering::Relaxed)).clamp(0.0, 1.0)
    }

    pub fn speed(&self) -> f32 {
        f32::from_bits(self.speed_bits.load(Ordering::Relaxed)).clamp(0.5, 2.0)
    }
}

pub fn list_output_devices() -> (Vec<String>, String, u32, u16) {
    let host = cpal::default_host();
    let default_dev = host.default_output_device();
    let default_name = default_dev
        .as_ref()
        .and_then(|d| d.name().ok())
        .unwrap_or_else(|| "System Default".into());
    let (sr, ch) = default_dev
        .as_ref()
        .and_then(|d| d.default_output_config().ok())
        .map(|c| (c.sample_rate().0, c.channels()))
        .unwrap_or((48_000, 2));
    let mut names = Vec::new();
    if let Ok(devs) = host.output_devices() {
        for d in devs {
            if let Ok(n) = d.name() {
                names.push(n);
            }
        }
    }
    if names.is_empty() {
        names.push(default_name.clone());
    }
    (names, default_name, sr, ch)
}

pub struct AudioEngine {
    tx: Sender<AudioCmd>,
    pub state: Arc<SharedAudioState>,
}

impl AudioEngine {
    pub fn new() -> Self {
        let state = Arc::new(SharedAudioState::new());
        let (tx, rx) = mpsc::channel();
        let thread_state = Arc::clone(&state);

        thread::Builder::new()
            .name("pixelplayer-audio".into())
            .spawn(move || run_audio_thread(rx, thread_state))
            .expect("spawn audio thread");

        Self { tx, state }
    }

    pub fn load_and_play(&self, track_id: i64, path: PathBuf, duration_ms: u64, replay_gain_db: f64) -> u64 {
        // Atomically bump playback_epoch & flush_epoch FIRST so the CPAL callback immediately
        // fades out (~6ms) and discards all old-epoch samples even before the decoder wakes up.
        let epoch = self.state.playback_epoch.fetch_add(1, Ordering::AcqRel) + 1;
        self.state.is_playing.store(false, Ordering::Release);
        self.state.flush_epoch.fetch_add(1, Ordering::Release);
        *self.state.track_id.lock() = Some(track_id);
        self.state.position_ms.store(0, Ordering::Release);
        self.state.duration_ms.store(duration_ms, Ordering::Release);
        *self.state.error.lock() = None;
        *self.state.ended_track_id.lock() = None;
        *self.state.transitioned_to.lock() = None;
        self.state.seek_epoch.fetch_add(1, Ordering::Release);
        self.state.is_playing.store(true, Ordering::Release);

        let _ = self.tx.send(AudioCmd::Load {
            epoch,
            track_id,
            path,
            autoplay: true,
            start_ms: 0,
            replay_gain_db,
        });
        epoch
    }

    pub fn load_paused_at(&self, track_id: i64, path: PathBuf, duration_ms: u64, start_ms: u64, replay_gain_db: f64) -> u64 {
        let epoch = self.state.playback_epoch.fetch_add(1, Ordering::AcqRel) + 1;
        let safe_start = clamp_seek_ms(start_ms, duration_ms);
        self.state.is_playing.store(false, Ordering::Release);
        self.state.flush_epoch.fetch_add(1, Ordering::Release);
        *self.state.track_id.lock() = Some(track_id);
        self.state.position_ms.store(safe_start, Ordering::Release);
        self.state.duration_ms.store(duration_ms, Ordering::Release);
        *self.state.error.lock() = None;
        *self.state.ended_track_id.lock() = None;
        *self.state.transitioned_to.lock() = None;
        self.state.seek_epoch.fetch_add(1, Ordering::Release);

        let _ = self.tx.send(AudioCmd::Load {
            epoch,
            track_id,
            path,
            autoplay: false,
            start_ms: safe_start,
            replay_gain_db,
        });
        epoch
    }

    pub fn queue_next(
        &self,
        epoch: u64,
        track_id: i64,
        path: PathBuf,
        replay_gain_db: f64,
        transition_override: Option<(f32, String)>,
    ) {
        if !is_epoch_current(epoch, self.state.playback_epoch.load(Ordering::Acquire)) {
            return;
        }
        let _ = self.tx.send(AudioCmd::QueueNext {
            epoch,
            track_id,
            path,
            replay_gain_db,
            transition_override,
        });
    }

    pub fn clear_next(&self) {
        let _ = self.tx.send(AudioCmd::ClearNext);
    }

    pub fn play(&self) {
        let epoch = self.state.playback_epoch.load(Ordering::Acquire);
        let _ = self.tx.send(AudioCmd::Play { epoch });
    }

    pub fn pause(&self) {
        let epoch = self.state.playback_epoch.load(Ordering::Acquire);
        let _ = self.tx.send(AudioCmd::Pause { epoch });
    }

    pub fn seek(&self, position_ms: u64) -> u64 {
        let dur = self.state.duration_ms.load(Ordering::Relaxed);
        let clamped = clamp_seek_ms(position_ms, dur);
        let pb_epoch = self.state.playback_epoch.load(Ordering::Acquire);
        self.state.position_ms.store(clamped, Ordering::Release);
        let seek_epoch = self.state.seek_epoch.fetch_add(1, Ordering::Release) + 1;
        let _ = self.tx.send(AudioCmd::Seek {
            epoch: pb_epoch,
            position_ms: clamped,
        });
        seek_epoch
    }

    pub fn stop(&self) {
        let epoch = self.state.playback_epoch.fetch_add(1, Ordering::AcqRel) + 1;
        self.state.is_playing.store(false, Ordering::Release);
        self.state.flush_epoch.fetch_add(1, Ordering::Release);
        self.state.position_ms.store(0, Ordering::Release);
        *self.state.ended_track_id.lock() = None;
        *self.state.transitioned_to.lock() = None;
        self.state.seek_epoch.fetch_add(1, Ordering::Release);
        let _ = self.tx.send(AudioCmd::Stop { epoch });
    }

    pub fn set_eq(&self, settings: EqSettings) {
        let active_p = if settings.parametric_enabled {
            settings.parametric_filters.iter().filter(|f| f.enabled).count() as u32
        } else {
            0
        };
        self.state.dsp_eq_enabled.store(settings.enabled || active_p > 0, Ordering::Relaxed);
        self.state.dsp_parametric_active.store(active_p, Ordering::Relaxed);
        *self.state.dsp_autoeq_name.lock() = settings.autoeq_name.clone();
        *self.state.dsp_crossfeed_label.lock() = if settings.crossfeed_enabled {
            settings.crossfeed_level.params().2.to_string()
        } else {
            "Off".into()
        };
        *self.state.dsp_night_label.lock() = if settings.night_mode_enabled {
            settings.night_mode_preset.params().3.to_string()
        } else {
            "Off".into()
        };
        self.state.dsp_virtualizer_pct.store((settings.virtualizer_strength.clamp(0.0, 1.0) * 100.0).round() as u32, Ordering::Relaxed);
        self.state.dsp_loudness_bits.store(settings.loudness_gain_db.to_bits(), Ordering::Relaxed);
        self.state.dsp_balance_bits.store(settings.balance.to_bits(), Ordering::Relaxed);
        let _ = self.tx.send(AudioCmd::SetEq(settings));
    }

    pub fn set_crossfade_secs(&self, secs: f32) {
        let clamped = secs.clamp(0.0, 12.0);
        self.state.crossfade_bits.store(clamped.to_bits(), Ordering::Relaxed);
        let _ = self.tx.send(AudioCmd::SetCrossfadeSecs(clamped));
    }

    pub fn set_fade_ms(&self, ms: u32) {
        let clamped = ms.min(2000);
        self.state.fade_ms.store(clamped, Ordering::Relaxed);
        self.state.play_fade_ms.store(clamped, Ordering::Relaxed);
        self.state.pause_fade_ms.store(clamped, Ordering::Relaxed);
        let _ = self.tx.send(AudioCmd::SetFadeMs(clamped));
    }

    pub fn set_play_fade_ms(&self, ms: u32) {
        self.state.play_fade_ms.store(ms.min(2000), Ordering::Relaxed);
    }

    pub fn set_pause_fade_ms(&self, ms: u32) {
        self.state.pause_fade_ms.store(ms.min(2000), Ordering::Relaxed);
    }

    pub fn set_pitch_preserve(&self, enabled: bool) {
        self.state.pitch_preserve.store(enabled, Ordering::Relaxed);
    }

    pub fn take_output_disconnected(&self) -> bool {
        self.state.output_disconnected.swap(false, Ordering::AcqRel)
    }

    pub fn set_playback_speed(&self, speed: f32) {
        let clamped = speed.clamp(0.5, 2.0);
        self.state.speed_bits.store(clamped.to_bits(), Ordering::Relaxed);
        let _ = self.tx.send(AudioCmd::SetPlaybackSpeed(clamped));
    }

    pub fn set_skip_silence(&self, enabled: bool) {
        self.state.skip_silence.store(enabled, Ordering::Relaxed);
        let _ = self.tx.send(AudioCmd::SetSkipSilence(enabled));
    }

    pub fn set_output_device(&self, name: Option<String>) {
        let _ = self.tx.send(AudioCmd::SetOutputDevice(name));
    }

    pub fn diagnostics(&self) -> AudioDiagnostics {
        let src_sr = self.state.source_sample_rate.load(Ordering::Relaxed);
        let out_sr = self.state.output_sample_rate.load(Ordering::Relaxed);
        let speed = self.state.speed();
        AudioDiagnostics {
            active_decoder: self.state.active_decoder_name.lock().clone(),
            active_codec: self.state.active_codec_name.lock().clone(),
            source_sample_rate: src_sr,
            output_sample_rate: out_sr,
            resampling_active: (src_sr > 0 && src_sr != out_sr) || (speed - 1.0).abs() > 0.001,
            buffer_frames: self.state.buffer_frames.load(Ordering::Relaxed) as usize,
            underrun_count: self.state.underrun_count.load(Ordering::Relaxed),
            crossfade_secs: f32::from_bits(self.state.crossfade_bits.load(Ordering::Relaxed)),
            fade_ms: self.state.fade_ms.load(Ordering::Relaxed),
            speed,
            pitch_preserve: self.state.pitch_preserve.load(Ordering::Relaxed),
            skip_silence: self.state.skip_silence.load(Ordering::Relaxed),
            eq_enabled: self.state.dsp_eq_enabled.load(Ordering::Relaxed),
            parametric_bands_active: self.state.dsp_parametric_active.load(Ordering::Relaxed) as usize,
            autoeq_name: self.state.dsp_autoeq_name.lock().clone(),
            crossfeed_label: self.state.dsp_crossfeed_label.lock().clone(),
            night_mode_label: self.state.dsp_night_label.lock().clone(),
            virtualizer_pct: self.state.dsp_virtualizer_pct.load(Ordering::Relaxed),
            loudness_db: f64::from_bits(self.state.dsp_loudness_bits.load(Ordering::Relaxed)),
            balance: f64::from_bits(self.state.dsp_balance_bits.load(Ordering::Relaxed)),
        }
    }

    pub fn set_visualizer_enabled(&self, enabled: bool) {
        self.state.visualizer_enabled.store(enabled, Ordering::Relaxed);
        if !enabled {
            *self.state.spectrum.lock() = [0.0; VIS_BANDS];
        }
    }

    pub fn set_volume(&self, volume: f32) {
        self.state
            .volume_bits
            .store(volume.clamp(0.0, 1.0).to_bits(), Ordering::Relaxed);
    }

    pub fn set_muted(&self, muted: bool) {
        self.state.muted.store(muted, Ordering::Relaxed);
    }

    pub fn take_ended_track(&self) -> Option<(u64, i64)> {
        self.state.ended_track_id.lock().take()
    }

    pub fn take_transitioned_track(&self) -> Option<(u64, i64)> {
        self.state.transitioned_to.lock().take()
    }

    pub fn snapshot_spectrum(&self) -> [f32; VIS_BANDS] {
        *self.state.spectrum.lock()
    }
}

enum PacketDecoder {
    Symphonia(Box<dyn Decoder>),
    Opus(opus_decoder::OpusDecoder),
}

struct ActiveDecoder {
    track_id: i64,
    duration_ms: u64,
    replay_gain_db: f64,
    format: Box<dyn FormatReader>,
    decoder: PacketDecoder,
    decoder_name: String,
    codec_name: String,
    source_sample_rate: u32,
    track_ref_id: u32,
    channels: usize,
    pending: Vec<f32>,
    pending_pos: usize,
    resample_pos: f64,
    last_frame: [f32; 2],
    frames_emitted: u64,
    base_position_ms: u64,
    eof: bool,
    time_base_num: u64,
    time_base_den: u64,
}

impl ActiveDecoder {
    fn reset_decoder(&mut self) {
        match &mut self.decoder {
            PacketDecoder::Symphonia(d) => d.reset(),
            PacketDecoder::Opus(d) => {
                if let Ok(fresh) = opus_decoder::OpusDecoder::new(48_000, self.channels.clamp(1, 2)) {
                    *d = fresh;
                }
            }
        }
    }

    fn current_decoded_ms(&self, out_rate: u32) -> u64 {
        self.base_position_ms + (self.frames_emitted * 1000 / out_rate.max(1) as u64)
    }

    fn fill_pending(&mut self, out_rate: u32, speed: f32) -> bool {
        if self.eof {
            return false;
        }
        loop {
            let packet = match self.format.next_packet() {
                Ok(p) => p,
                Err(SymphError::IoError(err)) if err.kind() == std::io::ErrorKind::UnexpectedEof => {
                    self.eof = true;
                    return false;
                }
                Err(SymphError::ResetRequired) => {
                    self.reset_decoder();
                    continue;
                }
                Err(_) => {
                    self.eof = true;
                    return false;
                }
            };

            if packet.track_id() != self.track_ref_id {
                continue;
            }

            self.pending.clear();
            self.pending_pos = 0;

            match &mut self.decoder {
                PacketDecoder::Symphonia(dec) => {
                    let decoded = match dec.decode(&packet) {
                        Ok(d) => d,
                        Err(SymphError::DecodeError(_)) => continue,
                        Err(_) => {
                            self.eof = true;
                            return false;
                        }
                    };
                    let spec = *decoded.spec();
                    let src_rate = spec.rate.max(1);
                    self.source_sample_rate = src_rate;
                    let src_ch = spec.channels.count().max(1);
                    let num_frames = decoded.frames();
                    if num_frames == 0 {
                        continue;
                    }
                    let mut buf = SampleBuffer::<f32>::new(decoded.capacity() as u64, spec);
                    buf.copy_interleaved_ref(decoded);
                    resample_into(&mut self.pending, &mut self.resample_pos, &mut self.last_frame, buf.samples(), src_ch, num_frames, src_rate, out_rate, speed);
                    return !self.pending.is_empty();
                }
                PacketDecoder::Opus(opus) => {
                    let ch = self.channels.clamp(1, 2);
                    // Max Opus frame size at 48kHz is 5760 samples per channel
                    let mut pcm = vec![0.0_f32; 5760 * ch];
                    let frames = match opus.decode_float(&packet.data, &mut pcm, false) {
                        Ok(n) if n > 0 => n,
                        _ => continue,
                    };
                    self.source_sample_rate = 48_000;
                    pcm.truncate(frames * ch);
                    resample_into(&mut self.pending, &mut self.resample_pos, &mut self.last_frame, &pcm, ch, frames, 48_000, out_rate, speed);
                    return !self.pending.is_empty();
                }
            }
        }
    }

    fn pop_stereo(&mut self, out_rate: u32, speed: f32) -> Option<[f32; 2]> {
        if self.pending_pos + 1 >= self.pending.len() {
            if !self.fill_pending(out_rate, speed) {
                return None;
            }
        }
        let l = self.pending[self.pending_pos];
        let r = self.pending[self.pending_pos + 1];
        self.pending_pos += 2;
        self.frames_emitted += 1;
        Some([l, r])
    }
}

fn resample_into(
    out: &mut Vec<f32>,
    resample_pos: &mut f64,
    last_frame: &mut [f32; 2],
    samples: &[f32],
    src_ch: usize,
    num_frames: usize,
    src_rate: u32,
    out_rate: u32,
    speed: f32,
) {
    let read_stereo = |idx: usize| -> [f32; 2] {
        let base = idx * src_ch;
        if src_ch == 1 {
            let s = samples[base];
            [s, s]
        } else {
            [samples[base], samples[base + 1]]
        }
    };

    let speed_f = speed.clamp(0.5, 2.0) as f64;
    if src_rate == out_rate && (speed_f - 1.0).abs() < 0.001 {
        out.reserve(num_frames * 2);
        for i in 0..num_frames {
            let [l, r] = read_stereo(i);
            out.push(l);
            out.push(r);
        }
        *last_frame = read_stereo(num_frames - 1);
    } else {
        let step = (src_rate as f64 / out_rate as f64) * speed_f;
        let mut pos = *resample_pos;
        while pos < num_frames as f64 {
            let i0 = pos.floor() as isize;
            let frac = (pos - i0 as f64) as f32;
            let a = if i0 < 0 { *last_frame } else { read_stereo(i0 as usize) };
            let b = if i0 + 1 < num_frames as isize {
                read_stereo((i0 + 1).max(0) as usize)
            } else {
                read_stereo(num_frames - 1)
            };
            out.push(a[0] + (b[0] - a[0]) * frac);
            out.push(a[1] + (b[1] - a[1]) * frac);
            pos += step;
        }
        *resample_pos = pos - num_frames as f64;
        *last_frame = read_stereo(num_frames - 1);
    }
}

fn open_decoder(track_id: i64, path: &PathBuf, replay_gain_db: f64) -> Result<ActiveDecoder, String> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    let file = File::open(path).map_err(|e| format!("Open file failed: {e}"))?;
    let mss = MediaSourceStream::new(Box::new(file), Default::default());

    let mut hint = Hint::new();
    if !ext.is_empty() {
        hint.with_extension(&ext);
    }

    let probed = symphonia::default::get_probe()
        .format(
            &hint,
            mss,
            &FormatOptions {
                enable_gapless: true,
                ..Default::default()
            },
            &MetadataOptions::default(),
        )
        .map_err(|e| format!("Unsupported format: {e}"))?;

    let format = probed.format;
    let track = format
        .tracks()
        .iter()
        .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)
        .ok_or_else(|| "No playable audio track found".to_string())?;

    let track_ref_id = track.id;
    let codec_params = track.codec_params.clone();
    let sample_rate = codec_params.sample_rate.unwrap_or(48_000);
    let channels = codec_params.channels.map(|c| c.count()).unwrap_or(2);

    let (time_base_num, time_base_den) = codec_params
        .time_base
        .map(|tb| (tb.numer as u64, tb.denom as u64))
        .unwrap_or((1, sample_rate as u64));

    let duration_ms = match (codec_params.n_frames, codec_params.time_base) {
        (Some(frames), Some(tb)) if tb.denom > 0 => {
            let t = tb.calc_time(frames);
            t.seconds * 1000 + (t.frac * 1000.0) as u64
        }
        (Some(frames), None) if sample_rate > 0 => frames * 1000 / sample_rate as u64,
        _ => 0,
    };

    let (decoder, decoder_name) = if codec_params.codec == CODEC_TYPE_OPUS {
        let ch = channels.clamp(1, 2);
        let opus = opus_decoder::OpusDecoder::new(48_000, ch)
            .map_err(|e| format!("Opus init failed: {e}"))?;
        (PacketDecoder::Opus(opus), "opus-decoder (Pure Rust)".to_string())
    } else {
        let sym = symphonia::default::get_codecs()
            .make(&codec_params, &DecoderOptions::default())
            .map_err(|e| format!("Codec init failed: {e}"))?;
        (PacketDecoder::Symphonia(sym), "Symphonia (Pure Rust)".to_string())
    };
    let codec_name = if ext.is_empty() { "AUDIO".to_string() } else { ext.to_ascii_uppercase() };

    Ok(ActiveDecoder {
        track_id,
        duration_ms,
        replay_gain_db,
        format,
        decoder,
        decoder_name,
        codec_name,
        source_sample_rate: sample_rate,
        track_ref_id,
        channels,
        pending: Vec::with_capacity(8192),
        pending_pos: 0,
        resample_pos: 0.0,
        last_frame: [0.0, 0.0],
        frames_emitted: 0,
        base_position_ms: 0,
        eof: false,
        time_base_num,
        time_base_den,
    })
}

fn build_output_stream(
    mut consumer: Consumer<f32>,
    state: Arc<SharedAudioState>,
    frames_played: Arc<AtomicU64>,
    device_name: Option<&str>,
) -> Result<(Stream, u32), String> {
    let host = cpal::default_host();
    let device = if let Some(target) = device_name.filter(|s| !s.is_empty()) {
        host.output_devices()
            .ok()
            .and_then(|mut devs| devs.find(|d| d.name().ok().as_deref() == Some(target)))
            .or_else(|| host.default_output_device())
    } else {
        host.default_output_device()
    }
    .ok_or_else(|| "No audio output device found".to_string())?;
    let supported = device
        .default_output_config()
        .map_err(|e| format!("Audio output config error: {e}"))?;

    let out_rate = supported.sample_rate().0;
    let out_channels = supported.channels() as usize;
    let sample_format = supported.sample_format();
    let config: StreamConfig = supported.into();

    let err_state = Arc::clone(&state);
    let err_fn = move |err| {
        eprintln!("CPAL stream error: {err}");
        // Flag live WASAPI output disconnect so UI can auto-pause immediately
        err_state.output_disconnected.store(true, Ordering::Release);
    };

    let mut local_flush_epoch = state.flush_epoch.load(Ordering::Acquire);
    let mut cb_gain: f32 = if state.is_playing.load(Ordering::Relaxed) { 1.0 } else { 0.0 };
    let mut cb_flushing = false;
    let pair_state = Arc::clone(&state);

    let mut next_stereo_pair = move |playing: bool, gain: f32| -> (f32, f32) {
        let cur_epoch = pair_state.flush_epoch.load(Ordering::Acquire);
        if cur_epoch != local_flush_epoch {
            if cb_gain > 0.01 && !cb_flushing {
                cb_flushing = true;
            }
            if cb_flushing {
                // Fast 6ms anti-pop ramp-down before discarding all old-epoch samples
                let ramp_step = 1.0_f32 / ((out_rate as f32 * 0.006).max(1.0));
                cb_gain = (cb_gain - ramp_step).max(0.0);
                if cb_gain > 0.005 {
                    let eff_gain = gain * cb_gain;
                    if let (Ok(l), Ok(r)) = (consumer.pop(), consumer.pop()) {
                        return (l * eff_gain, r * eff_gain);
                    }
                }
            }
            while consumer.pop().is_ok() {}
            frames_played.store(0, Ordering::Release);
            cb_gain = 0.0;
            cb_flushing = false;
            local_flush_epoch = cur_epoch;
            pair_state.flush_acked_epoch.store(cur_epoch, Ordering::Release);
        }

        // Separate real-time Play vs Pause micro-fades directly inside the CPAL callback.
        // Zero ring-buffer bleed possible!
        let f_ms = if playing {
            pair_state.play_fade_ms.load(Ordering::Relaxed).min(2000)
        } else {
            pair_state.pause_fade_ms.load(Ordering::Relaxed).min(2000)
        };
        let step = if f_ms < 5 {
            1.0_f32
        } else {
            1.0_f32 / ((out_rate as f32 * f_ms as f32) / 1000.0).max(1.0)
        };

        if playing {
            if cb_gain < 1.0 {
                cb_gain = (cb_gain + step).min(1.0);
            }
        } else {
            if cb_gain > 0.0 {
                cb_gain = (cb_gain - step).max(0.0);
            }
            // The instant gain hits 0.0, FREEZE the consumer pointer & playback clock completely!
            if cb_gain <= 0.0005 {
                cb_gain = 0.0;
                return (0.0, 0.0);
            }
        }

        let eff_gain = gain * cb_gain;
        match (consumer.pop(), consumer.pop()) {
            (Ok(l), Ok(r)) => {
                frames_played.fetch_add(1, Ordering::Relaxed);
                (l * eff_gain, r * eff_gain)
            }
            _ => {
                if playing {
                    pair_state.underrun_count.fetch_add(1, Ordering::Relaxed);
                }
                (0.0, 0.0)
            }
        }
    };

    let stream = match sample_format {
        SampleFormat::F32 => {
            let st = Arc::clone(&state);
            device
                .build_output_stream(
                    &config,
                    move |data: &mut [f32], _| {
                        let playing = st.is_playing.load(Ordering::Relaxed);
                        let gain = if st.muted.load(Ordering::Relaxed) { 0.0 } else { let v = st.volume(); v * v };
                        for frame in data.chunks_mut(out_channels) {
                            let (l, r) = next_stereo_pair(playing, gain);
                            if out_channels >= 2 {
                                frame[0] = l;
                                frame[1] = r;
                                for ch in frame.iter_mut().skip(2) { *ch = 0.0; }
                            } else if out_channels == 1 {
                                frame[0] = 0.5 * (l + r);
                            }
                        }
                    },
                    err_fn,
                    None,
                )
                .map_err(|e| format!("Build f32 stream: {e}"))?
        }
        SampleFormat::I16 => {
            let st = Arc::clone(&state);
            device
                .build_output_stream(
                    &config,
                    move |data: &mut [i16], _| {
                        let playing = st.is_playing.load(Ordering::Relaxed);
                        let gain = if st.muted.load(Ordering::Relaxed) { 0.0 } else { let v = st.volume(); v * v };
                        for frame in data.chunks_mut(out_channels) {
                            let (l, r) = next_stereo_pair(playing, gain);
                            let li = (l.clamp(-1.0, 1.0) * i16::MAX as f32) as i16;
                            let ri = (r.clamp(-1.0, 1.0) * i16::MAX as f32) as i16;
                            if out_channels >= 2 {
                                frame[0] = li;
                                frame[1] = ri;
                                for ch in frame.iter_mut().skip(2) { *ch = 0; }
                            } else if out_channels == 1 {
                                frame[0] = ((0.5 * (l + r)).clamp(-1.0, 1.0) * i16::MAX as f32) as i16;
                            }
                        }
                    },
                    err_fn,
                    None,
                )
                .map_err(|e| format!("Build i16 stream: {e}"))?
        }
        SampleFormat::U16 => {
            let st = Arc::clone(&state);
            device
                .build_output_stream(
                    &config,
                    move |data: &mut [u16], _| {
                        let playing = st.is_playing.load(Ordering::Relaxed);
                        let gain = if st.muted.load(Ordering::Relaxed) { 0.0 } else { let v = st.volume(); v * v };
                        for frame in data.chunks_mut(out_channels) {
                            let (l, r) = next_stereo_pair(playing, gain);
                            let to_u16 = |x: f32| (((x.clamp(-1.0, 1.0) + 1.0) * 0.5) * u16::MAX as f32) as u16;
                            if out_channels >= 2 {
                                frame[0] = to_u16(l);
                                frame[1] = to_u16(r);
                                for ch in frame.iter_mut().skip(2) { *ch = 32768; }
                            } else if out_channels == 1 {
                                frame[0] = to_u16(0.5 * (l + r));
                            }
                        }
                    },
                    err_fn,
                    None,
                )
                .map_err(|e| format!("Build u16 stream: {e}"))?
        }
        other => return Err(format!("Unsupported CPAL sample format: {other:?}")),
    };

    stream.play().map_err(|e| format!("Start audio stream: {e}"))?;
    Ok((stream, out_rate))
}

struct SpectrumAnalyzer {
    fft: Arc<dyn rustfft::Fft<f32>>,
    window: [f32; FFT_SIZE],
    ring: [f32; FFT_SIZE],
    scratch: Vec<Complex<f32>>,
    pos: usize,
    smoothed: [f32; VIS_BANDS],
    last_emit: Instant,
}

impl SpectrumAnalyzer {
    fn new() -> Self {
        let mut planner = FftPlanner::<f32>::new();
        let fft = planner.plan_fft_forward(FFT_SIZE);
        let mut window = [0.0; FFT_SIZE];
        for i in 0..FFT_SIZE {
            window[i] = 0.5 * (1.0 - (2.0 * std::f32::consts::PI * i as f32 / (FFT_SIZE - 1) as f32).cos());
        }
        Self {
            fft,
            window,
            ring: [0.0; FFT_SIZE],
            scratch: vec![Complex::new(0.0, 0.0); FFT_SIZE],
            pos: 0,
            smoothed: [0.0; VIS_BANDS],
            last_emit: Instant::now(),
        }
    }

    #[inline]
    fn push(&mut self, mono: f32, state: &SharedAudioState) {
        self.ring[self.pos] = mono;
        self.pos = (self.pos + 1) & (FFT_SIZE - 1);
        if self.last_emit.elapsed() < Duration::from_millis(32) {
            return;
        }
        self.last_emit = Instant::now();

        for i in 0..FFT_SIZE {
            let idx = (self.pos + i) & (FFT_SIZE - 1);
            self.scratch[i] = Complex::new(self.ring[idx] * self.window[i], 0.0);
        }
        self.fft.process(&mut self.scratch);

        let half = FFT_SIZE / 2;
        for b in 0..VIS_BANDS {
            let t0 = b as f32 / VIS_BANDS as f32;
            let t1 = (b + 1) as f32 / VIS_BANDS as f32;
            let i0 = ((t0 * t0) * (half as f32 - 2.0)).floor() as usize + 1;
            let i1 = (((t1 * t1) * (half as f32 - 2.0)).ceil() as usize + 1).max(i0 + 1).min(half);
            let mut sum = 0.0_f32;
            for k in i0..i1 {
                let c = self.scratch[k];
                sum += (c.re * c.re + c.im * c.im).sqrt();
            }
            let avg = sum / (i1 - i0) as f32;
            // Perceptual dB scaling into 0..1
            let db = 20.0 * (avg / (FFT_SIZE as f32 * 0.25)).max(1e-5).log10();
            let norm = ((db + 54.0) / 54.0).clamp(0.0, 1.0);
            // Fast attack, smooth decay
            let coeff = if norm > self.smoothed[b] { 0.55 } else { 0.22 };
            self.smoothed[b] += (norm - self.smoothed[b]) * coeff;
        }
        *state.spectrum.lock() = self.smoothed;
    }
}

fn run_audio_thread(rx: Receiver<AudioCmd>, state: Arc<SharedAudioState>) {
    // 1.0s stereo buffer @ 48 kHz
    let (mut producer, consumer) = RingBuffer::<f32>::new(96_000 * 2);
    let frames_played = Arc::new(AtomicU64::new(0));

    let (mut _stream, mut out_rate) = match build_output_stream(
        consumer,
        Arc::clone(&state),
        Arc::clone(&frames_played),
        None,
    ) {
        Ok((s, r)) => (Some(s), r),
        Err(e) => {
            *state.error.lock() = Some(e);
            (None, 48_000)
        }
    };
    state.output_sample_rate.store(out_rate, Ordering::Relaxed);

    let mut eq_settings = EqSettings::default();
    let mut dsp = EqualizerDsp::new(out_rate);
    let mut sola = SolaTimeStretch::new();
    let mut analyzer = SpectrumAnalyzer::new();

    let mut active: Option<ActiveDecoder> = None;
    let mut active_epoch: u64 = 0;
    let mut eof_emitted_epoch: u64 = 0;
    let mut next: Option<ActiveDecoder> = None;
    let mut next_transition_override: Option<(f32, String)> = None;
    let mut crossfade_secs: f32 = 0.0;
    let mut active_xfade_curve: String = "equal_power".into();
    let mut playback_speed: f32 = state.speed();
    let mut skip_silence: bool = false;
    let mut silence_frames: usize = 0;
    let mut crossfading = false;
    let mut xfade_pos: u64 = 0;
    let mut xfade_total: u64 = 1;
    let mut base_frames_played: u64 = 0;
    let mut skipped_output_frames: u64 = 0;
    let mut anti_pop_remaining: u32 = 0;
    let mut anti_pop_total: u32 = 1;

    let request_flush_sync = |st: &SharedAudioState, has_stream: bool| {
        let target = st.flush_epoch.fetch_add(1, Ordering::Release) + 1;
        if has_stream {
            let start = Instant::now();
            while st.flush_acked_epoch.load(Ordering::Acquire) < target
                && start.elapsed() < Duration::from_millis(28)
            {
                thread::sleep(Duration::from_millis(1));
            }
        }
    };

    loop {
        // Drain ALL pending commands in one batch, then coalesce so rapid Next/Prev taps
        // NEVER open, decode, or push samples for intermediate skipped songs.
        let mut pending_cmds = Vec::new();
        let first_cmd = if active.is_some() && state.is_playing.load(Ordering::Relaxed) {
            match rx.try_recv() {
                Ok(c) => Some(c),
                Err(mpsc::TryRecvError::Empty) => None,
                Err(mpsc::TryRecvError::Disconnected) => return,
            }
        } else {
            match rx.recv_timeout(Duration::from_millis(24)) {
                Ok(c) => Some(c),
                Err(mpsc::RecvTimeoutError::Timeout) => None,
                Err(mpsc::RecvTimeoutError::Disconnected) => return,
            }
        };
        if let Some(c) = first_cmd {
            pending_cmds.push(c);
            loop {
                match rx.try_recv() {
                    Ok(more) => pending_cmds.push(more),
                    Err(mpsc::TryRecvError::Empty) => break,
                    Err(mpsc::TryRecvError::Disconnected) => return,
                }
            }
        }

        let current_pb_epoch = state.playback_epoch.load(Ordering::Acquire);
        let coalesced = coalesce_audio_cmds(pending_cmds, current_pb_epoch);

        for cmd in coalesced {
            match cmd {
                AudioCmd::Load { epoch, track_id, path, autoplay, start_ms, replay_gain_db } => {
                    // Drop immediately if another skip already incremented playback_epoch!
                    if !is_epoch_current(epoch, state.playback_epoch.load(Ordering::Acquire)) {
                        continue;
                    }
                    state.is_playing.store(false, Ordering::Release);
                    request_flush_sync(&state, _stream.is_some());
                    frames_played.store(0, Ordering::Release);
                    state.fade_gain_bits.store(1.0_f32.to_bits(), Ordering::Relaxed);
                    *state.error.lock() = None;
                    *state.ended_track_id.lock() = None;
                    *state.transitioned_to.lock() = None;
                    active = None;
                    crossfading = false;
                    xfade_pos = 0;
                    next = None;
                    next_transition_override = None;
                    sola.reset();
                    skipped_output_frames = 0;
                    silence_frames = 0;
                    base_frames_played = 0;
                    state.position_ms.store(start_ms, Ordering::Release);

                    match open_decoder(track_id, &path, replay_gain_db) {
                        Ok(mut dec) => {
                            // Re-check epoch AFTER file I/O so a skip arriving mid-open discards this decoder immediately!
                            if !is_epoch_current(epoch, state.playback_epoch.load(Ordering::Acquire)) {
                                continue;
                            }
                            let mut actual_start = 0u64;
                            if start_ms > 0 {
                                let clamped = clamp_seek_ms(start_ms, dec.duration_ms);
                                let time = Time::new(clamped / 1000, (clamped % 1000) as f64 / 1000.0);
                                if let Ok(seeked) = dec.format.seek(SeekMode::Coarse, SeekTo::Time { time, track_id: Some(dec.track_ref_id) }) {
                                    dec.reset_decoder();
                                    let computed = if dec.time_base_den > 0 {
                                        (seeked.actual_ts as u128 * dec.time_base_num as u128 * 1000 / dec.time_base_den as u128) as u64
                                    } else {
                                        clamped
                                    };
                                    actual_start = if dec.duration_ms > 0 && computed > dec.duration_ms {
                                        clamped
                                    } else {
                                        computed
                                    };
                                    dec.base_position_ms = actual_start;
                                }
                            } else {
                                dec.base_position_ms = 0;
                                dec.frames_emitted = 0;
                            }
                            if !is_epoch_current(epoch, state.playback_epoch.load(Ordering::Acquire)) {
                                continue;
                            }
                            active_epoch = epoch;
                            *state.track_id.lock() = Some(track_id);
                            *state.active_decoder_name.lock() = dec.decoder_name.clone();
                            *state.active_codec_name.lock() = dec.codec_name.clone();
                            state.source_sample_rate.store(dec.source_sample_rate, Ordering::Relaxed);
                            if dec.duration_ms > 0 {
                                state.duration_ms.store(dec.duration_ms, Ordering::Relaxed);
                            }
                            state.position_ms.store(actual_start, Ordering::Release);
                            frames_played.store(0, Ordering::Release);
                            base_frames_played = 0;
                            skipped_output_frames = 0;
                            state.seek_epoch.fetch_add(1, Ordering::Release);
                            // 8 ms micro anti-pop ramp on start
                            anti_pop_total = (out_rate / 125).max(64);
                            anti_pop_remaining = anti_pop_total;
                            dsp.configure(out_rate);
                            dsp.apply_settings(&eq_settings, dec.replay_gain_db);
                            active = Some(dec);
                            state.is_playing.store(autoplay, Ordering::Release);
                        }
                        Err(e) => {
                            if !is_epoch_current(epoch, state.playback_epoch.load(Ordering::Acquire)) {
                                continue;
                            }
                            active = None;
                            active_epoch = epoch;
                            *state.track_id.lock() = Some(track_id);
                            *state.active_decoder_name.lock() = "Error".into();
                            state.position_ms.store(0, Ordering::Release);
                            *state.error.lock() = Some(e);
                        }
                    }
                }
                AudioCmd::QueueNext { epoch, track_id, path, replay_gain_db, transition_override } => {
                    if !is_epoch_current(epoch, state.playback_epoch.load(Ordering::Acquire)) {
                        continue;
                    }
                    next_transition_override = transition_override;
                    if next.as_ref().map(|d| d.track_id) == Some(track_id) {
                        continue;
                    }
                    // Pre-open next track on decoder thread for true sample-accurate gapless
                    if let Ok(mut dec) = open_decoder(track_id, &path, replay_gain_db) {
                        if !is_epoch_current(epoch, state.playback_epoch.load(Ordering::Acquire)) {
                            continue;
                        }
                        let _ = dec.fill_pending(out_rate, playback_speed);
                        next = Some(dec);
                    }
                }
                AudioCmd::ClearNext => {
                    next = None;
                    next_transition_override = None;
                    crossfading = false;
                }
                AudioCmd::Play { epoch } => {
                    if is_epoch_current(epoch, state.playback_epoch.load(Ordering::Acquire)) && active.is_some() {
                        state.is_playing.store(true, Ordering::Release);
                    }
                }
                AudioCmd::Pause { epoch } => {
                    if is_epoch_current(epoch, state.playback_epoch.load(Ordering::Acquire)) {
                        state.is_playing.store(false, Ordering::Release);
                    }
                }
                AudioCmd::Seek { epoch, position_ms: target_ms } => {
                    if !is_epoch_current(epoch, state.playback_epoch.load(Ordering::Acquire)) {
                        continue;
                    }
                    if let Some(dec) = active.as_mut() {
                        let clamped_target = clamp_seek_ms(target_ms, dec.duration_ms);
                        let time = Time::new(clamped_target / 1000, (clamped_target % 1000) as f64 / 1000.0);
                        if let Ok(seeked) = dec.format.seek(SeekMode::Coarse, SeekTo::Time { time, track_id: Some(dec.track_ref_id) }) {
                            request_flush_sync(&state, _stream.is_some());
                            frames_played.store(0, Ordering::Release);
                            dec.reset_decoder();
                            dec.pending.clear();
                            dec.pending_pos = 0;
                            dec.resample_pos = 0.0;
                            dec.frames_emitted = 0;
                            let computed = if dec.time_base_den > 0 {
                                (seeked.actual_ts as u128 * dec.time_base_num as u128 * 1000 / dec.time_base_den as u128) as u64
                            } else {
                                clamped_target
                            };
                            let actual_ms = if dec.duration_ms > 0 && computed > dec.duration_ms {
                                clamped_target
                            } else {
                                computed
                            };
                            dec.base_position_ms = actual_ms;
                            dec.eof = false;
                            sola.reset();
                            crossfading = false;
                            xfade_pos = 0;
                            skipped_output_frames = 0;
                            silence_frames = 0;
                            base_frames_played = 0;
                            // 8 ms micro anti-pop fade-in after seeking
                            anti_pop_total = (out_rate / 125).max(64);
                            anti_pop_remaining = anti_pop_total;
                            state.position_ms.store(actual_ms, Ordering::Release);
                            state.seek_epoch.fetch_add(1, Ordering::Release);
                        }
                    }
                }
                AudioCmd::Stop { epoch } => {
                    if epoch < state.playback_epoch.load(Ordering::Acquire) {
                        continue;
                    }
                    state.is_playing.store(false, Ordering::Release);
                    state.flush_epoch.fetch_add(1, Ordering::Release);
                    state.fade_gain_bits.store(1.0_f32.to_bits(), Ordering::Relaxed);
                    active = None;
                    active_epoch = epoch;
                    next = None;
                    next_transition_override = None;
                    crossfading = false;
                    *state.active_decoder_name.lock() = "Idle".into();
                    *state.active_codec_name.lock() = "-".into();
                    state.source_sample_rate.store(0, Ordering::Relaxed);
                    state.position_ms.store(0, Ordering::Relaxed);
                }
                AudioCmd::SetEq(s) => {
                    let rg = active.as_ref().map(|d| d.replay_gain_db).unwrap_or(0.0);
                    eq_settings = s;
                    dsp.apply_settings(&eq_settings, rg);
                }
                AudioCmd::SetCrossfadeSecs(secs) => {
                    crossfade_secs = secs.clamp(0.0, 12.0);
                }
                AudioCmd::SetFadeMs(ms) => {
                    let _ = ms.min(2000);
                }
                AudioCmd::SetPlaybackSpeed(sp) => {
                    playback_speed = sp.clamp(0.5, 2.0);
                }
                AudioCmd::SetSkipSilence(en) => {
                    skip_silence = en;
                    silence_frames = 0;
                }
                AudioCmd::SetOutputDevice(dev_name) => {
                    drop(_stream.take());
                    let (new_prod, new_cons) = RingBuffer::<f32>::new(96_000 * 2);
                    producer = new_prod;
                    match build_output_stream(
                        new_cons,
                        Arc::clone(&state),
                        Arc::clone(&frames_played),
                        dev_name.as_deref(),
                    ) {
                        Ok((s, r)) => {
                            _stream = Some(s);
                            out_rate = r;
                            state.output_sample_rate.store(out_rate, Ordering::Relaxed);
                            dsp.configure(out_rate);
                            let rg = active.as_ref().map(|d| d.replay_gain_db).unwrap_or(0.0);
                            dsp.apply_settings(&eq_settings, rg);
                        }
                        Err(e) => {
                            _stream = None;
                            *state.error.lock() = Some(e);
                        }
                    }
                }
            }
        }

        // Only update playback clock when the active decoder actually belongs to the current epoch!
        if let Some(dec) = active.as_ref() {
            if is_epoch_current(active_epoch, state.playback_epoch.load(Ordering::Acquire)) {
                let played_since = frames_played.load(Ordering::Relaxed).saturating_sub(base_frames_played)
                    + skipped_output_frames;
                let pos_ms = dec.base_position_ms
                    + ((played_since as f64 * playback_speed as f64) * 1000.0 / out_rate.max(1) as f64) as u64;
                let dur_ms = if dec.duration_ms > 0 {
                    dec.duration_ms
                } else {
                    state.duration_ms.load(Ordering::Relaxed)
                };
                state.position_ms.store(if dur_ms > 0 { pos_ms.min(dur_ms) } else { pos_ms }, Ordering::Relaxed);
            }
        }

        if !state.is_playing.load(Ordering::Relaxed) || active.is_none() {
            thread::sleep(Duration::from_millis(12));
            continue;
        }

        // Abort decoding immediately if a newer skip arrived between command handling and push loop
        if !is_epoch_current(active_epoch, state.playback_epoch.load(Ordering::Acquire)) {
            continue;
        }

        // Keep ring buffer comfortably filled without spinning
        let avail_frames = producer.slots() / 2;
        if avail_frames < 512 {
            thread::sleep(Duration::from_millis(4));
            continue;
        }

        let vis_on = state.visualizer_enabled.load(Ordering::Relaxed);
        let pitch_lock = state.pitch_preserve.load(Ordering::Relaxed);
        let use_sola = pitch_lock && (playback_speed - 1.0).abs() > 0.01;
        // When SOLA pitch lock is active, pull source audio at 1.0x and let WSOLA time-stretch!
        let decode_speed = if use_sola { 1.0 } else { playback_speed };
        let frames_to_write = avail_frames.min(1024);

        for _ in 0..frames_to_write {
            if !is_epoch_current(active_epoch, state.playback_epoch.load(Ordering::Acquire)) {
                break;
            }
            let Some(cur) = active.as_mut() else { break };

            let eff_cfg_xfade_secs = next_transition_override
                .as_ref()
                .map(|(s, _)| *s)
                .unwrap_or(crossfade_secs);

            // Enforce crossfade clamp <= 1/3 of shorter track & disable on short tracks (< 10s)
            if !crossfading && next.is_some() {
                let next_dur = next.as_ref().map(|n| n.duration_ms).unwrap_or(cur.duration_ms);
                let eff_xfade_ms = effective_crossfade_ms(eff_cfg_xfade_secs, cur.duration_ms, next_dur);
                if eff_xfade_ms >= 300 {
                    let remaining_ms = cur.duration_ms.saturating_sub(cur.current_decoded_ms(out_rate));
                    if remaining_ms <= eff_xfade_ms {
                        crossfading = true;
                        xfade_pos = 0;
                        active_xfade_curve = next_transition_override
                            .as_ref()
                            .map(|(_, c)| c.clone())
                            .unwrap_or_else(|| "equal_power".into());
                        xfade_total = ((eff_xfade_ms as f64 / 1000.0) * out_rate as f64) as u64;
                        xfade_total = xfade_total.max(1);
                    }
                }
            }

            let out_pair = if crossfading {
                let a = cur.pop_stereo(out_rate, decode_speed);
                let b = next.as_mut().and_then(|n| n.pop_stereo(out_rate, decode_speed));
                let t = (xfade_pos as f32 / xfade_total as f32).clamp(0.0, 1.0);
                let (g_out, g_in) = match active_xfade_curve.as_str() {
                    "linear" => (1.0 - t, t),
                    "smooth_s" => {
                        let s = t * t * (3.0 - 2.0 * t);
                        (1.0 - s, s)
                    }
                    _ => (
                        (t * std::f32::consts::FRAC_PI_2).cos(),
                        (t * std::f32::consts::FRAC_PI_2).sin(),
                    ),
                };
                xfade_pos += 1;

                match (a, b) {
                    (Some([al, ar]), Some([bl, br])) if xfade_pos < xfade_total => {
                        Some([al * g_out + bl * g_in, ar * g_out + br * g_in])
                    }
                    (_, Some(b_pair)) => {
                        let was_paused = !state.is_playing.load(Ordering::Relaxed);
                        if let Some(new_ep) = promote_next(&mut active, &mut next, &state, &mut dsp, &eq_settings, &frames_played, &mut base_frames_played) {
                            active_epoch = new_ep;
                            skipped_output_frames = 0;
                        }
                        next_transition_override = None;
                        if was_paused {
                            state.is_playing.store(false, Ordering::Relaxed);
                        }
                        crossfading = false;
                        xfade_pos = 0;
                        Some(b_pair)
                    }
                    (Some(a_pair), None) => {
                        crossfading = false;
                        Some(a_pair)
                    }
                    (None, None) => None,
                }
            } else if use_sola {
                // Real-time zero-allocation WSOLA pitch-preserving time stretch
                while !sola.has_ready_sample() && sola.needs_input() {
                    if let Some(p) = cur.pop_stereo(out_rate, 1.0) {
                        sola.push_input(p);
                        let _ = sola.process_grain(playback_speed);
                    } else {
                        break;
                    }
                }
                if !sola.has_ready_sample() {
                    let _ = sola.process_grain(playback_speed);
                }
                if let Some(pair) = sola.pop_output() {
                    Some(pair)
                } else if next.is_some() {
                    sola.reset();
                    if let Some(new_ep) = promote_next(&mut active, &mut next, &state, &mut dsp, &eq_settings, &frames_played, &mut base_frames_played) {
                        active_epoch = new_ep;
                        skipped_output_frames = 0;
                    }
                    next_transition_override = None;
                    active.as_mut().and_then(|n| n.pop_stereo(out_rate, 1.0))
                } else {
                    if eof_emitted_epoch != active_epoch && is_epoch_current(active_epoch, state.playback_epoch.load(Ordering::Acquire)) {
                        eof_emitted_epoch = active_epoch;
                        let ended_id = cur.track_id;
                        state.is_playing.store(false, Ordering::Release);
                        active = None;
                        *state.ended_track_id.lock() = Some((active_epoch, ended_id));
                    }
                    None
                }
            } else {
                match cur.pop_stereo(out_rate, decode_speed) {
                    Some(pair) => Some(pair),
                    None => {
                        // True gapless splice inside the exact same ring buffer!
                        if next.is_some() {
                            if let Some(new_ep) = promote_next(&mut active, &mut next, &state, &mut dsp, &eq_settings, &frames_played, &mut base_frames_played) {
                                active_epoch = new_ep;
                                skipped_output_frames = 0;
                            }
                            next_transition_override = None;
                            active.as_mut().and_then(|n| n.pop_stereo(out_rate, decode_speed))
                        } else {
                            if eof_emitted_epoch != active_epoch && is_epoch_current(active_epoch, state.playback_epoch.load(Ordering::Acquire)) {
                                eof_emitted_epoch = active_epoch;
                                let ended_id = cur.track_id;
                                state.is_playing.store(false, Ordering::Release);
                                active = None;
                                *state.ended_track_id.lock() = Some((active_epoch, ended_id));
                            }
                            None
                        }
                    }
                }
            };

            let Some([raw_l, raw_r]) = out_pair else { break };

            if skip_silence && !crossfading {
                let amp = raw_l.abs().max(raw_r.abs());
                if amp < 0.004 {
                    silence_frames += 1;
                    // Skip silence after ~180ms of quiet floor, keeping clock synced!
                    if silence_frames > (out_rate as usize / 6) {
                        skipped_output_frames += 1;
                        continue;
                    }
                } else {
                    silence_frames = 0;
                }
            }

            let (mut dl, mut dr) = dsp.process_stereo(raw_l, raw_r);
            if anti_pop_remaining > 0 {
                let ramp = 1.0 - (anti_pop_remaining as f32 / anti_pop_total as f32);
                dl *= ramp;
                dr *= ramp;
                anti_pop_remaining -= 1;
            }
            if vis_on {
                analyzer.push(0.5 * (dl + dr), &state);
            }
            if producer.push(dl).is_err() || producer.push(dr).is_err() {
                break;
            }
        }
    }
}

fn promote_next(
    active: &mut Option<ActiveDecoder>,
    next: &mut Option<ActiveDecoder>,
    state: &SharedAudioState,
    dsp: &mut EqualizerDsp,
    eq_settings: &EqSettings,
    frames_played: &AtomicU64,
    base_frames_played: &mut u64,
) -> Option<u64> {
    let n = next.take()?;
    let new_epoch = state.playback_epoch.fetch_add(1, Ordering::AcqRel) + 1;
    let new_id = n.track_id;
    let new_dur = n.duration_ms;
    let new_rg = n.replay_gain_db;
    *state.active_decoder_name.lock() = n.decoder_name.clone();
    *state.active_codec_name.lock() = n.codec_name.clone();
    state.source_sample_rate.store(n.source_sample_rate, Ordering::Relaxed);
    *active = Some(n);
    *state.track_id.lock() = Some(new_id);
    state.duration_ms.store(new_dur, Ordering::Relaxed);
    state.position_ms.store(0, Ordering::Release);
    state.seek_epoch.fetch_add(1, Ordering::Release);
    *base_frames_played = frames_played.load(Ordering::Relaxed);
    dsp.apply_settings(eq_settings, new_rg);
    *state.transitioned_to.lock() = Some((new_epoch, new_id));
    Some(new_epoch)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rapid_20_skips_coalesce_to_latest_epoch_only() {
        let mut batch = Vec::new();
        for i in 1..=20u64 {
            batch.push(AudioCmd::Load {
                epoch: i,
                track_id: i as i64,
                path: PathBuf::from(format!("track_{i}.mp3")),
                autoplay: true,
                start_ms: 0,
                replay_gain_db: 0.0,
            });
            batch.push(AudioCmd::QueueNext {
                epoch: i,
                track_id: (i + 1) as i64,
                path: PathBuf::from(format!("track_{}.mp3", i + 1)),
                replay_gain_db: 0.0,
                transition_override: None,
            });
            batch.push(AudioCmd::Seek {
                epoch: i,
                position_ms: 5000,
            });
            batch.push(AudioCmd::Play { epoch: i });
        }

        let out = coalesce_audio_cmds(batch, 20);
        let loads: Vec<(u64, i64, u64)> = out
            .iter()
            .filter_map(|c| match c {
                AudioCmd::Load { epoch, track_id, start_ms, .. } => Some((*epoch, *track_id, *start_ms)),
                _ => None,
            })
            .collect();
        assert_eq!(loads, vec![(20, 20, 0)]);

        let queued: Vec<u64> = out
            .iter()
            .filter_map(|c| match c {
                AudioCmd::QueueNext { epoch, .. } => Some(*epoch),
                _ => None,
            })
            .collect();
        assert_eq!(queued, vec![20]);

        let seeks: Vec<u64> = out
            .iter()
            .filter_map(|c| match c {
                AudioCmd::Seek { epoch, .. } => Some(*epoch),
                _ => None,
            })
            .collect();
        assert_eq!(seeks, vec![20]);
    }

    #[test]
    fn stale_epoch_ticks_and_eof_are_rejected() {
        let current = 20u64;
        assert!(!is_epoch_current(1, current));
        assert!(!is_epoch_current(19, current));
        assert!(!is_epoch_current(21, current));
        assert!(is_epoch_current(20, current));

        let stale_only = vec![
            AudioCmd::Load {
                epoch: 12,
                track_id: 12,
                path: PathBuf::from("stale.mp3"),
                autoplay: true,
                start_ms: 0,
                replay_gain_db: 0.0,
            },
            AudioCmd::Seek { epoch: 15, position_ms: 8000 },
            AudioCmd::Pause { epoch: 19 },
        ];
        assert!(coalesce_audio_cmds(stale_only, current).is_empty());
    }

    #[test]
    fn short_tracks_and_edge_seeks_clamp_safely() {
        assert_eq!(effective_crossfade_ms(6.0, 4_000, 180_000), 0);
        assert_eq!(effective_crossfade_ms(6.0, 180_000, 8_000), 0);
        assert_eq!(effective_crossfade_ms(12.0, 18_000, 180_000), 6_000);
        assert_eq!(effective_crossfade_ms(f32::NAN, 180_000, 180_000), 0);
        assert_eq!(clamp_seek_ms(180_000, 180_000), 179_850);
        assert_eq!(clamp_seek_ms(200, 200), 150);
        assert_eq!(clamp_seek_ms(0, 180_000), 0);
    }
}
