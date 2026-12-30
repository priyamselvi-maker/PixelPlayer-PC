import type { ColorSchemeTokens, CornerRadiusPreset, ThemeMode, Track } from "./types";

const LOSSLESS_CODECS = new Set(["FLAC", "ALAC", "WAV", "AIFF", "PCM", "APE", "WV", "DSD"]);

/** Exact ThemePreset seed colors from PixelPlayer ThemePreferencesRepository.kt */
export const ACCENT_PRESETS: { id: string; label: string; hex: string }[] = [
  { id: "default", label: "Pixel Violet", hex: "#6C4FF5" },
  { id: "ocean", label: "Ocean", hex: "#1565C0" },
  { id: "mint", label: "Mint", hex: "#00A88A" },
  { id: "forest", label: "Forest", hex: "#2E7D32" },
  { id: "amber", label: "Amber", hex: "#F2A900" },
  { id: "sunset", label: "Sunset", hex: "#E8590C" },
  { id: "rose", label: "Rose", hex: "#D81B60" },
  { id: "lavender", label: "Lavender", hex: "#7E57C2" },
  { id: "graphite", label: "Graphite", hex: "#6B6E73" },
];

/** Build the custom Tauri URI for cached album art (Windows WebView2 uses http://pxart.localhost/) with cache-busting `?v=`. */
export function artworkUrl(artHash: string | null | undefined, artVersion?: number): string | null {
  if (!artHash) return null;
  const v = artVersion && artVersion > 0 ? `?v=${artVersion}` : "";
  return `http://pxart.localhost/${artHash}${v}`;
}

export function formatTime(ms: number): string {
  const safe = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** Exact format mirroring PixelPlayer's AudioQuality.kt chipLabel(). */
export function formatAudioChip(track: Track | null): string | null {
  if (!track) return null;
  const codec = track.codec?.toUpperCase() || "";
  const rate = track.sampleRate && track.sampleRate > 0 ? track.sampleRate : null;
  const depth = track.bitDepth && track.bitDepth > 0 ? track.bitDepth : null;
  const fmtKhz = (hz: number) => (hz % 1000 === 0 ? String(hz / 1000) : (hz / 1000).toFixed(1));

  if (codec && LOSSLESS_CODECS.has(codec) && depth && rate) {
    return `${codec} ${depth}/${fmtKhz(rate)}`;
  }
  const parts: string[] = [];
  if (codec) parts.push(codec);
  if (track.bitrate && track.bitrate > 0) parts.push(`${track.bitrate} kbps`);
  if (rate) parts.push(`${fmtKhz(rate)} kHz`);
  return parts.length > 0 ? parts.join(" · ") : null;
}

export function isHiRes(track: Track | null): boolean {
  if (!track) return false;
  const codec = track.codec?.toUpperCase() || "";
  if (!LOSSLESS_CODECS.has(codec)) return false;
  return (track.bitDepth ?? 0) > 16 || (track.sampleRate ?? 0) > 48000;
}

const AMOLED_OVERRIDES: Record<string, string> = {
  background: "#000000",
  surface: "#000000",
  "surface-dim": "#000000",
  "surface-bright": "#242424",
  "surface-container-lowest": "#000000",
  "surface-container-low": "#080808",
  "surface-container": "#101010",
  "surface-container-high": "#181818",
  "surface-container-highest": "#242424",
  "surface-variant": "#242424",
};

export function applyThemeTokens(tokens: ColorSchemeTokens, mode: ThemeMode): void {
  const root = document.documentElement;
  const isAmoled = mode === "amoled";
  root.classList.toggle("dark", mode !== "light");
  for (const [k, v] of Object.entries(tokens)) {
    root.style.setProperty(`--md-sys-color-${k}`, isAmoled && AMOLED_OVERRIDES[k] ? AMOLED_OVERRIDES[k] : v);
  }
}

export function applyCornerRadius(preset: CornerRadiusPreset): void {
  const root = document.documentElement;
  const map: Record<CornerRadiusPreset, [string, string, string, string, string, string]> = {
    sharp: ["4px", "8px", "10px", "12px", "10px", "4px"],
    balanced: ["8px", "14px", "20px", "22px", "18px", "8px"],
    expressive: ["8px", "16px", "24px", "28px", "26px", "10px"],
  };
  const [sm, md, lg, lgInc, floating, segRow] = map[preset];
  root.style.setProperty("--radius-sm", sm);
  root.style.setProperty("--radius-md", md);
  root.style.setProperty("--radius-lg", lg);
  root.style.setProperty("--radius-lg-inc", lgInc);
  root.style.setProperty("--radius-floating", floating);
  root.style.setProperty("--radius-seg-group", lg);
  root.style.setProperty("--radius-seg-row", segRow);
}

export function getParentDir(path: string): string {
  const norm = path.replace(/\//g, "\\");
  const idx = norm.lastIndexOf("\\");
  return idx > 0 ? norm.slice(0, idx) : norm;
}

export function getBaseName(path: string): string {
  const norm = path.replace(/\//g, "\\").replace(/\\+$/, "");
  const idx = norm.lastIndexOf("\\");
  return idx >= 0 ? norm.slice(idx + 1) : norm;
}
