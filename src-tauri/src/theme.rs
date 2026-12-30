use crate::db::Database;
use crate::models::{ColorSchemeTokens, ThemePair};
use image::imageops::FilterType;
use material_colors::color::Argb;
use material_colors::dynamic_color::{DynamicScheme, MaterialDynamicColors};
use material_colors::hct::Hct;
use material_colors::quantize::{Quantizer, QuantizerCelebi};
use material_colors::scheme::variant::{
    SchemeExpressive, SchemeFruitSalad, SchemeMonochrome, SchemeTonalSpot, SchemeVibrant,
};
use material_colors::score::Score;
use parking_lot::Mutex;
use std::collections::VecDeque;
use std::path::Path;

const MAX_DIM: u32 = 128;
const LRU_CAPACITY: usize = 20;

// Neutrality guard thresholds mirrored from PixelPlayer ui/theme/ColorRoles.kt
const NEUTRAL_PIXEL_CHROMA: f64 = 8.0;
const HIGH_CHROMA_THRESHOLD: f64 = 18.0;
const REQUIRED_NEUTRAL_POP: f64 = 0.92;
const MAX_HIGH_CHROMA_POP: f64 = 0.03;
const MAX_WEIGHTED_CHROMA: f64 = 9.0;
const MAX_CHANNEL_DELTA: i32 = 10;

pub struct ThemeEngine {
    lru: Mutex<VecDeque<((String, String), ThemePair)>>,
}

impl ThemeEngine {
    pub fn new() -> Self {
        Self {
            lru: Mutex::new(VecDeque::with_capacity(LRU_CAPACITY)),
        }
    }

    pub fn default_theme_pair() -> ThemePair {
        ThemePair {
            light: default_light_tokens(),
            dark: default_dark_tokens(),
            seed_hex: "#6C4FF5".to_string(),
            is_neutral: false,
        }
    }

    pub fn from_seed_hex(seed_hex: &str, palette_style: &str) -> ThemePair {
        let cleaned = seed_hex.trim().trim_start_matches('#');
        if cleaned.len() != 6 {
            return Self::default_theme_pair();
        }
        let Ok(rgb) = u32::from_str_radix(cleaned, 16) else {
            return Self::default_theme_pair();
        };
        if cleaned.eq_ignore_ascii_case("6c4ff5") && normalize_style(palette_style) == "tonal_spot" {
            return Self::default_theme_pair();
        }
        let seed = Argb::from_u32(0xFF000000 | rgb);
        let source_hct = Hct::new(seed);
        let is_neutral = source_hct.get_chroma() < NEUTRAL_PIXEL_CHROMA;
        let style = normalize_style(palette_style);
        let (light_scheme, dark_scheme) = build_schemes(source_hct, style, is_neutral);

        let mut light = scheme_to_tokens(&light_scheme);
        let mut dark = scheme_to_tokens(&dark_scheme);
        // Keep warning/error roles red even for neutral seeds (matches ThemePresetColors.kt)
        for (k, v) in [
            ("error", "#BA1A1A"),
            ("on-error", "#FFFFFF"),
            ("error-container", "#FFDAD6"),
            ("on-error-container", "#93000A"),
        ] {
            light.insert(k.to_string(), v.to_string());
        }
        for (k, v) in [
            ("error", "#FFB4AB"),
            ("on-error", "#690005"),
            ("error-container", "#93000A"),
            ("on-error-container", "#FFDAD6"),
        ] {
            dark.insert(k.to_string(), v.to_string());
        }

        ThemePair {
            light,
            dark,
            seed_hex: format!("#{:06X}", rgb),
            is_neutral,
        }
    }

    pub fn get_or_generate(
        &self,
        db: &Database,
        art_dir: &Path,
        art_hash: &str,
        palette_style: &str,
    ) -> Result<ThemePair, String> {
        let style = normalize_style(palette_style);
        let key = (art_hash.to_string(), style.to_string());

        // 1. Check in-memory LRU
        {
            let mut lru = self.lru.lock();
            if let Some(pos) = lru.iter().position(|(k, _)| k == &key) {
                let entry = lru.remove(pos).unwrap();
                let pair = entry.1.clone();
                lru.push_front(entry);
                return Ok(pair);
            }
        }

        // 2. Check SQLite cache
        if let Some(cached) = db.get_cached_theme(art_hash, style)? {
            self.push_lru(key, cached.clone());
            return Ok(cached);
        }

        // 3. Load cached artwork file from disk
        let img_path = find_art_file(art_dir, art_hash)
            .ok_or_else(|| format!("artwork not found for hash {art_hash}"))?;
        let bytes = std::fs::read(&img_path).map_err(|e| format!("read art: {e}"))?;
        let img = image::load_from_memory(&bytes).map_err(|e| format!("decode art: {e}"))?;

        let pair = extract_theme_from_image(&img, style);
        let _ = db.store_theme(art_hash, style, &pair);
        self.push_lru(key, pair.clone());
        Ok(pair)
    }

