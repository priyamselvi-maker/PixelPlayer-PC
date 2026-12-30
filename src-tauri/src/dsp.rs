use serde::{Deserialize, Serialize};
use std::f64::consts::PI;

pub const BAND_COUNT: usize = 10;
pub const BAND_CENTER_HZ: [f64; BAND_COUNT] = [
    31.0, 62.0, 125.0, 250.0, 500.0, 1_000.0, 2_000.0, 4_000.0, 8_000.0, 16_000.0,
];
const BAND_Q: f64 = 1.41;
const BASS_SHELF_HZ: f64 = 100.0;
const SHELF_Q: f64 = 0.707_106_781_186_547_6; // 1/sqrt(2)
const NYQUIST_LIMIT: f64 = 0.45;
const GLIDE_SECONDS: f64 = 0.025;
const LIMITER_RELEASE_SECONDS: f64 = 0.08;
pub const MAX_PARAMETRIC_FILTERS: usize = 16;
pub const MAX_CORRECTION_FILTERS: usize = 16;

// Slot layout matching PixelPlayer EqualizerDsp.kt
const BASS_SLOT: usize = BAND_COUNT;
const PARAM_START: usize = BAND_COUNT + 1;
const CORR_START: usize = PARAM_START + MAX_PARAMETRIC_FILTERS;
const SLOT_COUNT: usize = CORR_START + MAX_CORRECTION_FILTERS;

