/// Zero-allocation stereo WSOLA (Waveform Similarity Overlap-Add) time-stretcher.
/// Preserves natural vocal pitch across 0.5x..2.0x playback speeds.
/// Completely bypassed at ~1.0x so normal playback remains bit-exact.

const WIN_LEN: usize = 2048; // ~42.6 ms @ 48 kHz
const HALF_WIN: usize = WIN_LEN / 2; // Synthesis hop = 1024 frames (50% Hann overlap sums to exact 1.0)
const SEARCH_RADIUS: usize = 256; // +/- ~5.3 ms correlation window for phase-locked splice
const IN_BUF_FRAMES: usize = 8192; // Fixed ring capacity, zero runtime heap allocation

pub struct SolaTimeStretch {
    window: [f32; WIN_LEN],
    in_buf: [[f32; 2]; IN_BUF_FRAMES],
    in_len: usize,
    /// Fractional read cursor inside `in_buf`
    in_cursor: f64,
    /// Tail from previous grain's second half (overlap-added with next grain's first half)
    overlap: [[f32; 2]; HALF_WIN],
    out_buf: [[f32; 2]; HALF_WIN],
    out_pos: usize,
    out_avail: usize,
    has_prev: bool,
}

impl SolaTimeStretch {
    pub fn new() -> Self {
        let mut window = [0.0_f32; WIN_LEN];
        for i in 0..WIN_LEN {
            // Periodic Hann window: w[i] + w[i + WIN_LEN/2] == 1.0 everywhere!
            window[i] = 0.5 * (1.0 - (2.0 * std::f32::consts::PI * i as f32 / WIN_LEN as f32).cos());
        }
        Self {
            window,
            in_buf: [[0.0; 2]; IN_BUF_FRAMES],
            in_len: 0,
            in_cursor: 0.0,
            overlap: [[0.0; 2]; HALF_WIN],
            out_buf: [[0.0; 2]; HALF_WIN],
            out_pos: 0,
            out_avail: 0,
            has_prev: false,
        }
    }

    pub fn reset(&mut self) {
        self.in_len = 0;
        self.in_cursor = 0.0;
        self.overlap = [[0.0; 2]; HALF_WIN];
        self.out_pos = 0;
        self.out_avail = 0;
        self.has_prev = false;
    }

    #[inline]
    pub fn has_ready_sample(&self) -> bool {
        self.out_pos < self.out_avail
    }

    #[inline]
    pub fn pop_output(&mut self) -> Option<[f32; 2]> {
        if self.out_pos < self.out_avail {
            let s = self.out_buf[self.out_pos];
            self.out_pos += 1;
            Some(s)
        } else {
            None
        }
    }

    #[inline]
    pub fn needs_input(&self) -> bool {
        // Enough room to push one more sample and still comfortably hold a full grain + search window
        self.in_len < WIN_LEN + SEARCH_RADIUS * 2 + HALF_WIN
    }

    #[inline]
    pub fn push_input(&mut self, pair: [f32; 2]) {
        if self.in_len < IN_BUF_FRAMES {
            self.in_buf[self.in_len] = pair;
            self.in_len += 1;
        }
    }

    /// Attempt to synthesize the next `HALF_WIN` output frames at `speed` (0.5..=2.0).
    /// Returns `true` if a new grain was produced into `out_buf`.
    pub fn process_grain(&mut self, speed: f32) -> bool {
        if self.out_pos < self.out_avail {
            return true;
        }
        let min_needed = WIN_LEN + SEARCH_RADIUS * 2;
        if self.in_len < min_needed {
            return false;
        }

        let nominal = (self.in_cursor.round() as isize).max(0) as usize;
        let best_offset = if self.has_prev {
            self.find_best_offset(nominal)
        } else {
            nominal.min(self.in_len.saturating_sub(WIN_LEN))
        };

        // Synthesize output via Hann overlap-add with previous tail
        for i in 0..HALF_WIN {
            let s = self.in_buf[best_offset + i];
            let w_in = self.window[i];
            let prev = self.overlap[i];
            self.out_buf[i] = [
                prev[0] + s[0] * w_in,
                prev[1] + s[1] * w_in,
            ];
            let tail = self.in_buf[best_offset + HALF_WIN + i];
            let w_out = self.window[HALF_WIN + i];
            self.overlap[i] = [tail[0] * w_out, tail[1] * w_out];
        }

        self.out_pos = 0;
        self.out_avail = HALF_WIN;
        self.has_prev = true;

        // Advance analysis cursor by synthesis_hop * speed
        let hop_in = HALF_WIN as f64 * speed.clamp(0.5, 2.0) as f64;
        self.in_cursor += hop_in;

        // Compact consumed input frames so `in_buf` never overflows (zero allocation)
        let keep_from = (self.in_cursor.floor() as usize).saturating_sub(SEARCH_RADIUS);
        if keep_from > 0 && keep_from < self.in_len {
            let remaining = self.in_len - keep_from;
            self.in_buf.copy_within(keep_from..self.in_len, 0);
            self.in_len = remaining;
            self.in_cursor -= keep_from as f64;
        } else if keep_from >= self.in_len {
            self.in_len = 0;
            self.in_cursor = 0.0;
        }
        true
    }

    #[inline]
    fn find_best_offset(&self, nominal: usize) -> usize {
        let max_start = self.in_len.saturating_sub(WIN_LEN);
        let lo = nominal.saturating_sub(SEARCH_RADIUS);
        let hi = (nominal + SEARCH_RADIUS).min(max_start);
        if lo >= hi {
            return nominal.min(max_start);
        }

        // Fast decimated normalized cross-correlation (stride 4) against previous overlap tail
        let mut best_idx = nominal.min(max_start);
        let mut best_score = f32::NEG_INFINITY;
        for cand in (lo..=hi).step_by(2) {
            let mut dot = 0.0_f32;
            let mut e_cand = 1e-6_f32;
            for i in (0..HALF_WIN).step_by(4) {
                let p = self.overlap[i];
                let c = self.in_buf[cand + i];
                let pm = p[0] + p[1];
                let cm = c[0] + c[1];
                dot += pm * cm;
                e_cand += cm * cm;
            }
            let score = dot / e_cand.sqrt();
            if score > best_score {
                best_score = score;
                best_idx = cand;
            }
        }
        best_idx
    }
}