    fn push_lru(&self, key: (String, String), pair: ThemePair) {
        let mut lru = self.lru.lock();
        if let Some(pos) = lru.iter().position(|(k, _)| k == &key) {
            lru.remove(pos);
        }
        lru.push_front((key, pair));
        while lru.len() > LRU_CAPACITY {
            lru.pop_back();
        }
    }
}

pub fn find_art_file(art_dir: &Path, art_hash: &str) -> Option<std::path::PathBuf> {
    // Sanitize hash to hex characters only
    if art_hash.is_empty() || !art_hash.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    for ext in ["jpg", "png", "webp"] {
        let p = art_dir.join(format!("{art_hash}.{ext}"));
        if p.exists() {
            return Some(p);
        }
    }
    None
}

fn normalize_style(style: &str) -> &'static str {
    match style.to_ascii_lowercase().as_str() {
        "vibrant" => "vibrant",
        "expressive" => "expressive",
        "fruit_salad" => "fruit_salad",
        _ => "tonal_spot",
    }
}

fn extract_theme_from_image(img: &image::DynamicImage, style: &str) -> ThemePair {
    let small = if img.width() > MAX_DIM || img.height() > MAX_DIM {
        img.resize(MAX_DIM, MAX_DIM, FilterType::Triangle)
    } else {
        img.clone()
    };
    let rgba = small.to_rgba8();
    let mut pixels = Vec::with_capacity((rgba.width() * rgba.height()) as usize);
    for p in rgba.pixels() {
        if p[3] < 28 {
            continue;
        }
        // Skip near-black pixels so they don't dominate dark covers
        if (p[0] as u16 + p[1] as u16 + p[2] as u16) < 24 {
            continue;
        }
        pixels.push(Argb::new(255, p[0], p[1], p[2]));
    }
    if pixels.is_empty() {
        // Retry without dark-pixel filter
        for p in rgba.pixels() {
            pixels.push(Argb::new(255, p[0], p[1], p[2]));
        }
    }
    if pixels.is_empty() {
        return ThemeEngine::default_theme_pair();
    }

    let quantized = QuantizerCelebi::quantize(&pixels, 128);
    if quantized.color_to_count.is_empty() {
        return ThemeEngine::default_theme_pair();
    }

    let is_neutral = is_mostly_neutral(quantized.color_to_count.iter().map(|(&a, &c)| (a, c)));

    let ranked = Score::score(&quantized.color_to_count, Some(4), None, Some(true));
    let seed = ranked.first().copied().unwrap_or_else(|| {
        quantized
            .color_to_count
            .iter()
            .max_by_key(|(_, c)| *c)
            .map(|(a, _)| *a)
            .unwrap_or(Argb::from_u32(0xFF6C4FF5))
    });

    let source_hct = Hct::new(seed);
    let seed_hex = argb_to_hex(seed);

    let (light_scheme, dark_scheme) = build_schemes(source_hct, style, is_neutral);

    ThemePair {
        light: scheme_to_tokens(&light_scheme),
        dark: scheme_to_tokens(&dark_scheme),
        seed_hex,
        is_neutral,
    }
}

fn build_schemes(source_hct: Hct, style: &str, is_neutral: bool) -> (DynamicScheme, DynamicScheme) {
    if is_neutral {
        (
            SchemeMonochrome::new(source_hct, false, Some(0.0)).scheme,
            SchemeMonochrome::new(source_hct, true, Some(0.0)).scheme,
        )
    } else {
        match style {
            "vibrant" => (
                SchemeVibrant::new(source_hct, false, Some(0.0)).scheme,
                SchemeVibrant::new(source_hct, true, Some(0.0)).scheme,
            ),
            "expressive" => (
                SchemeExpressive::new(source_hct, false, Some(0.0)).scheme,
                SchemeExpressive::new(source_hct, true, Some(0.0)).scheme,
            ),
            "fruit_salad" => (
                SchemeFruitSalad::new(source_hct, false, Some(0.0)).scheme,
                SchemeFruitSalad::new(source_hct, true, Some(0.0)).scheme,
            ),
            _ => (
                SchemeTonalSpot::new(source_hct, false, Some(0.0)).scheme,
                SchemeTonalSpot::new(source_hct, true, Some(0.0)).scheme,
            ),
        }
    }
}