const RESPONSE_POINTS: usize = 128;
const SNAP: f64 = 1e-3;
const SNAP_LOG_HZ: f64 = 1e-4;
const SNAP_Q: f64 = 1e-4;

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FilterKind {
    Off,
    Peak,
    LowShelf,
    HighShelf,
    LowPass,
    HighPass,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CrossfeedLevel {
    Light,
    Medium,
    Strong,
}

impl Default for CrossfeedLevel {
    fn default() -> Self {
        Self::Light
    }
}

impl CrossfeedLevel {
    /// Exact libbs2b parameters from PixelPlayer AdvancedAudioEffects.kt
    pub fn params(self) -> (f64, f64, &'static str) {
        match self {
            Self::Light => (650.0, 9.5, "Gentle"),
            Self::Medium => (700.0, 6.0, "Medium"),
            Self::Strong => (700.0, 4.5, "Strong"),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NightModePreset {
    Light,
    Medium,
    Strong,
}

impl Default for NightModePreset {
    fn default() -> Self {
        Self::Medium
    }
}

impl NightModePreset {
    /// Exact compressor thresholds/ratios/makeup from PixelPlayer AdvancedAudioEffects.kt
    pub fn params(self) -> (f64, f64, f64, &'static str) {
        match self {
            Self::Light => (-18.0, 2.0, 3.0, "Gentle"),
            Self::Medium => (-24.0, 3.0, 6.0, "Balanced"),
            Self::Strong => (-30.0, 4.0, 10.0, "Late Night"),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParametricFilter {
    pub kind: FilterKind,
    pub freq_hz: f64,
    pub gain_db: f64,
    pub q: f64,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EqSettings {
    pub enabled: bool,
    pub bands_db: [f64; BAND_COUNT],
    pub bass_boost_db: f64, // 0.0..=12.0
    pub preamp_db: f64,     // -12.0..=12.0
    pub auto_headroom: bool,
    #[serde(default)]
    pub parametric_enabled: bool,
    #[serde(default)]
    pub parametric_preamp_db: f64, // -24.0..=0.0
    #[serde(default)]
    pub parametric_filters: Vec<ParametricFilter>,
    #[serde(default)]
    pub virtualizer_strength: f64, // 0.0..=1.0
    #[serde(default)]
    pub loudness_gain_db: f64, // 0.0..=10.0
    #[serde(default)]
    pub crossfeed_enabled: bool,
    #[serde(default)]
    pub crossfeed_level: CrossfeedLevel,
    #[serde(default)]
    pub night_mode_enabled: bool,
    #[serde(default)]
    pub night_mode_preset: NightModePreset,
    #[serde(default)]
    pub balance: f64, // -1.0 (full L) .. 0.0 (center) .. +1.0 (full R)
    #[serde(default)]
    pub comparing_original: bool,
    pub autoeq_name: Option<String>,
    pub autoeq_preamp_db: f64,
    pub autoeq_filters: Vec<ParametricFilter>,
}

impl Default for EqSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            bands_db: [0.0; BAND_COUNT],
            bass_boost_db: 0.0,
            preamp_db: 0.0,
            auto_headroom: true,
            parametric_enabled: false,
            parametric_preamp_db: 0.0,
            parametric_filters: Vec::new(),
            virtualizer_strength: 0.0,
            loudness_gain_db: 0.0,
            crossfeed_enabled: false,
            crossfeed_level: CrossfeedLevel::Light,
            night_mode_enabled: false,
            night_mode_preset: NightModePreset::Medium,
            balance: 0.0,
            comparing_original: false,
            autoeq_name: None,
            autoeq_preamp_db: 0.0,
            autoeq_filters: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Copy)]
struct BiquadCoeffs {
    b0: f64,
    b1: f64,
    b2: f64,
    a1: f64,
    a2: f64,
}

impl BiquadCoeffs {
    const IDENTITY: Self = Self {
        b0: 1.0,
        b1: 0.0,
        b2: 0.0,
        a1: 0.0,
        a2: 0.0,
    };

    fn design(kind: FilterKind, freq_hz: f64, gain_db: f64, q: f64, sample_rate: f64) -> Self {
        let is_pass = matches!(kind, FilterKind::LowPass | FilterKind::HighPass);
        if kind == FilterKind::Off
            || (!is_pass && gain_db.abs() < 1e-4)
            || sample_rate <= 0.0
            || freq_hz <= 0.0
            || freq_hz >= sample_rate * NYQUIST_LIMIT
        {
            return Self::IDENTITY;
        }
        let q = q.clamp(0.1, 18.0);
        let a = 10.0_f64.powf(gain_db / 40.0);
        let w0 = 2.0 * PI * freq_hz / sample_rate;
        let cos_w0 = w0.cos();
        let sin_w0 = w0.sin();
        let alpha = sin_w0 / (2.0 * q);

        let (b0, b1, b2, a0, a1, a2) = match kind {
            FilterKind::Peak => (
                1.0 + alpha * a,
                -2.0 * cos_w0,
                1.0 - alpha * a,
                1.0 + alpha / a,
                -2.0 * cos_w0,
                1.0 - alpha / a,
            ),
            FilterKind::LowShelf => {
                let two_sqrt_a_alpha = 2.0 * a.sqrt() * alpha;
                (
                    a * ((a + 1.0) - (a - 1.0) * cos_w0 + two_sqrt_a_alpha),
                    2.0 * a * ((a - 1.0) - (a + 1.0) * cos_w0),
                    a * ((a + 1.0) - (a - 1.0) * cos_w0 - two_sqrt_a_alpha),
                    (a + 1.0) + (a - 1.0) * cos_w0 + two_sqrt_a_alpha,
                    -2.0 * ((a - 1.0) + (a + 1.0) * cos_w0),
                    (a + 1.0) + (a - 1.0) * cos_w0 - two_sqrt_a_alpha,
                )
            }
            FilterKind::HighShelf => {
                let two_sqrt_a_alpha = 2.0 * a.sqrt() * alpha;
                (
                    a * ((a + 1.0) + (a - 1.0) * cos_w0 + two_sqrt_a_alpha),
                    -2.0 * a * ((a - 1.0) + (a + 1.0) * cos_w0),
                    a * ((a + 1.0) + (a - 1.0) * cos_w0 - two_sqrt_a_alpha),
                    (a + 1.0) - (a - 1.0) * cos_w0 + two_sqrt_a_alpha,
                    2.0 * ((a - 1.0) - (a + 1.0) * cos_w0),
                    (a + 1.0) - (a - 1.0) * cos_w0 - two_sqrt_a_alpha,
                )
            }
            FilterKind::LowPass => (
                (1.0 - cos_w0) * 0.5,
                1.0 - cos_w0,
                (1.0 - cos_w0) * 0.5,
                1.0 + alpha,
                -2.0 * cos_w0,
                1.0 - alpha,
            ),
            FilterKind::HighPass => (
                (1.0 + cos_w0) * 0.5,
                -(1.0 + cos_w0),
                (1.0 + cos_w0) * 0.5,
                1.0 + alpha,
                -2.0 * cos_w0,
                1.0 - alpha,
            ),
            FilterKind::Off => return Self::IDENTITY,
        };

        let inv_a0 = 1.0 / a0;
        Self {
            b0: b0 * inv_a0,
            b1: b1 * inv_a0,
            b2: b2 * inv_a0,
            a1: a1 * inv_a0,
            a2: a2 * inv_a0,
        }
    }

    fn magnitude_db(&self, freq_hz: f64, sample_rate: f64) -> f64 {
        let w = 2.0 * PI * freq_hz / sample_rate;
        let cw1 = w.cos();
        let sw1 = -w.sin();
        let cw2 = (2.0 * w).cos();
        let sw2 = -(2.0 * w).sin();
        let num_re = self.b0 + self.b1 * cw1 + self.b2 * cw2;
        let num_im = self.b1 * sw1 + self.b2 * sw2;
        let den_re = 1.0 + self.a1 * cw1 + self.a2 * cw2;
        let den_im = self.a1 * sw1 + self.a2 * sw2;
        let num = num_re * num_re + num_im * num_im;
        let den = (den_re * den_re + den_im * den_im).max(1e-24);
        10.0 * (num / den).max(1e-24).log10()
    }
}

/// Ported verbatim from PixelPlayer `Biquad.kt::shelfPeakHz`.
fn shelf_peak_hz(kind: FilterKind, sample_rate: f64, hz: f64, gain_db: f64, q: f64) -> Option<f64> {
    if !matches!(kind, FilterKind::LowShelf | FilterKind::HighShelf) || q <= SHELF_Q {
        return None;
    }
    let a = 10.0_f64.powf(gain_db / 40.0);
    let b = 2.0 * a - a / (q * q);
    if b <= 0.0 {
        return None;
    }
    let s = 1.0 + a * a;
    let disc = (s * s - b * b).max(0.0);
    let distance = ((s + disc.sqrt()) / b).sqrt();
    let is_above = (kind == FilterKind::LowShelf) == (gain_db < 0.0);
    let ratio = if is_above { distance } else { 1.0 / distance };
    Some(sample_rate / PI * ((PI * hz / sample_rate).tan() * ratio).atan())
}

/// Bauer stereophonic-to-binaural crossfeed (libbs2b), ported verbatim from PixelPlayer `Crossfeed.kt`.
struct Crossfeed {
    a0_lo: f64,
    b1_lo: f64,
    a0_hi: f64,
    a1_hi: f64,
    b1_hi: f64,
    gain: f64,
    lo_l: f64,
    lo_r: f64,
    hi_l: f64,
    hi_r: f64,
    in_l: f64,
    in_r: f64,
}

impl Crossfeed {
    fn new() -> Self {
        Self {
            a0_lo: 0.0,
            b1_lo: 0.0,
            a0_hi: 0.0,
            a1_hi: 0.0,
            b1_hi: 0.0,
            gain: 1.0,
            lo_l: 0.0,
            lo_r: 0.0,
            hi_l: 0.0,
            hi_r: 0.0,
            in_l: 0.0,
            in_r: 0.0,
        }
    }

    fn configure(&mut self, sample_rate: f64, cutoff_hz: f64, feed_db: f64) {
        let gb_lo = feed_db * -5.0 / 6.0 - 3.0;
        let gb_hi = feed_db / 6.0 - 3.0;
        let g_lo = 10.0_f64.powf(gb_lo / 20.0);
        let g_hi = (1.0 - 10.0_f64.powf(gb_hi / 20.0)).max(1e-6);
        let fc_hi = cutoff_hz * 2.0_f64.powf((gb_lo - 20.0 * g_hi.log10()) / 12.0);

        let x_lo = (-2.0 * PI * cutoff_hz / sample_rate).exp();
        self.b1_lo = x_lo;
        self.a0_lo = g_lo * (1.0 - x_lo);

        let x_hi = (-2.0 * PI * fc_hi / sample_rate).exp();
        self.b1_hi = x_hi;
        self.a0_hi = 1.0 - g_hi * (1.0 - x_hi);
        self.a1_hi = -x_hi;

        self.gain = 1.0 / (1.0 - g_hi + g_lo);
    }

    fn reset(&mut self) {
        self.lo_l = 0.0;
        self.lo_r = 0.0;
        self.hi_l = 0.0;
        self.hi_r = 0.0;
        self.in_l = 0.0;
        self.in_r = 0.0;
    }

    #[inline]
    fn process(&mut self, l: f64, r: f64, mix: f64) -> (f64, f64) {
        self.lo_l = self.a0_lo * l + self.b1_lo * self.lo_l;
        self.lo_r = self.a0_lo * r + self.b1_lo * self.lo_r;
        self.hi_l = self.a0_hi * l + self.a1_hi * self.in_l + self.b1_hi * self.hi_l;
        self.hi_r = self.a0_hi * r + self.a1_hi * self.in_r + self.b1_hi * self.hi_r;
        self.in_l = l;
        self.in_r = r;
        let out_l = (self.hi_l + self.lo_r) * self.gain;
        let out_r = (self.hi_r + self.lo_l) * self.gain;
        (l + (out_l - l) * mix, r + (out_r - r) * mix)
    }
}

/// Feed-forward, stereo-linked soft-knee compressor ported verbatim from PixelPlayer `NightCompressor.kt`.
struct NightCompressor {
    attack: f64,
    release: f64,
    envelope: f64,
    level_known: bool,
    last_gain: f64,
}

impl NightCompressor {
    const ATTACK_SECONDS: f64 = 0.01;
    const RELEASE_SECONDS: f64 = 0.25;
    const KNEE_DB: f64 = 6.0;
    const FLOOR: f64 = 1e-6; // -120 dBFS
    const QUIET_PEAK: f64 = 1e-3; // -60 dBFS

    fn new() -> Self {
        Self {
            attack: 0.002,
            release: 0.0001,
            envelope: 0.0,
            level_known: false,
            last_gain: 1.0,
        }
    }

    fn configure(&mut self, sample_rate: f64) {
        self.attack = 1.0 - (-1.0 / (Self::ATTACK_SECONDS * sample_rate)).exp();
        self.release = 1.0 - (-1.0 / (Self::RELEASE_SECONDS * sample_rate)).exp();
    }

    fn reset(&mut self) {
        self.envelope = 0.0;
        self.level_known = false;
        self.last_gain = 1.0;
    }

    #[inline]
    fn reduction_db(level_db: f64, threshold_db: f64, slope: f64) -> f64 {
        let over = level_db - threshold_db;
        if 2.0 * over <= -Self::KNEE_DB {
            0.0
        } else if 2.0 * over.abs() < Self::KNEE_DB {
            let x = over + Self::KNEE_DB * 0.5;
            slope * x * x / (2.0 * Self::KNEE_DB)
        } else {
            slope * over
        }
    }

    #[inline]
    fn observe(&mut self, peak: f64) {
        if !self.level_known {
            self.envelope = peak;
            if peak > Self::QUIET_PEAK {
                self.level_known = true;
            }
            return;
        }
        let coeff = if peak > self.envelope { self.attack } else { self.release };
        self.envelope += (peak - self.envelope) * coeff;
    }

    #[inline]
    fn current_gain_db(&self, threshold_db: f64, slope: f64, makeup_db: f64) -> f64 {
        let level_db = if self.envelope > Self::FLOOR {
            20.0 * self.envelope.log10()
        } else {
            -120.0
        };
        makeup_db - Self::reduction_db(level_db, threshold_db, slope)
    }
}

/// Zero-allocation, double-precision stereo DSP chain ported from PixelPlayer `EqualizerDsp.kt`:
/// 10 graphic bands → bass low-shelf → 16 parametric bands → 16 AutoEq correction filters →
/// mid/side virtualizer → bs2b crossfeed → stereo balance → headroom/preamp/loudness →
/// night mode compressor → soft peak limiter.
pub struct EqualizerDsp {
    sample_rate: f64,
    kind: [FilterKind; SLOT_COUNT],
    target_kind: [FilterKind; SLOT_COUNT],
    target_gain: [f64; SLOT_COUNT],
    current_gain: [f64; SLOT_COUNT],
    target_log_hz: [f64; SLOT_COUNT],
    current_log_hz: [f64; SLOT_COUNT],
    target_q: [f64; SLOT_COUNT],
    current_q: [f64; SLOT_COUNT],
    coeffs: [BiquadCoeffs; SLOT_COUNT],
    /// Direct Form II transposed state: [slot][L/R][z1, z2]
    state: [[[f64; 2]; 2]; SLOT_COUNT],

    // Scalar smoothed parameters
    target_linear_gain: f64,
    current_linear_gain: f64,
    target_side_gain: f64,
    current_side_gain: f64,
    target_crossfeed_mix: f64,
    current_crossfeed_mix: f64,
    target_crossfeed_log_hz: f64,
    current_crossfeed_log_hz: f64,
    target_crossfeed_feed: f64,
    current_crossfeed_feed: f64,
    target_night_mix: f64,
    current_night_mix: f64,
    target_night_threshold: f64,
    current_night_threshold: f64,
    target_night_slope: f64,
    current_night_slope: f64,
    target_night_makeup: f64,
    current_night_makeup: f64,
    target_balance: f64,
    current_balance: f64,

    crossfeed: Crossfeed,
    night: NightCompressor,

    limiter_gain: f64,
    glide_alpha: f64,
    release_alpha: f64,
    sample_counter: usize,
    active_count: usize,
    active_slots: [usize; SLOT_COUNT],
}

impl EqualizerDsp {
    pub fn new(sample_rate: u32) -> Self {
        let log_1k = 1000.0_f64.log2();
        let mut dsp = Self {
            sample_rate: sample_rate.max(8_000) as f64,
            kind: [FilterKind::Off; SLOT_COUNT],
            target_kind: [FilterKind::Off; SLOT_COUNT],
            target_gain: [0.0; SLOT_COUNT],
            current_gain: [0.0; SLOT_COUNT],
            target_log_hz: [log_1k; SLOT_COUNT],
            current_log_hz: [log_1k; SLOT_COUNT],
            target_q: [1.0; SLOT_COUNT],
            current_q: [1.0; SLOT_COUNT],
            coeffs: [BiquadCoeffs::IDENTITY; SLOT_COUNT],
            state: [[[0.0; 2]; 2]; SLOT_COUNT],
            target_linear_gain: 1.0,
            current_linear_gain: 1.0,
            target_side_gain: 1.0,
            current_side_gain: 1.0,
            target_crossfeed_mix: 0.0,
            current_crossfeed_mix: 0.0,
            target_crossfeed_log_hz: 650.0_f64.log2(),
            current_crossfeed_log_hz: 650.0_f64.log2(),
            target_crossfeed_feed: 9.5,
            current_crossfeed_feed: 9.5,
            target_night_mix: 0.0,
            current_night_mix: 0.0,
            target_night_threshold: -24.0,
            current_night_threshold: -24.0,
            target_night_slope: 1.0 - 1.0 / 3.0,
            current_night_slope: 1.0 - 1.0 / 3.0,
            target_night_makeup: 6.0,
            current_night_makeup: 6.0,
            target_balance: 0.0,
            current_balance: 0.0,
            crossfeed: Crossfeed::new(),
            night: NightCompressor::new(),
            limiter_gain: 1.0,
            glide_alpha: 0.05,
            release_alpha: 0.0005,
            sample_counter: 0,
            active_count: 0,
            active_slots: [0; SLOT_COUNT],
        };
        dsp.configure(sample_rate);
        dsp
    }

    pub fn configure(&mut self, sample_rate: u32) {
        let sr = sample_rate.max(8_000) as f64;
        self.sample_rate = sr;
        // Glide runs every 32 frames
        self.glide_alpha = 1.0 - (-32.0 / (GLIDE_SECONDS * sr)).exp();
        self.release_alpha = 1.0 - (-1.0 / (LIMITER_RELEASE_SECONDS * sr)).exp();
        self.state = [[[0.0; 2]; 2]; SLOT_COUNT];
        self.limiter_gain = 1.0;
        self.night.configure(sr);
        self.night.reset();
        self.crossfeed.configure(sr, self.current_crossfeed_log_hz.exp2(), self.current_crossfeed_feed);
        self.crossfeed.reset();
        for s in 0..SLOT_COUNT {
            self.coeffs[s] = BiquadCoeffs::design(
                self.kind[s],
                self.current_log_hz[s].exp2(),
                self.current_gain[s],
                self.current_q[s],
                sr,
            );
        }
    }

    fn set_slot(&mut self, slot: usize, kind: FilterKind, hz: f64, gain_db: f64, q: f64) {
        let hz = hz.clamp(15.0, 22_000.0);
        let q = q.clamp(0.1, 18.0);
        let is_pass = matches!(kind, FilterKind::LowPass | FilterKind::HighPass);
        if kind == FilterKind::Off
            || (!is_pass && gain_db.abs() < 1e-4)
            || hz >= self.sample_rate * NYQUIST_LIMIT
        {
            self.target_kind[slot] = FilterKind::Off;
            self.target_gain[slot] = 0.0;
            return;
        }
        self.target_kind[slot] = kind;
        self.target_log_hz[slot] = hz.log2();
        self.target_q[slot] = q;
        // LowPass/HighPass store a sentinel gain so they remain in active_slots while gliding/enabled
        self.target_gain[slot] = if is_pass { 0.001 } else { gain_db.clamp(-24.0, 24.0) };
        if self.kind[slot] == FilterKind::Off && self.current_gain[slot].abs() < 1e-4 {
            self.kind[slot] = kind;
            self.current_log_hz[slot] = self.target_log_hz[slot];
            self.current_q[slot] = q;
        }
    }

    pub fn apply_settings(&mut self, s: &EqSettings, replay_gain_db: f64) {
        for i in 0..SLOT_COUNT {
            self.target_kind[i] = FilterKind::Off;
            self.target_gain[i] = 0.0;
        }

        let live = !s.comparing_original;

        if live && s.enabled {
            for (i, &hz) in BAND_CENTER_HZ.iter().enumerate() {
                self.set_slot(i, FilterKind::Peak, hz, s.bands_db[i].clamp(-15.0, 15.0), BAND_Q);
            }
            self.set_slot(BASS_SLOT, FilterKind::LowShelf, BASS_SHELF_HZ, s.bass_boost_db.clamp(0.0, 12.0), SHELF_Q);
        }

        if live && s.parametric_enabled {
            for (idx, f) in s.parametric_filters.iter().take(MAX_PARAMETRIC_FILTERS).enumerate() {
                if !f.enabled {
                    continue;
                }
                self.set_slot(PARAM_START + idx, f.kind, f.freq_hz, f.gain_db, f.q);
            }
        }

        if live && s.enabled {
            for (idx, f) in s.autoeq_filters.iter().take(MAX_CORRECTION_FILTERS).enumerate() {
                if !f.enabled {
                    continue;
                }
                self.set_slot(CORR_START + idx, f.kind, f.freq_hz, f.gain_db, f.q);
            }
        }

        // Virtualizer (Mid/Side widener)
        self.target_side_gain = if live {
            1.0 + s.virtualizer_strength.clamp(0.0, 1.0)
        } else {
            1.0
        };

        // Crossfeed (bs2b)
        if live && s.crossfeed_enabled {
            let (fc, feed_db, _) = s.crossfeed_level.params();
            self.target_crossfeed_mix = 1.0;
            self.target_crossfeed_log_hz = fc.log2();
            self.target_crossfeed_feed = feed_db;
            if self.current_crossfeed_mix <= 1e-4 {
                self.current_crossfeed_log_hz = self.target_crossfeed_log_hz;
                self.current_crossfeed_feed = feed_db;
                self.crossfeed.configure(self.sample_rate, fc, feed_db);
            }
        } else {
            self.target_crossfeed_mix = 0.0;
        }

        // Night mode compressor
        if live && s.night_mode_enabled {
            let (thr, ratio, makeup, _) = s.night_mode_preset.params();
            let slope = 1.0 - 1.0 / ratio;
            self.target_night_mix = 1.0;
            self.target_night_threshold = thr;
            self.target_night_slope = slope;
            self.target_night_makeup = makeup;
            if self.current_night_mix <= 1e-4 {
                self.current_night_threshold = thr;
                self.current_night_slope = slope;
                self.current_night_makeup = makeup;
            }
        } else {
            self.target_night_mix = 0.0;
        }

        // Stereo balance
        self.target_balance = if live { s.balance.clamp(-1.0, 1.0) } else { 0.0 };

        // Gain stage: ReplayGain + preamp(s) + loudness - automatic peak headroom
        let mut total_gain_db = replay_gain_db;
        if live {
            if s.enabled {
                total_gain_db += s.preamp_db.clamp(-12.0, 12.0);
                total_gain_db += s.autoeq_preamp_db.clamp(-24.0, 12.0);
            }
            if s.parametric_enabled {
                total_gain_db += s.parametric_preamp_db.clamp(-24.0, 0.0);
            }
            total_gain_db += s.loudness_gain_db.clamp(0.0, 10.0);
            if s.auto_headroom && (s.enabled || s.parametric_enabled) {
                let peak = self.estimate_peak_boost_db(s);
                if peak > 0.0 {
                    total_gain_db -= peak;
                }
            }
        }
        self.target_linear_gain = 10.0_f64.powf(total_gain_db.clamp(-24.0, 18.0) / 20.0);
        self.rebuild_active_slots();
    }

    fn estimate_peak_boost_db(&self, s: &EqSettings) -> f64 {
        let sr = self.sample_rate;
        let max_hz = (sr * 0.5).min(20_000.0);
        let mut coeffs = [BiquadCoeffs::IDENTITY; SLOT_COUNT];
        let mut extra_hz = [0.0_f64; SLOT_COUNT];
        let mut extra_n = 0usize;

        for slot in 0..SLOT_COUNT {
            let k = self.target_kind[slot];
            let g = self.target_gain[slot];
            if k == FilterKind::Off {
                continue;
            }
            let hz = self.target_log_hz[slot].exp2();
            let q = self.target_q[slot];
            coeffs[slot] = BiquadCoeffs::design(k, hz, g, q, sr);
            if let Some(pk) = shelf_peak_hz(k, sr, hz, g, q) {
                if pk >= 20.0 && pk <= max_hz && extra_n < SLOT_COUNT {
                    extra_hz[extra_n] = pk;
                    extra_n += 1;
                }
            } else if k == FilterKind::Peak && g > 0.0 && hz >= 20.0 && hz <= max_hz && extra_n < SLOT_COUNT {
                extra_hz[extra_n] = hz;
                extra_n += 1;
            }
        }
        let _ = s;
        let mut peak = 0.0_f64;
        for i in 0..RESPONSE_POINTS {
            let t = i as f64 / (RESPONSE_POINTS - 1) as f64;
            let hz = 20.0 * (max_hz / 20.0).powf(t);
            let mut db = 0.0;
            for c in &coeffs {
                db += c.magnitude_db(hz, sr);
            }
            if db > peak {
                peak = db;
            }
        }
        for i in 0..extra_n {
            let hz = extra_hz[i];
            let mut db = 0.0;
            for c in &coeffs {
                db += c.magnitude_db(hz, sr);
            }
            if db > peak {
                peak = db;
            }
        }
        peak
    }

    fn rebuild_active_slots(&mut self) {
        let mut n = 0;
        for s in 0..SLOT_COUNT {
            if self.kind[s] != FilterKind::Off
                || self.target_kind[s] != FilterKind::Off
                || self.current_gain[s].abs() > 1e-4
                || self.target_gain[s].abs() > 1e-4
            {
                self.active_slots[n] = s;
                n += 1;
            }
        }
        self.active_count = n;
    }

    #[inline]
    fn approach(cur: f64, tgt: f64, alpha: f64, snap: f64) -> f64 {
        let d = tgt - cur;
        if d.abs() <= snap {
            tgt
        } else {
            cur + d * alpha
        }
    }

    #[inline]
    fn glide_step(&mut self) {
        let a = self.glide_alpha;
        let sr = self.sample_rate;
        let mut topology_changed = false;

        for i in 0..self.active_count {
            let s = self.active_slots[i];
            let reshaping = self.kind[s] != self.target_kind[s];
            let goal_gain = if reshaping { 0.0 } else { self.target_gain[s] };
            let mut dirty = false;

            if (self.current_gain[s] - goal_gain).abs() > 1e-6 {
                self.current_gain[s] = Self::approach(self.current_gain[s], goal_gain, a, SNAP);
                dirty = true;
            }

            if reshaping && self.current_gain[s].abs() < 1e-4 {
                self.kind[s] = self.target_kind[s];
                self.current_log_hz[s] = self.target_log_hz[s];
                self.current_q[s] = self.target_q[s];
                self.state[s] = [[0.0; 2]; 2];
                dirty = true;
                topology_changed = true;
            } else if !reshaping {
                if (self.current_log_hz[s] - self.target_log_hz[s]).abs() > 1e-6 {
                    self.current_log_hz[s] =
                        Self::approach(self.current_log_hz[s], self.target_log_hz[s], a, SNAP_LOG_HZ);
                    dirty = true;
                }
                if (self.current_q[s] - self.target_q[s]).abs() > 1e-6 {
                    self.current_q[s] = Self::approach(self.current_q[s], self.target_q[s], a, SNAP_Q);
                    dirty = true;
                }
            }

            if dirty {
                self.coeffs[s] = BiquadCoeffs::design(
                    self.kind[s],
                    self.current_log_hz[s].exp2(),
                    self.current_gain[s],
                    self.current_q[s],
                    sr,
                );
            }
        }
        if topology_changed {
            self.rebuild_active_slots();
        }

        // Glide scalar DSP parameters
        self.current_linear_gain =
            Self::approach(self.current_linear_gain, self.target_linear_gain, a, 1e-4);
        self.current_side_gain =
            Self::approach(self.current_side_gain, self.target_side_gain, a, SNAP);
        self.current_balance =
            Self::approach(self.current_balance, self.target_balance, a, SNAP);

        let prev_cf_mix = self.current_crossfeed_mix;
        self.current_crossfeed_mix =
            Self::approach(self.current_crossfeed_mix, self.target_crossfeed_mix, a, SNAP);
        if prev_cf_mix > 0.0 && self.current_crossfeed_mix == 0.0 {
            self.crossfeed.reset();
        }
        let mut cf_changed = false;
        if (self.current_crossfeed_log_hz - self.target_crossfeed_log_hz).abs() > 1e-6 {
            self.current_crossfeed_log_hz = Self::approach(
                self.current_crossfeed_log_hz,
                self.target_crossfeed_log_hz,
                a,
                SNAP_LOG_HZ,
            );
            cf_changed = true;
        }
        if (self.current_crossfeed_feed - self.target_crossfeed_feed).abs() > 1e-6 {
            self.current_crossfeed_feed =
                Self::approach(self.current_crossfeed_feed, self.target_crossfeed_feed, a, SNAP);
            cf_changed = true;
        }
        if cf_changed {
            self.crossfeed.configure(
                sr,
                self.current_crossfeed_log_hz.exp2(),
                self.current_crossfeed_feed,
            );
        }

        let prev_night = self.current_night_mix;
        self.current_night_mix =
            Self::approach(self.current_night_mix, self.target_night_mix, a, SNAP);
        if prev_night > 0.0 && self.current_night_mix == 0.0 {
            self.night.reset();
        }
        self.current_night_threshold = Self::approach(
            self.current_night_threshold,
            self.target_night_threshold,
            a,
            SNAP,
        );
        self.current_night_slope =
            Self::approach(self.current_night_slope, self.target_night_slope, a, SNAP);
        self.current_night_makeup =
            Self::approach(self.current_night_makeup, self.target_night_makeup, a, SNAP);

        // Update night compressor target gain once per 32-frame block (no per-sample log10!)
        if self.current_night_mix > 1e-4 {
            let db = self.night.current_gain_db(
                self.current_night_threshold,
                self.current_night_slope,
                self.current_night_makeup,
            );
            self.night.last_gain = 10.0_f64.powf((self.current_night_mix * db) / 20.0);
        } else {
            self.night.last_gain = 1.0;
        }
    }

    #[inline]
    pub fn process_stereo(&mut self, left: f32, right: f32) -> (f32, f32) {
        if self.sample_counter & 31 == 0 {
            self.glide_step();
        }
        self.sample_counter = self.sample_counter.wrapping_add(1);

        let mut l = left as f64;
        let mut r = right as f64;

        // 1. Cascaded f64 biquad bank (Graphic + Bass + Parametric + AutoEq)
        for i in 0..self.active_count {
            let s = self.active_slots[i];
            if self.kind[s] == FilterKind::Off {
                continue;
            }
            let c = &self.coeffs[s];
            let st = &mut self.state[s];

            let ol = c.b0 * l + st[0][0];
            st[0][0] = c.b1 * l - c.a1 * ol + st[0][1];
            st[0][1] = c.b2 * l - c.a2 * ol;
            l = ol;

            let or_ = c.b0 * r + st[1][0];
            st[1][0] = c.b1 * r - c.a1 * or_ + st[1][1];
            st[1][1] = c.b2 * r - c.a2 * or_;
            r = or_;
        }

        // 2. Mid/Side Stereo Virtualizer
        if (self.current_side_gain - 1.0).abs() > 1e-4 {
            let mid = (l + r) * 0.5;
            let side = (l - r) * 0.5 * self.current_side_gain;
            l = mid + side;
            r = mid - side;
        }

        // 3. Bauer/libbs2b Headphone Crossfeed
        if self.current_crossfeed_mix > 1e-4 {
            let (cl, cr) = self.crossfeed.process(l, r, self.current_crossfeed_mix);
            l = cl;
            r = cr;
        }

        // 4. Stereo Left/Right Balance
        if self.current_balance.abs() > 1e-4 {
            if self.current_balance > 0.0 {
                l *= 1.0 - self.current_balance;
            } else {
                r *= 1.0 + self.current_balance;
            }
        }

        // 5. Headroom + Preamp + Loudness + ReplayGain
        let g = self.current_linear_gain;
        l *= g;
        r *= g;

        // 6. Night Mode Feed-Forward Stereo-Linked Compressor
        let mut peak = l.abs().max(r.abs());
        if self.current_night_mix > 1e-4 {
            self.night.observe(peak);
            let ng = self.night.last_gain;
            l *= ng;
            r *= ng;
            peak *= ng;
        }

        // 7. Soft Peak Limiter (instant attack, 80 ms release)
        if peak * self.limiter_gain > 1.0 {
            self.limiter_gain = 1.0 / peak;
        } else if self.limiter_gain < 1.0 {
            self.limiter_gain += (1.0 - self.limiter_gain) * self.release_alpha;
            if self.limiter_gain > 0.9999 {
                self.limiter_gain = 1.0;
            }
        }
        l *= self.limiter_gain;
        r *= self.limiter_gain;

        (l.clamp(-1.0, 1.0) as f32, r.clamp(-1.0, 1.0) as f32)
    }
}

/// Evaluate combined frequency response (dB) at 96 log-spaced points (20 Hz..20 kHz) for UI SVG graph.
pub fn compute_response_curve(s: &EqSettings, sample_rate: u32) -> Vec<(f64, f64)> {
    let sr = sample_rate.max(8_000) as f64;
    let mut coeffs = Vec::with_capacity(BAND_COUNT + 1 + s.parametric_filters.len() + s.autoeq_filters.len());
    if !s.comparing_original {
        if s.enabled {
            for (i, &hz) in BAND_CENTER_HZ.iter().enumerate() {
                coeffs.push(BiquadCoeffs::design(FilterKind::Peak, hz, s.bands_db[i].clamp(-15.0, 15.0), BAND_Q, sr));
            }
            if s.bass_boost_db.abs() > 0.01 {
                coeffs.push(BiquadCoeffs::design(FilterKind::LowShelf, BASS_SHELF_HZ, s.bass_boost_db.clamp(0.0, 12.0), SHELF_Q, sr));
            }
            for f in s.autoeq_filters.iter().take(MAX_CORRECTION_FILTERS) {
                if f.enabled {
                    coeffs.push(BiquadCoeffs::design(f.kind, f.freq_hz, f.gain_db, f.q, sr));
                }
            }
        }
        if s.parametric_enabled {
            for f in s.parametric_filters.iter().take(MAX_PARAMETRIC_FILTERS) {
                if f.enabled {
                    coeffs.push(BiquadCoeffs::design(f.kind, f.freq_hz, f.gain_db, f.q, sr));
                }
            }
        }
    }

    let points = 96;
    let mut out = Vec::with_capacity(points);
    for i in 0..points {
        let t = i as f64 / (points - 1) as f64;
        let hz = 20.0 * (1000.0_f64).powf(t);
        let mut db = 0.0;
        for c in &coeffs {
            db += c.magnitude_db(hz, sr);
        }
        out.push((hz, db.clamp(-18.0, 18.0)));
    }
    out
}

/// Parse standard AutoEQ / Equalizer APO text profile:
/// e.g. `Preamp: -5.4 dB` and `Filter 1: ON PK Fc 105 Hz Gain 3.2 dB Q 0.70`
pub fn parse_autoeq_text(text: &str) -> (f64, Vec<ParametricFilter>) {
    let mut preamp = 0.0;
    let mut filters = Vec::new();
    for line in text.lines() {
        let trimmed = line.trim();
        let lower = trimmed.to_ascii_lowercase();
        if lower.starts_with("preamp:") {
            let num = lower
                .trim_start_matches("preamp:")
                .replace("db", "")
                .trim()
                .parse::<f64>();
            if let Ok(v) = num {
                preamp = v.clamp(-24.0, 12.0);
            }
            continue;
        }
        if !lower.starts_with("filter") || !lower.contains(" on ") {
            continue;
        }
        let tokens: Vec<&str> = trimmed.split_whitespace().collect();
        let kind = if tokens.iter().any(|t| matches!(t.to_ascii_uppercase().as_str(), "LSC" | "LS")) {
            FilterKind::LowShelf
        } else if tokens.iter().any(|t| matches!(t.to_ascii_uppercase().as_str(), "HSC" | "HS")) {
            FilterKind::HighShelf
        } else if tokens.iter().any(|t| matches!(t.to_ascii_uppercase().as_str(), "LP" | "LPF")) {
            FilterKind::LowPass
        } else if tokens.iter().any(|t| matches!(t.to_ascii_uppercase().as_str(), "HP" | "HPF")) {
            FilterKind::HighPass
        } else if tokens.iter().any(|t| t.eq_ignore_ascii_case("PK")) {
            FilterKind::Peak
        } else {
            continue;
        };
        let mut fc = None;
        let mut gain = None;
        let mut q = None;
        for w in tokens.windows(2) {
            if w[0].eq_ignore_ascii_case("Fc") {
                fc = w[1].parse::<f64>().ok();
            } else if w[0].eq_ignore_ascii_case("Gain") {
                gain = w[1].parse::<f64>().ok();
            } else if w[0].eq_ignore_ascii_case("Q") {
                q = w[1].parse::<f64>().ok();
            }
        }
        let is_pass = matches!(kind, FilterKind::LowPass | FilterKind::HighPass);
        if let Some(freq_hz) = fc {
            if is_pass || gain.is_some() {
                filters.push(ParametricFilter {
                    kind,
                    freq_hz,
                    gain_db: gain.unwrap_or(0.0),
                    q: q.unwrap_or(if is_pass { SHELF_Q } else { 1.41 }),
                    enabled: true,
                });
                if filters.len() >= MAX_CORRECTION_FILTERS {
                    break;
                }
            }
        }
    }
    (preamp, filters)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BuiltinPreset {
    pub id: String,
    pub name: String,
    pub bands_db: [f64; BAND_COUNT],
    pub bass_boost_db: f64,
}

/// Exact built-in presets from PixelPlayer `EqualizerPreset.kt`
pub fn builtin_presets() -> Vec<BuiltinPreset> {
    vec![
        BuiltinPreset { id: "flat".into(), name: "Flat".into(), bands_db: [0.0; 10], bass_boost_db: 0.0 },
        BuiltinPreset { id: "rock".into(), name: "Rock".into(), bands_db: [5.0, 4.0, 3.0, 1.0, -1.0, -1.0, 1.0, 3.0, 4.0, 5.0], bass_boost_db: 0.0 },
        BuiltinPreset { id: "pop".into(), name: "Pop".into(), bands_db: [-1.0, 2.0, 4.0, 5.0, 5.0, 4.0, 2.0, 1.0, 2.0, 2.0], bass_boost_db: 0.0 },
        BuiltinPreset { id: "hip_hop".into(), name: "Hip Hop".into(), bands_db: [6.0, 8.0, 4.0, 1.0, -1.0, -1.0, 1.0, 1.0, 3.0, 4.0], bass_boost_db: 0.0 },
        BuiltinPreset { id: "jazz".into(), name: "Jazz".into(), bands_db: [3.0, 2.0, 1.0, 2.0, -1.0, -1.0, 0.0, 2.0, 3.0, 4.0], bass_boost_db: 0.0 },
        BuiltinPreset { id: "classical".into(), name: "Classical".into(), bands_db: [4.0, 3.0, 2.0, 1.0, -1.0, -1.0, 0.0, 2.0, 4.0, 4.0], bass_boost_db: 0.0 },
        BuiltinPreset { id: "electronic".into(), name: "Electronic".into(), bands_db: [5.0, 6.0, 2.0, 0.0, -1.0, 1.0, 0.0, 2.0, 6.0, 7.0], bass_boost_db: 0.0 },
        BuiltinPreset { id: "bass_boost".into(), name: "Bass Boost".into(), bands_db: [7.0, 9.0, 6.0, 3.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0], bass_boost_db: 3.0 },
        BuiltinPreset { id: "treble_boost".into(), name: "Treble Boost".into(), bands_db: [0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 3.0, 6.0, 8.0, 9.0], bass_boost_db: 0.0 },
        BuiltinPreset { id: "vocal".into(), name: "Vocal".into(), bands_db: [-3.0, -2.0, -1.0, 2.0, 5.0, 6.0, 5.0, 3.0, 1.0, 0.0], bass_boost_db: 0.0 },
    ]
}