fn is_mostly_neutral(counts: impl IntoIterator<Item = (Argb, u32)>) -> bool {
    let mut total = 0.0_f64;
    let mut neutral_pop = 0.0_f64;
    let mut high_pop = 0.0_f64;
    let mut chroma_sum = 0.0_f64;
    let mut max_delta = 0_i32;

    for (argb, pop) in counts {
        let p = pop as f64;
        if p <= 0.0 {
            continue;
        }
        let hct = Hct::new(argb);
        let c = hct.get_chroma();
        total += p;
        chroma_sum += c * p;
        if c < NEUTRAL_PIXEL_CHROMA {
            neutral_pop += p;
        }
        if c >= HIGH_CHROMA_THRESHOLD {
            high_pop += p;
        }
        let r = argb.red as i32;
        let g = argb.green as i32;
        let b = argb.blue as i32;
        let d = (r - g).abs().max((g - b).abs()).max((r - b).abs());
        if p > 1.0 && d > max_delta {
            max_delta = d;
        }
    }

    if total <= 0.0 {
        return true;
    }
    let weighted_chroma = chroma_sum / total;
    (neutral_pop / total) >= REQUIRED_NEUTRAL_POP
        && (high_pop / total) <= MAX_HIGH_CHROMA_POP
        && weighted_chroma < MAX_WEIGHTED_CHROMA
        && max_delta <= MAX_CHANNEL_DELTA * 3
}

fn scheme_to_tokens(scheme: &DynamicScheme) -> ColorSchemeTokens {
    let mut m = ColorSchemeTokens::new();
    let mut put = |k: &str, a: Argb| {
        m.insert(k.to_string(), argb_to_hex(a));
    };
    put("primary", MaterialDynamicColors::primary().get_argb(scheme));
    put("on-primary", MaterialDynamicColors::on_primary().get_argb(scheme));
    put("primary-container", MaterialDynamicColors::primary_container().get_argb(scheme));
    put("on-primary-container", MaterialDynamicColors::on_primary_container().get_argb(scheme));
    put("inverse-primary", MaterialDynamicColors::inverse_primary().get_argb(scheme));
    put("secondary", MaterialDynamicColors::secondary().get_argb(scheme));
    put("on-secondary", MaterialDynamicColors::on_secondary().get_argb(scheme));
    put("secondary-container", MaterialDynamicColors::secondary_container().get_argb(scheme));
    put("on-secondary-container", MaterialDynamicColors::on_secondary_container().get_argb(scheme));
    put("tertiary", MaterialDynamicColors::tertiary().get_argb(scheme));
    put("on-tertiary", MaterialDynamicColors::on_tertiary().get_argb(scheme));
    put("tertiary-container", MaterialDynamicColors::tertiary_container().get_argb(scheme));
    put("on-tertiary-container", MaterialDynamicColors::on_tertiary_container().get_argb(scheme));
    put("background", MaterialDynamicColors::background().get_argb(scheme));
    put("on-background", MaterialDynamicColors::on_background().get_argb(scheme));
    put("surface", MaterialDynamicColors::surface().get_argb(scheme));
    put("on-surface", MaterialDynamicColors::on_surface().get_argb(scheme));
    put("surface-variant", MaterialDynamicColors::surface_variant().get_argb(scheme));
    put("on-surface-variant", MaterialDynamicColors::on_surface_variant().get_argb(scheme));
    put("surface-tint", MaterialDynamicColors::surface_tint().get_argb(scheme));
    put("inverse-surface", MaterialDynamicColors::inverse_surface().get_argb(scheme));
    put("inverse-on-surface", MaterialDynamicColors::inverse_on_surface().get_argb(scheme));
    put("error", MaterialDynamicColors::error().get_argb(scheme));
    put("on-error", MaterialDynamicColors::on_error().get_argb(scheme));
    put("error-container", MaterialDynamicColors::error_container().get_argb(scheme));
    put("on-error-container", MaterialDynamicColors::on_error_container().get_argb(scheme));
    put("outline", MaterialDynamicColors::outline().get_argb(scheme));
    put("outline-variant", MaterialDynamicColors::outline_variant().get_argb(scheme));
    put("scrim", MaterialDynamicColors::scrim().get_argb(scheme));
    put("surface-bright", MaterialDynamicColors::surface_bright().get_argb(scheme));
    put("surface-dim", MaterialDynamicColors::surface_dim().get_argb(scheme));
    put("surface-container", MaterialDynamicColors::surface_container().get_argb(scheme));
    put("surface-container-low", MaterialDynamicColors::surface_container_low().get_argb(scheme));
    put("surface-container-lowest", MaterialDynamicColors::surface_container_lowest().get_argb(scheme));
    put("surface-container-high", MaterialDynamicColors::surface_container_high().get_argb(scheme));
    put("surface-container-highest", MaterialDynamicColors::surface_container_highest().get_argb(scheme));
    put("primary-fixed", MaterialDynamicColors::primary_fixed().get_argb(scheme));
    put("primary-fixed-dim", MaterialDynamicColors::primary_fixed_dim().get_argb(scheme));
    put("on-primary-fixed", MaterialDynamicColors::on_primary_fixed().get_argb(scheme));
    put("on-primary-fixed-variant", MaterialDynamicColors::on_primary_fixed_variant().get_argb(scheme));
    m
}

fn argb_to_hex(a: Argb) -> String {
    format!("#{:02X}{:02X}{:02X}", a.red, a.green, a.blue)
}

/// Exact fallback tokens from PixelPlayer ui/theme/Color.kt (seed #6C4FF5)
pub fn default_light_tokens() -> ColorSchemeTokens {
    let pairs = [
        ("primary", "#5F5791"),
        ("on-primary", "#FFFFFF"),
        ("primary-container", "#E5DEFF"),
        ("on-primary-container", "#473F77"),
        ("inverse-primary", "#C8BFFF"),
        ("secondary", "#5F5C71"),
        ("on-secondary", "#FFFFFF"),
        ("secondary-container", "#E5DFF9"),
        ("on-secondary-container", "#484459"),
        ("tertiary", "#7C5264"),
        ("on-tertiary", "#FFFFFF"),
        ("tertiary-container", "#FFD8E7"),
        ("on-tertiary-container", "#613B4C"),
        ("background", "#FDF8FF"),
        ("on-background", "#1C1B20"),
        ("surface", "#FDF8FF"),
        ("on-surface", "#1C1B20"),
        ("surface-variant", "#E5E0EC"),
        ("on-surface-variant", "#48454E"),
        ("surface-tint", "#5F5791"),
        ("inverse-surface", "#312F36"),
        ("inverse-on-surface", "#F4EFF7"),
        ("error", "#BA1A1A"),
        ("on-error", "#FFFFFF"),
        ("error-container", "#FFDAD6"),
        ("on-error-container", "#93000A"),
        ("outline", "#79767F"),
        ("outline-variant", "#C9C5D0"),
        ("scrim", "#000000"),
        ("surface-bright", "#FDF8FF"),
        ("surface-container", "#F1ECF4"),
        ("surface-container-high", "#EBE6EE"),
        ("surface-container-highest", "#E5E1E9"),
        ("surface-container-low", "#F7F2FA"),
        ("surface-container-lowest", "#FFFFFF"),
        ("surface-dim", "#DDD8E0"),
        ("primary-fixed", "#E5DEFF"),
        ("primary-fixed-dim", "#C8BFFF"),
        ("on-primary-fixed", "#1B1149"),
        ("on-primary-fixed-variant", "#473F77"),
    ];
    pairs.into_iter().map(|(k, v)| (k.to_string(), v.to_string())).collect()
}

pub fn default_dark_tokens() -> ColorSchemeTokens {
    let pairs = [
        ("primary", "#C8BFFF"),
        ("on-primary", "#30285F"),
        ("primary-container", "#473F77"),
        ("on-primary-container", "#E5DEFF"),
        ("inverse-primary", "#5F5791"),
        ("secondary", "#C9C3DC"),
        ("on-secondary", "#312E41"),
        ("secondary-container", "#484459"),
        ("on-secondary-container", "#E5DFF9"),
        ("tertiary", "#ECB8CD"),
        ("on-tertiary", "#482536"),
        ("tertiary-container", "#613B4C"),
        ("on-tertiary-container", "#FFD8E7"),
        ("background", "#141318"),
        ("on-background", "#E5E1E9"),
        ("surface", "#141318"),
        ("on-surface", "#E5E1E9"),
        ("surface-variant", "#48454E"),
        ("on-surface-variant", "#C9C5D0"),
        ("surface-tint", "#C8BFFF"),
        ("inverse-surface", "#E5E1E9"),
        ("inverse-on-surface", "#312F36"),
        ("error", "#FFB4AB"),
        ("on-error", "#690005"),
        ("error-container", "#93000A"),
        ("on-error-container", "#FFDAD6"),
        ("outline", "#938F99"),
        ("outline-variant", "#48454E"),
        ("scrim", "#000000"),
        ("surface-bright", "#3A383E"),
        ("surface-container", "#201F25"),
        ("surface-container-high", "#2B292F"),
        ("surface-container-highest", "#35343A"),
        ("surface-container-low", "#1C1B20"),
        ("surface-container-lowest", "#0E0D13"),
        ("surface-dim", "#141318"),
        ("primary-fixed", "#E5DEFF"),
        ("primary-fixed-dim", "#C8BFFF"),
        ("on-primary-fixed", "#1B1149"),
        ("on-primary-fixed-variant", "#473F77"),
    ];
    pairs.into_iter().map(|(k, v)| (k.to_string(), v.to_string())).collect()
}
