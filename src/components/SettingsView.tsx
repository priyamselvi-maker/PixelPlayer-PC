import React, { useEffect, useMemo, useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { usePlayerStore } from "../store/usePlayerStore";
import type {
  AppIconVariant,
  AudioDiagnostics,
  BackupImportReport,
  BackupSections,
  CornerRadiusPreset,
  CoverFetchLogEntry,
  DbStats,
  DeviceCapabilities,
  FullscreenBackdropMode,
  HomeSectionId,
  MiniPlayerProgressStyle,
  MiniPlayerStyle,
  PaletteStyle,
  PlayerLayoutMode,
  PlayPauseShapeStyle,
  PreviousBehavior,
  ReleaseCheckResult,
  ReplayGainMode,
  SeekbarStyle,
  ThemeMode,
  VisualizerStyle,
} from "../lib/types";
import { formatTime } from "../lib/utils";
import { Icon } from "./Icon";
import { M3Slider } from "./M3Slider";
import { M3ESegmentedGroup } from "./m3e/M3ESegmentedGroup";
import { M3ESwitch } from "./m3e/M3ESwitch";
import { M3EConnectedGroup } from "./m3e/M3EConnectedGroup";
import { M3EMenuSelect } from "./m3e/M3EMenuSelect";
import { ProfileAvatar } from "./m3e/ProfileAvatar";
import { EqualizerView } from "./EqualizerView";

type CategoryId =
  | "music"
  | "appearance"
  | "playback"
  | "behavior"
  | "ai"
  | "backup"
  | "developer"
  | "equalizer"
  | "device"
  | "account"
  | "about";

interface CategoryDef {
  id: CategoryId;
  title: string;
  subtitle: string;
  icon: string;
  keywords: string;
  lightBg: string;
  lightFg: string;
  darkBg: string;
  darkFg: string;
}

const CATEGORIES: CategoryDef[] = [
  { id: "music", title: "Music Management", subtitle: "Folders, online services, M3U/CSV, bookmarks, caches", icon: "rounded_folder", keywords: "folder scan exclude online lrclib deezer musicbrainz radio m3u csv exportify bookmark cache delimiter duration", lightBg: "#D7E3FF", lightFg: "#005AC1", darkBg: "#004A77", darkFg: "#C2E7FF" },
  { id: "appearance", title: "Appearance", subtitle: "Theme, HCT palette, smooth corners, fonts, home layout", icon: "rounded_palette", keywords: "dark light amoled dynamic hct color accent hex radius smooth squircle blur marquee font icon language home rail mini player bitrate", lightBg: "#FFD8E4", lightFg: "#631835", darkBg: "#7D5260", darkFg: "#FFD8E4" },
  { id: "playback", title: "Playback", subtitle: "Gapless, crossfade, play/pause fade, ReplayGain, SOLA speed", icon: "rounded_play_arrow_filled", keywords: "gapless crossfade replaygain fade pause play speed pitch skip silence circular queue sleep timer", lightBg: "#FFD8EC", lightFg: "#631B4B", darkBg: "#633B48", darkFg: "#FFD8EC" },
  { id: "behavior", title: "Behavior", subtitle: "Output disconnect, zero volume, queue resume, tray & gestures", icon: "rounded_tune", keywords: "behavior disconnect volume zero resume tray autoplay gesture double tap", lightBg: "#FFE2C8", lightFg: "#5A2A00", darkBg: "#683F1D", darkFg: "#FFE2C8" },
  { id: "ai", title: "AI Integration (β)", subtitle: "11 providers, personality presets & generation parameters", icon: "rounded_lyrics", keywords: "ai gemini openai claude ollama groq api key provider temperature tokens prompt", lightBg: "#D7E3FF", lightFg: "#253347", darkBg: "#3E4C63", darkFg: "#D7E3FF" },
  { id: "backup", title: "Backup & Restore", subtitle: "Selective .pxpl v3/v4 import, dry-run preview & export", icon: "rounded_download", keywords: "pxpl backup restore import export android selective preview history", lightBg: "#D9E2FF", lightFg: "#27304E", darkBg: "#3B4869", darkFg: "#D9E2FF" },
  { id: "developer", title: "Developer Options", subtitle: "DSP diagnostics, FPS overlay, SQLite tools & resets", icon: "rounded_tune", keywords: "developer diagnostics decoder sample rate underrun fps lag ipc sqlite vacuum rescan reset factory discord setup", lightBg: "#CBEFD0", lightFg: "#042106", darkBg: "#324F34", darkFg: "#CBEFD0" },
  { id: "equalizer", title: "Equalizer", subtitle: "10-band Graphic, 16-band Parametric, AutoEq & DSP rings", icon: "rounded_surround_sound", keywords: "eq equalizer bass boost virtualizer loudness preamp autoeq preset 16-band crossfeed night mode", lightBg: "#FFDEAC", lightFg: "#281900", darkBg: "#6E4E13", darkFg: "#FFDEAC" },
  { id: "device", title: "Device Capabilities", subtitle: "Ready status, storage, output path & codec grid", icon: "outline_high_quality", keywords: "device output speaker headphones wasapi codec flac opus cpu ram gpu smtc tray performance", lightBg: "#ACEFEE", lightFg: "#002022", darkBg: "#004D61", darkFg: "#ACEFEE" },
  { id: "account", title: "Accounts", subtitle: "Local listener profile, ListenBrainz & server hubs", icon: "rounded_person", keywords: "account profile listener listenbrainz navidrome subsonic jellyfin radio", lightBg: "#D6EAF5", lightFg: "#103548", darkBg: "#37474F", darkFg: "#BBD9E8" },
  { id: "about", title: "About", subtitle: "Version badges, contributors, updates & licenses", icon: "outline_info", keywords: "about version update alpha stable github license gpl credits privacy", lightBg: "#EFF1F7", lightFg: "#44474F", darkBg: "#3F474D", darkFg: "#DEE3EB" },
];

const ACCENT_PRESETS = [
  { name: "Pixel Iris", hex: "#6C4FF5" },
  { name: "Emerald", hex: "#2EB86A" },
  { name: "Ocean", hex: "#0B66C2" },
  { name: "Coral", hex: "#E15A4F" },
  { name: "Amber", hex: "#D98A16" },
  { name: "Magenta", hex: "#C23B82" },
  { name: "Teal", hex: "#0F8E92" },
  { name: "Berry", hex: "#8B3FB8" },
  { name: "Slate", hex: "#546E7A" },
];

const HOME_SECTION_LABELS: Record<HomeSectionId, string> = {
  quick_actions: "Keep Playing & Random Mix",
  recently_played: "Recently Played",
  smart_mixes: "Daily & Smart Mixes",
  bookmarks: "Audio Bookmarks & Resume",
  albums: "Albums Grid",
};

const bytesToMb = (b: number) => `${(b / (1024 * 1024)).toFixed(2)} MB`;

const SectionCard: React.FC<{ title?: string; children: React.ReactNode }> = ({ title, children }) => (
  <M3ESegmentedGroup title={title}>{children}</M3ESegmentedGroup>
);

const ToggleRow: React.FC<{
  label: string;
  desc?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}> = ({ label, desc, checked, onChange }) => (
  <div className="flex items-center justify-between gap-4 py-1">
    <div className="min-w-0">
      <div className="text-[13.5px] font-medium text-[var(--md-sys-color-on-surface)]">{label}</div>
      {desc && <div className="text-[11.5px] text-[var(--md-sys-color-on-surface-variant)] mt-0.5">{desc}</div>}
    </div>
    <M3ESwitch checked={checked} onChange={onChange} ariaLabel={label} />
  </div>
);

const ChipGroup = <T extends string>({
  options,
  value,
  onChange,
}: {
  options: { id: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) => <M3EConnectedGroup options={options} value={value} onChange={onChange} />;

export const SettingsView: React.FC = () => {
  const {
    prefs,
    updatePrefs,
    coverBatchProgress,
    themeMode,
    folders,
    playlists,
    bookmarks,
    deleteBookmark,
    addFolderAndScan,
    setFolderEnabled,
    removeFolderAndScan,
    rescanLibrary,
    isScanning,
    lastScan,
    loadLibrary,
    loadPlaylists,
    showToast,
    setRoute,
    setSetupWizardOpen,
    ipcLog,
    dataDir,
    secretMasks,
    saveSecret,
    deleteSecret,
    checkForUpdates,
    tracks,
    playTrack,
    seek,
  } = usePlayerStore();

  const [activeCat, setActiveCat] = useState<CategoryId>("appearance");
  const [filterQuery, setFilterQuery] = useState("");
  const [aiTab, setAiTab] = useState<"provider" | "params">("provider");
  const [aiKeyDraft, setAiKeyDraft] = useState("");
  const [lbTokenDraft, setLbTokenDraft] = useState("");

  // Backup state
  const [backupReport, setBackupReport] = useState<BackupImportReport | null>(null);
  const [backupPass, setBackupPass] = useState("");
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupHistory, setBackupHistory] = useState<string[]>([]);
  const [backupSections, setBackupSections] = useState<BackupSections>({
    playlists: true,
    favorites: true,
    settings: true,
    bookmarks: true,
    lyrics: true,
    history: true,
  });

  // Dev & Device state
  const [diag, setDiag] = useState<AudioDiagnostics | null>(null);
  const [dbStats, setDbStats] = useState<DbStats | null>(null);
  const [coverLogs, setCoverLogs] = useState<CoverFetchLogEntry[]>([]);
  const [caps, setCaps] = useState<DeviceCapabilities | null>(null);
  const [confirmFactory, setConfirmFactory] = useState(false);

  // About / Updates state
  const [updateResult, setUpdateResult] = useState<ReleaseCheckResult | null>(null);
  const [updateErr, setUpdateErr] = useState<string | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [crashReports, setCrashReports] = useState<{ id: string; timestampMs: number; appVersion: string; message: string; location: string; backtrace: string }[]>([]);
  const [contributors, setContributors] = useState<{ login: string; avatarUrl: string; htmlUrl: string; contributions: number }[]>([]);

  const isLight = themeMode === "light";

  const filteredCats = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return CATEGORIES;
    return CATEGORIES.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.subtitle.toLowerCase().includes(q) ||
        c.keywords.includes(q),
    );
  }, [filterQuery]);

  useEffect(() => {
    if (activeCat === "developer") {
      const load = () => {
        void invoke<AudioDiagnostics>("get_audio_diagnostics").then(setDiag).catch(() => {});
        void invoke<DbStats>("get_db_stats").then(setDbStats).catch(() => {});
        void invoke<CoverFetchLogEntry[]>("get_cover_fetch_logs").then(setCoverLogs).catch(() => {});
        void invoke<typeof crashReports>("get_crash_reports").then(setCrashReports).catch(() => {});
      };
      load();
      const t = setInterval(load, 1500);
      return () => clearInterval(t);
    }
    if (activeCat === "about" && contributors.length === 0) {
      void invoke<typeof contributors>("get_repo_contributors").then(setContributors).catch(() => {});
    }
    if (activeCat === "device") {
      void invoke<DeviceCapabilities>("get_device_capabilities").then(setCaps).catch(() => {});
    }
  }, [activeCat]);

  const handleAddFolder = async (mode: "include" | "exclude") => {
    const selected = await open({
      directory: true,
      multiple: false,
      title: mode === "exclude" ? "Exclude Folder" : "Add Music Folder",
    });
    if (typeof selected === "string" && selected.length > 0) {
      await addFolderAndScan(selected, mode);
    }
  };

  const handleImportM3u = async () => {
    const file = await open({ multiple: false, filters: [{ name: "M3U Playlist", extensions: ["m3u", "m3u8"] }] });
    if (typeof file !== "string") return;
    const name = file.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, "") || "Imported M3U";
    try {
      const [, matched, total] = await invoke<[number, number, number]>("import_m3u", { path: file, playlistName: name });
      await loadPlaylists();
      showToast(`Imported M3U “${name}” (${matched}/${total} matched)`);
    } catch (e) {
      showToast(String(e));
    }
  };

  const handleImportCsv = async () => {
    const file = await open({ multiple: false, filters: [{ name: "Exportify CSV", extensions: ["csv"] }] });
    if (typeof file !== "string") return;
    const name = file.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, "") || "Imported CSV";
    try {
      const [, matched, total] = await invoke<[number, number, number]>("import_exportify_csv", { path: file, playlistName: name });
      await loadPlaylists();
      showToast(`Imported CSV “${name}” (${matched}/${total} matched)`);
    } catch (e) {
      showToast(String(e));
    }
  };

  const handleExportM3u = async (playlistId: number, name: string) => {
    const out = await save({ defaultPath: `${name}.m3u8`, filters: [{ name: "M3U8 Playlist", extensions: ["m3u8"] }] });
    if (typeof out !== "string") return;
    try {
      await invoke("export_m3u", { playlistId, outPath: out });
      showToast(`Exported ${name}.m3u8`);
    } catch (e) {
      showToast(String(e));
    }
  };

  const handlePxplImport = async (dryRun: boolean) => {
    const file = await open({
      multiple: false,
      title: dryRun ? "Preview PixelPlayer Backup" : "Import PixelPlayer Backup",
      filters: [{ name: "PixelPlayer Backup", extensions: ["pxpl", "zip"] }],
    });
    if (typeof file !== "string") return;
    setBackupBusy(true);
    setBackupReport(null);
    try {
      const rep = await invoke<BackupImportReport>("import_pxpl_backup", {
        path: file,
        passphrase: backupPass.trim() || null,
        sections: backupSections,
        dryRun,
      });
      setBackupReport(rep);
      setBackupHistory((prev) => [`${dryRun ? "Preview" : "Import"}: ${file.split(/[\\/]/).pop()}`, ...prev].slice(0, 6));
      if (!dryRun) {
        await loadPlaylists();
        await loadLibrary();
        showToast("Backup imported");
      }
    } catch (e) {
      const msg = String(e);
      showToast(
        msg.includes("ENCRYPTED_NEEDS_PASSWORD")
          ? "Encrypted backup — enter your passphrase above first"
          : msg,
      );
    } finally {
      setBackupBusy(false);
    }
  };

  const handlePxplExport = async () => {
    const out = await save({
      defaultPath: "pixelplayer-windows-backup.pxpl",
      filters: [{ name: "PixelPlayer Backup", extensions: ["pxpl"] }],
    });
    if (typeof out !== "string") return;
    setBackupBusy(true);
    try {
      await invoke("export_pxpl_backup", { path: out });
      setBackupHistory((prev) => [`Export: ${out.split(/[\\/]/).pop()}`, ...prev].slice(0, 6));
      showToast("Saved .pxpl backup");
    } catch (e) {
      showToast(String(e));
    } finally {
      setBackupBusy(false);
    }
  };

  const handleCheckUpdates = async () => {
    setCheckingUpdates(true);
    setUpdateErr(null);
    try {
      const res = await invoke<ReleaseCheckResult>("check_github_updates", { channel: prefs.updateChannel });
      setUpdateResult(res);
    } catch (e) {
      setUpdateErr(String(e));
    } finally {
      setCheckingUpdates(false);
    }
  };

  const moveHomeSection = (id: HomeSectionId, dir: -1 | 1) => {
    const list = [...prefs.homeSectionsOrder];
    const idx = list.indexOf(id);
    const nextIdx = idx + dir;
    if (idx < 0 || nextIdx < 0 || nextIdx >= list.length) return;
    const [item] = list.splice(idx, 1);
    list.splice(nextIdx, 0, item);
    updatePrefs({ homeSectionsOrder: list });
  };

  const toggleHomeSection = (id: HomeSectionId) => {
    const set = new Set(prefs.homeSectionsHidden);
    if (set.has(id)) set.delete(id);
    else set.add(id);
    updatePrefs({ homeSectionsHidden: Array.from(set) });
  };

  const activeMeta = CATEGORIES.find((c) => c.id === activeCat) ?? CATEGORIES[0];

  return (
    <div className="h-full flex flex-col lg:flex-row min-h-0 overflow-hidden">
      {/* Left: Searchable 10-category compact hub */}
      <aside className="w-full lg:w-[290px] shrink-0 border-b lg:border-b-0 lg:border-r border-[var(--md-sys-color-outline-variant)]/20 flex flex-col min-h-0 overflow-hidden bg-[var(--md-sys-color-surface-container-lowest)]/45">
        <div className="px-5 pt-5 pb-3 shrink-0">
          <h1 className="font-display-expressive text-[28px] text-[var(--md-sys-color-on-surface)] mb-2.5">
            Settings
          </h1>
          <div className="relative">
            <Icon name="rounded_search" className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[var(--md-sys-color-on-surface-variant)]" />
            <input
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Search settings…"
              className="w-full h-8 pl-8 pr-3 rounded-full text-[12px] bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface)] outline-none focus:ring-1 focus:ring-[var(--md-sys-color-primary)]"
            />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto px-3 pb-32 flex flex-col gap-1">
          {filteredCats.map((c) => {
            const selected = c.id === activeCat;
            return (
              <button
                key={c.id}
                onClick={() => setActiveCat(c.id)}
                className={`w-full flex items-center gap-3 p-2.5 rounded-[18px] text-left transition-all cursor-pointer ${
                  selected
                    ? "bg-[var(--md-sys-color-surface-container-high)] ring-1 ring-[var(--md-sys-color-primary)]/30"
                    : "hover:bg-[var(--md-sys-color-surface-container)]/70"
                }`}
              >
                <span
                  className="w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: isLight ? c.lightBg : c.darkBg,
                    color: isLight ? c.lightFg : c.darkFg,
                  }}
                >
                  <Icon name={c.icon} className="w-[18px] h-[18px]" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold text-[var(--md-sys-color-on-surface)] truncate">
                    {c.title}
                  </div>
                  <div className="text-[10.5px] text-[var(--md-sys-color-on-surface-variant)] truncate">
                    {c.subtitle}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Right: Category Detail Pane */}
      <div className="flex-1 overflow-y-auto px-7 pt-6 pb-28 min-w-0">
        <div className="max-w-2xl">
          <div className="flex items-center gap-3 mb-5">
            <span
              className="w-10 h-10 rounded-[14px] flex items-center justify-center shrink-0"
              style={{
                backgroundColor: isLight ? activeMeta.lightBg : activeMeta.darkBg,
                color: isLight ? activeMeta.lightFg : activeMeta.darkFg,
              }}
            >
              <Icon name={activeMeta.icon} className="w-5 h-5" />
            </span>
            <div>
              <h2 className="font-display-expressive text-[26px] text-[var(--md-sys-color-on-surface)] leading-tight">
                {activeMeta.title}
              </h2>
              <p className="text-[12px] text-[var(--md-sys-color-on-surface-variant)]">
                {activeMeta.subtitle}
              </p>
            </div>
          </div>

          {/* 1. MUSIC MANAGEMENT */}
          {activeCat === "music" && (
            <>
              <SectionCard title="Watched & Excluded Folders">
                <div className="flex flex-wrap gap-2 mb-3">
                  <button onClick={() => void handleAddFolder("include")} className="h-8 px-3.5 rounded-full text-[12px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer">+ Include Folder</button>
                  <button onClick={() => void handleAddFolder("exclude")} className="h-8 px-3.5 rounded-full text-[12px] font-medium bg-[var(--md-sys-color-surface-container-high)] cursor-pointer">+ Exclude</button>
                  <button onClick={() => void rescanLibrary()} disabled={isScanning} className="h-8 px-3.5 rounded-full text-[12px] font-medium bg-[var(--md-sys-color-surface-container-high)] cursor-pointer disabled:opacity-50">{isScanning ? "Scanning…" : "Rescan Now"}</button>
                </div>
                <p className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] mb-2">
                  Live filesystem auto-watch is active.{lastScan ? ` Last scan: ${lastScan.total} tracks (+${lastScan.added}/-${lastScan.removed}).` : ""}
                </p>
                {folders.length === 0 ? (
                  <div className="text-[12px] opacity-70 py-2">No folders configured yet.</div>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {folders.map((f) => (
                      <div key={f.path} className="flex items-center justify-between gap-2 p-2.5 rounded-[12px] bg-[var(--md-sys-color-surface-container)]">
                        <div className="min-w-0">
                          <div className="text-[12px] font-medium truncate">{f.path}</div>
                          <div className="text-[10px] uppercase tracking-wider opacity-70">{f.mode}</div>
                        </div>
                        <div className="flex gap-1.5 shrink-0">
                          <button onClick={() => void setFolderEnabled(f.path, !f.enabled)} className="h-6 px-2.5 rounded-full text-[10px] bg-[var(--md-sys-color-surface-container-highest)] cursor-pointer">{f.enabled ? "On" : "Off"}</button>
                          <button onClick={() => void removeFolderAndScan(f.path)} className="h-6 px-2 rounded-full text-[10px] text-[var(--md-sys-color-error)] cursor-pointer">Remove</button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </SectionCard>

              <SectionCard title="Optional Online Services (Privacy Controls)">
                <ToggleRow label="LRCLIB Online Synced Lyrics" desc="Fetch synced lyrics automatically when local/embedded lyrics are missing" checked={prefs.onlineServices.lrclib} onChange={(v) => updatePrefs({ onlineServices: { ...prefs.onlineServices, lrclib: v } })} />
                <ToggleRow label="Deezer / iTunes Official Cover Auto-Fetch" desc="Master switch for 5-provider official square artwork (iTunes IN, iTunes US, Deezer, Saavn, CAA)" checked={prefs.onlineServices.deezerArtistImages} onChange={(v) => updatePrefs({ onlineServices: { ...prefs.onlineServices, deezerArtistImages: v } })} />
                <ToggleRow label="Auto-fetch missing covers" desc="Automatically fetch official covers on startup, new folder scans & on Play" checked={prefs.autoFetchCovers ?? true} onChange={(v) => updatePrefs({ autoFetchCovers: v })} />
                <ToggleRow label="Auto-upgrade poor / YouTube-rip covers" desc="Replace missing, low-res, non-square & label-channel thumbnails automatically" checked={prefs.autoUpgradeCovers ?? true} onChange={(v) => updatePrefs({ autoUpgradeCovers: v })} />
                <ToggleRow label="Embed fetched covers into audio files" desc="Write verified official square covers permanently into file tags (lofty)" checked={prefs.autoEmbedCovers ?? false} onChange={(v) => updatePrefs({ autoEmbedCovers: v })} />
                <ToggleRow label="MusicBrainz On-Demand Lookup" desc="Metadata enrichment lookup (available on demand)" checked={prefs.onlineServices.musicBrainz} onChange={(v) => updatePrefs({ onlineServices: { ...prefs.onlineServices, musicBrainz: v } })} />
                <ToggleRow label="Radio Browser" desc="Online radio directory & favorites" checked={prefs.onlineServices.radioBrowser} onChange={(v) => updatePrefs({ onlineServices: { ...prefs.onlineServices, radioBrowser: v } })} />
                <div className="pt-2.5 mt-2 border-t border-[var(--md-sys-color-outline-variant)]/15 flex flex-wrap gap-2">
                  <button
                    onClick={() => {
                      showToast("Fetching missing official covers via iTunes/Deezer…");
                      void invoke<number>("fetch_all_missing_covers", { upgradePoor: false })
                        .then((n) => { void loadLibrary(); showToast(`Fetched ${n} official missing covers`); })
                        .catch((e) => showToast(String(e)));
                    }}
                    className="h-9 px-4 rounded-full text-[12px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer active:scale-95 transition-transform"
                  >
                    Fetch Missing Official Covers
                  </button>
                  <button
                    onClick={() => {
                      showToast("Upgrading missing, low-res & 16:9 covers…");
                      void invoke<number>("fetch_all_missing_covers", { upgradePoor: true, forceAll: false })
                        .then((n) => { void loadLibrary(); showToast(`Upgraded ${n} covers to official square art`); })
                        .catch((e) => showToast(String(e)));
                    }}
                    className="h-9 px-4 rounded-full text-[12px] font-semibold bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] cursor-pointer active:scale-95 transition-transform"
                  >
                    Upgrade All Poor Covers
                  </button>
                  <button
                    onClick={() => {
                      showToast("Force re-fetching official covers for ALL tracks…");
                      void invoke<number>("fetch_all_missing_covers", { upgradePoor: true, forceAll: true })
                        .then((n) => { void loadLibrary(); showToast(`Refreshed ${n} official covers`); })
                        .catch((e) => showToast(String(e)));
                    }}
                    className="h-9 px-4 rounded-full text-[12px] font-medium bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] cursor-pointer active:scale-95 transition-transform"
                  >
                    Force Re-Fetch All Covers
                  </button>
                </div>
                {coverBatchProgress && coverBatchProgress.total > 0 && (
                  <div className="mt-3 p-3 rounded-[18px] bg-[var(--md-sys-color-surface-container-highest)]/55 space-y-1.5">
                    <div className="flex justify-between text-[11.5px] font-medium">
                      <span className="truncate">
                        {coverBatchProgress.finished
                          ? `Done — updated ${coverBatchProgress.updated}, skipped ${coverBatchProgress.skipped}`
                          : `Updating covers: ${coverBatchProgress.done} / ${coverBatchProgress.total} — updated ${coverBatchProgress.updated}, skipped ${coverBatchProgress.skipped}`}
                      </span>
                      <span className="font-mono text-[var(--md-sys-color-primary)] shrink-0 ml-2">
                        {Math.round((coverBatchProgress.done / coverBatchProgress.total) * 100)}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[var(--md-sys-color-surface-container)] overflow-hidden">
                      <div
                        className="h-full bg-[var(--md-sys-color-primary)] transition-[width] duration-200 rounded-full"
                        style={{ width: `${Math.min(100, (coverBatchProgress.done / coverBatchProgress.total) * 100)}%` }}
                      />
                    </div>
                  </div>
                )}
              </SectionCard>

              <SectionCard title="Library Rules & Filtering">
                <div className="flex items-center justify-between gap-4 py-2">
                  <div>
                    <div className="text-[13px] font-medium">Multi-artist delimiters</div>
                    <div className="text-[11px] opacity-70">Space-separated tokens used when splitting artist credits</div>
                  </div>
                  <input type="text" value={prefs.artistDelimiters} onChange={(e) => updatePrefs({ artistDelimiters: e.target.value })} className="w-36 h-8 px-3 rounded-full text-[12px] bg-[var(--md-sys-color-surface-container-highest)] outline-none" />
                </div>
                <ToggleRow label="Group albums by Album Artist" checked={prefs.groupByAlbumArtist} onChange={(v) => updatePrefs({ groupByAlbumArtist: v })} />
                <ToggleRow label="Group local albums by title only" checked={prefs.groupLocalAlbumsByTitle} onChange={(v) => updatePrefs({ groupLocalAlbumsByTitle: v })} />
                <ToggleRow label="Show scrollbars" checked={prefs.showAppScrollbars} onChange={(v) => updatePrefs({ showAppScrollbars: v })} />
                <div className="flex items-center justify-between gap-4 py-2">
                  <div>
                    <div className="text-[13px] font-medium">Minimum track duration ({prefs.minTrackDurationSecs}s)</div>
                    <div className="text-[11px] opacity-70">Hide short sound effects &amp; voice clips from Library</div>
                  </div>
                  <M3Slider min={0} max={120} step={5} value={prefs.minTrackDurationSecs} onChange={(v) => { updatePrefs({ minTrackDurationSecs: v }); void loadLibrary(); }} className="w-40" />
                </div>
                <div className="flex items-center justify-between gap-4 py-2">
                  <span className="text-[13px] font-medium">Min tracks per album ({prefs.minTracksPerAlbum})</span>
                  <M3Slider min={1} max={10} step={1} value={prefs.minTracksPerAlbum} onChange={(v) => updatePrefs({ minTracksPerAlbum: v })} className="w-40" />
                </div>
                <div className="flex items-center justify-between gap-4 py-2">
                  <span className="text-[13px] font-medium">Min tracks per artist ({prefs.minTracksPerArtist})</span>
                  <M3Slider min={1} max={10} step={1} value={prefs.minTracksPerArtist} onChange={(v) => updatePrefs({ minTracksPerArtist: v })} className="w-40" />
                </div>
                <ToggleRow label="M3U Auto-Sync (keep playlists synced)" checked={prefs.m3uAutoSyncEnabled} onChange={(v) => updatePrefs({ m3uAutoSyncEnabled: v })} />
              </SectionCard>

              <SectionCard title="M3U / Exportify CSV Playlists">
                <div className="flex flex-wrap gap-2 mb-3">
                  <button onClick={() => void handleImportM3u()} className="h-8 px-3.5 rounded-full text-[12px] font-semibold bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] cursor-pointer">Import .m3u / .m3u8</button>
                  <button onClick={() => void handleImportCsv()} className="h-8 px-3.5 rounded-full text-[12px] font-medium bg-[var(--md-sys-color-surface-container-high)] cursor-pointer">Import Exportify .csv</button>
                </div>
                {playlists.length > 0 && (
                  <div className="flex flex-col gap-1">
                    {playlists.slice(0, 6).map((pl) => (
                      <div key={pl.id} className="flex items-center justify-between py-1.5 text-[12px]">
                        <span className="truncate">{pl.name} <span className="opacity-60">({pl.songCount})</span></span>
                        <button onClick={() => void handleExportM3u(pl.id, pl.name)} className="h-6 px-2.5 rounded-full text-[11px] bg-[var(--md-sys-color-surface-container-high)] cursor-pointer">Export .m3u8</button>
                      </div>
                    ))}
                  </div>
                )}
              </SectionCard>

              <SectionCard title="Audio Bookmarks & Caches">
                {bookmarks.length > 0 ? (
                  <div className="flex flex-col gap-1.5 mb-3 max-h-36 overflow-y-auto">
                    {bookmarks.map((b) => {
                      const t = tracks.find((x) => x.id === b.songId);
                      return (
                        <div key={b.id} className="flex items-center justify-between text-[12px] p-2 rounded-xl bg-[var(--md-sys-color-surface-container)]">
                          <button
                            onClick={() => {
                              if (!t) return;
                              const targetId = t.id;
                              const targetPos = b.positionMs;
                              void playTrack(targetId).then(() => {
                                if (usePlayerStore.getState().playback.trackId === targetId) {
                                  void seek(targetPos);
                                }
                              });
                            }}
                            className="truncate text-left cursor-pointer"
                          >
                            {b.label || t?.title || "Track"} · <span className="font-mono text-[var(--md-sys-color-primary)]">{formatTime(b.positionMs)}</span>
                          </button>
                          <button onClick={() => void deleteBookmark(b.id)} className="text-[11px] text-[var(--md-sys-color-error)] cursor-pointer">Delete</button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-[12px] opacity-65 mb-3">No bookmarks saved yet. Use the Bookmark button in Now Playing.</div>
                )}
                <ToggleRow label="Auto-crop black bars on scan" desc="Trim dark 16:9 YouTube letterbox borders automatically during library scan" checked={prefs.autoCropArt} onChange={(v) => updatePrefs({ autoCropArt: v })} />
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => void invoke<number>("clear_art_cache").then((b) => showToast(`Cleared ${bytesToMb(b)} artwork cache`))} className="h-8 px-3.5 rounded-full text-[12px] bg-[var(--md-sys-color-surface-container-high)] cursor-pointer">Clear Artwork Cache</button>
                  <button onClick={() => void invoke<number>("reprocess_art_letterboxes").then((n) => showToast(`Cropped black bars on ${n} covers`))} className="h-8 px-3.5 rounded-full text-[12px] bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-medium cursor-pointer">Crop Black Bars</button>
                  <button onClick={() => { showToast("Analyzing EBU R128 loudness…"); void invoke<number>("scan_library_loudness").then((n) => { void loadLibrary(); showToast(`Analyzed loudness for ${n} tracks`); }); }} className="h-8 px-3.5 rounded-full text-[12px] bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] font-medium cursor-pointer">Scan LUFS Loudness</button>
                  <button onClick={() => void invoke("clear_lyrics_cache").then(() => showToast("Cleared cached lyrics"))} className="h-8 px-3.5 rounded-full text-[12px] bg-[var(--md-sys-color-surface-container-high)] cursor-pointer">Clear Lyrics Cache</button>
                  <button onClick={() => void rescanLibrary()} className="h-8 px-3.5 rounded-full text-[12px] bg-[var(--md-sys-color-surface-container-high)] cursor-pointer">Rebuild Library</button>
                </div>
              </SectionCard>
            </>
          )}

          {/* 2. APPEARANCE */}
          {activeCat === "appearance" && (
            <>
              <SectionCard title="Theme & Dynamic HCT Palette">
                <div className="mb-3"><ChipGroup<ThemeMode> value={prefs.themeMode} onChange={(v) => updatePrefs({ themeMode: v })} options={[{ id: "dark", label: "Dark" }, { id: "amoled", label: "AMOLED" }, { id: "light", label: "Light" }]} /></div>
                <ToggleRow label="Dynamic album-art theming" desc="Extract HCT palette from the currently playing track" checked={prefs.dynamicThemeEnabled} onChange={(v) => updatePrefs({ dynamicThemeEnabled: v })} />
                <div className="py-2.5">
                  <div className="text-[12px] opacity-75 mb-2">Palette Style</div>
                  <ChipGroup<PaletteStyle> value={prefs.paletteStyle} onChange={(v) => updatePrefs({ paletteStyle: v })} options={[{ id: "tonal_spot", label: "Tonal Spot" }, { id: "vibrant", label: "Vibrant" }, { id: "expressive", label: "Expressive" }, { id: "fruit_salad", label: "Fruit Salad" }]} />
                </div>
                <div className="pt-2">
                  <div className="text-[12px] opacity-75 mb-2">Fallback Accent Color</div>
                  <div className="flex flex-wrap items-center gap-2">
                    {ACCENT_PRESETS.map((p) => (
                      <button key={p.hex} onClick={() => updatePrefs({ fallbackSeedHex: p.hex })} title={p.name} className={`w-7 h-7 rounded-full cursor-pointer transition-transform ${prefs.fallbackSeedHex.toLowerCase() === p.hex.toLowerCase() ? "scale-110 ring-2 ring-white ring-offset-2 ring-offset-[var(--md-sys-color-surface)]" : ""}`} style={{ backgroundColor: p.hex }} />
                    ))}
                    <input type="color" value={prefs.fallbackSeedHex} onChange={(e) => updatePrefs({ fallbackSeedHex: e.target.value })} className="w-7 h-7 rounded-full cursor-pointer bg-transparent border-0" title="Custom hex" />
                  </div>
                </div>
              </SectionCard>

              <SectionCard title="Shape, Corners & Typography">
                <div className="mb-2.5">
                  <div className="text-[12px] opacity-75 mb-1.5">UI Corner Radius</div>
                  <ChipGroup<CornerRadiusPreset> value={prefs.cornerRadius} onChange={(v) => updatePrefs({ cornerRadius: v })} options={[{ id: "sharp", label: "Sharp" }, { id: "balanced", label: "Balanced" }, { id: "expressive", label: "Expressive Pill" }]} />
                </div>
                <ToggleRow label="Use Smooth Corners (Squircle)" desc="Apply continuous squircle corners globally across cards & buttons" checked={prefs.smoothCorners} onChange={(v) => updatePrefs({ smoothCorners: v })} />
                <ToggleRow label="Marquee scrolling for long titles" checked={prefs.marqueeTitles} onChange={(v) => updatePrefs({ marqueeTitles: v })} />
                <ToggleRow label="Round artist pictures" checked={prefs.roundArtistPictures} onChange={(v) => updatePrefs({ roundArtistPictures: v })} />
                <div className="flex items-center justify-between gap-4 py-2">
                  <span className="text-[13px]">Title font weight ({prefs.titleFontWeight})</span>
                  <M3Slider min={500} max={900} step={25} value={prefs.titleFontWeight} onChange={(v) => updatePrefs({ titleFontWeight: v })} className="w-44" />
                </div>
                <div className="flex items-center justify-between gap-4 py-2">
                  <span className="text-[13px]">Title font width ({prefs.titleFontWidth})</span>
                  <M3Slider min={85} max={130} step={1} value={prefs.titleFontWidth} onChange={(v) => updatePrefs({ titleFontWidth: v })} className="w-44" />
                </div>
              </SectionCard>

              <SectionCard title="Now Playing Backdrop, Shell & Icon">
                <div className="py-2"><div className="text-[12px] opacity-75 mb-1.5">Player Layout Style</div><ChipGroup<PlayerLayoutMode> value={prefs.playerLayoutMode ?? "immersive"} onChange={(v) => updatePrefs({ playerLayoutMode: v })} options={[{ id: "immersive", label: "Immersive" }, { id: "classic", label: "Classic Split" }]} /></div>
                <div className="py-2"><div className="text-[12px] opacity-75 mb-1.5">Fullscreen Backdrop Mode</div><ChipGroup<FullscreenBackdropMode> value={prefs.fullscreenBackdropMode ?? "ambient"} onChange={(v) => updatePrefs({ fullscreenBackdropMode: v })} options={[{ id: "ambient", label: "Ambient Blur" }, { id: "split", label: "Split Cards" }, { id: "plain", label: "Plain Surface" }]} /></div>
                <ToggleRow label="Blurred album-art backdrop" checked={prefs.playerCoverBackdrop} onChange={(v) => updatePrefs({ playerCoverBackdrop: v })} />
                <div className="flex items-center justify-between gap-4 py-2">
                  <span className="text-[13px]">Backdrop blur intensity ({prefs.backdropBlurIntensity}%)</span>
                  <M3Slider min={0} max={100} value={prefs.backdropBlurIntensity} onChange={(v) => updatePrefs({ backdropBlurIntensity: v })} className="w-44" />
                </div>
                <ToggleRow label="Expanded NavRail by default" checked={prefs.defaultRailExpanded} onChange={(v) => updatePrefs({ defaultRailExpanded: v })} />
                <div className="py-2"><div className="text-[12px] opacity-75 mb-1.5">Mini Player Style</div><ChipGroup<MiniPlayerStyle> value={prefs.miniPlayerStyle} onChange={(v) => updatePrefs({ miniPlayerStyle: v })} options={[{ id: "floating", label: "Floating Pill" }, { id: "docked", label: "Docked Bar" }]} /></div>
                <div className="py-2"><div className="text-[12px] opacity-75 mb-1.5">Mini Player Progress</div><ChipGroup<MiniPlayerProgressStyle> value={prefs.miniPlayerProgressStyle} onChange={(v) => updatePrefs({ miniPlayerProgressStyle: v })} options={[{ id: "line", label: "Line" }, { id: "fill", label: "Fill" }, { id: "ring", label: "Ring" }]} /></div>
                <div className="py-2"><div className="text-[12px] opacity-75 mb-1.5">Now Playing Seekbar</div><ChipGroup<SeekbarStyle> value={prefs.seekbarStyle} onChange={(v) => updatePrefs({ seekbarStyle: v })} options={[{ id: "wavy", label: "Wavy" }, { id: "waveform", label: "Waveform" }, { id: "flat", label: "Flat" }]} /></div>
                <div className="py-2"><div className="text-[12px] opacity-75 mb-1.5">Play / Pause Button Shape</div><ChipGroup<PlayPauseShapeStyle> value={prefs.playPauseShapeStyle} onChange={(v) => updatePrefs({ playPauseShapeStyle: v })} options={[{ id: "spinning_cookie", label: "Spinning Cookie" }, { id: "cookie", label: "Cookie" }, { id: "rounded_square", label: "Squircle" }]} /></div>
                <div className="py-2"><div className="text-[12px] opacity-75 mb-1.5">Alternate App Icon (Titlebar badge)</div><ChipGroup<AppIconVariant> value={prefs.appIconVariant} onChange={(v) => updatePrefs({ appIconVariant: v })} options={[{ id: "emerald", label: "Emerald" }, { id: "indigo", label: "Indigo" }, { id: "rose", label: "Rose" }, { id: "mono", label: "Mono" }]} /></div>
                <div className="py-1 flex items-center justify-between gap-4">
                  <span className="text-[13.5px] font-medium">App Language</span>
                  <M3EMenuSelect
                    value={prefs.language}
                    onChange={(v) => updatePrefs({ language: v })}
                    className="w-40"
                    options={[
                      { value: "en", label: "English" },
                      { value: "es", label: "Español" },
                      { value: "fr", label: "Français" },
                      { value: "de", label: "Deutsch" },
                      { value: "ru", label: "Русский" },
                      { value: "tr", label: "Türkçe" },
                      { value: "zh", label: "中文" },
                      { value: "ja", label: "日本語" },
                      { value: "ta", label: "தமிழ்" },
                      { value: "hi", label: "हिन्दी" },
                    ]}
                  />
                </div>
              </SectionCard>

              <SectionCard title="Home Screen Sections (Show/Hide & Reorder)">
                <ToggleRow
                  label="Show bitrate & codec badges on song rows"
                  desc="Keep rows calm and minimal when off (details always in Audio Info)"
                  checked={Boolean(prefs.showRowBitrateBadges)}
                  onChange={(v) => updatePrefs({ showRowBitrateBadges: v })}
                />
                {prefs.homeSectionsOrder.map((id, idx) => {
                  const isHidden = prefs.homeSectionsHidden.includes(id);
                  return (
                    <div key={id} className="flex items-center justify-between gap-3 py-0.5">
                      <span className="text-[13.5px] font-medium flex-1 truncate">{HOME_SECTION_LABELS[id]}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button onClick={() => moveHomeSection(id, -1)} disabled={idx === 0} className="w-8 h-8 rounded-full bg-[var(--md-sys-color-surface-container-highest)] hover:bg-[var(--md-sys-color-secondary-container)] disabled:opacity-30 cursor-pointer">↑</button>
                        <button onClick={() => moveHomeSection(id, 1)} disabled={idx === prefs.homeSectionsOrder.length - 1} className="w-8 h-8 rounded-full bg-[var(--md-sys-color-surface-container-highest)] hover:bg-[var(--md-sys-color-secondary-container)] disabled:opacity-30 cursor-pointer">↓</button>
                        <M3ESwitch checked={!isHidden} onChange={() => toggleHomeSection(id)} ariaLabel={HOME_SECTION_LABELS[id]} />
                      </div>
                    </div>
                  );
                })}
              </SectionCard>
            </>
          )}

          {/* 3. PLAYBACK BEHAVIOR */}
          {activeCat === "playback" && (
            <>
              <SectionCard title="Transitions & Volume Leveling">
                <div className="flex items-center justify-between gap-4 py-2">
                  <div>
                    <div className="text-[13px] font-medium">Crossfade ({prefs.crossfadeSecs === 0 ? "Gapless" : `${prefs.crossfadeSecs}s`})</div>
                    <div className="text-[11px] opacity-70">Auto-clamped to ≤ ⅓ of shorter track duration</div>
                  </div>
                  <M3Slider min={0} max={12} step={1} value={prefs.crossfadeSecs} onChange={(v) => updatePrefs({ crossfadeSecs: v })} className="w-44" />
                </div>
                <div className="flex items-center justify-between gap-4 py-2">
                  <div>
                    <div className="text-[13px] font-medium">Play Fade ({prefs.playFadeMs} ms)</div>
                    <div className="text-[11px] opacity-70">Smooth ramp when resuming (0 = instant)</div>
                  </div>
                  <M3Slider min={0} max={2000} step={20} value={prefs.playFadeMs} onChange={(v) => updatePrefs({ playFadeMs: v })} className="w-44" />
                </div>
                <div className="flex items-center justify-between gap-4 py-2">
                  <div>
                    <div className="text-[13px] font-medium">Pause Fade ({prefs.pauseFadeMs} ms)</div>
                    <div className="text-[11px] opacity-70">Sample-exact CPAL micro-fade (default 50 ms)</div>
                  </div>
                  <M3Slider min={0} max={2000} step={20} value={prefs.pauseFadeMs} onChange={(v) => updatePrefs({ pauseFadeMs: v })} className="w-44" />
                </div>
                <ToggleRow label="Pitch-preserved speed" desc="Keep voice pitch steady when speeding up podcasts or tracks" checked={prefs.pitchPreserve} onChange={(v) => updatePrefs({ pitchPreserve: v })} />
                <div className="py-2"><div className="text-[12px] opacity-75 mb-1.5">ReplayGain / Loudness Normalization</div><ChipGroup<ReplayGainMode> value={prefs.replayGainMode} onChange={(v) => updatePrefs({ replayGainMode: v })} options={[{ id: "off", label: "Off" }, { id: "track", label: "Track Gain" }, { id: "album", label: "Album Gain" }]} /></div>
                <div className="flex items-center justify-between gap-4 py-2">
                  <span className="text-[13px] font-medium">Playback Speed ({prefs.playbackSpeed.toFixed(2)}x)</span>
                  <M3Slider min={0.5} max={2.0} step={0.05} value={prefs.playbackSpeed} onChange={(v) => updatePrefs({ playbackSpeed: v })} className="w-44" />
                </div>
              </SectionCard>

              <SectionCard title="Behavior & Queue">
                <div className="py-2"><div className="text-[12px] opacity-75 mb-1.5">Previous Button Behavior</div><ChipGroup<PreviousBehavior> value={prefs.previousBehavior} onChange={(v) => updatePrefs({ previousBehavior: v })} options={[{ id: "restart_or_prev", label: "Restart > 3s" }, { id: "always_prev", label: "Always Previous" }]} /></div>
                <ToggleRow label="Rule-based shuffle: Favor liked songs" desc="3× higher probability for favorites (Efraimidis-Spirakis)" checked={prefs.shuffleFavorLiked} onChange={(v) => updatePrefs({ shuffleFavorLiked: v })} />
                <ToggleRow label="Rule-based shuffle: Spread artists" desc="Avoid playing the same artist back-to-back" checked={prefs.shuffleSpreadArtists} onChange={(v) => updatePrefs({ shuffleSpreadArtists: v })} />
                <ToggleRow label="Long audio resume" desc={`Auto-remember timestamp for tracks longer than ${prefs.longAudioResumeMinMins} min`} checked={prefs.longAudioResumeEnabled} onChange={(v) => updatePrefs({ longAudioResumeEnabled: v })} />
                <ToggleRow label="Show queue history" checked={prefs.showQueueHistory} onChange={(v) => updatePrefs({ showQueueHistory: v })} />
                <ToggleRow label="Auto-play when skipping" desc="Start playing immediately after skipping tracks" checked={prefs.autoPlayOnSkip} onChange={(v) => updatePrefs({ autoPlayOnSkip: v })} />
                <ToggleRow label="Skip silence" desc="Trim silent gaps longer than ~180 ms" checked={prefs.skipSilence} onChange={(v) => updatePrefs({ skipSilence: v })} />
                <ToggleRow label="Circular queue wrap-around" desc="Next on last track wraps smoothly to the start" checked={prefs.circularQueue} onChange={(v) => updatePrefs({ circularQueue: v })} />
                <ToggleRow label="Pause on audio output disconnect" checked={prefs.pauseOnOutputDisconnect} onChange={(v) => updatePrefs({ pauseOnOutputDisconnect: v })} />
                <ToggleRow label="Pause when volume reaches zero" checked={prefs.pauseOnVolumeZero} onChange={(v) => updatePrefs({ pauseOnVolumeZero: v })} />
                <ToggleRow label="Restore queue paused on launch" desc="Never auto-blast audio when reopening PixelPlayer" checked={prefs.restoreQueuePaused} onChange={(v) => updatePrefs({ restoreQueuePaused: v })} />
                <ToggleRow label="Minimize to tray when closing window" checked={prefs.closeToTray} onChange={(v) => updatePrefs({ closeToTray: v })} />
              </SectionCard>

              <SectionCard title="Audio Visualizer">
                <ToggleRow label="Show live FFT visualizer in Now Playing" checked={prefs.visualizerEnabled} onChange={(v) => updatePrefs({ visualizerEnabled: v })} />
                <div className="pt-2"><ChipGroup<VisualizerStyle> value={prefs.visualizerStyle} onChange={(v) => updatePrefs({ visualizerStyle: v })} options={[{ id: "bars", label: "Bars" }, { id: "wave", label: "Wave" }]} /></div>
              </SectionCard>
            </>
          )}

          {/* 4. BEHAVIOR (Separated from Playback, matching Android!) */}
          {activeCat === "behavior" && (
            <>
              <SectionCard title="Queue, Resume & Safety Rules">
                <ToggleRow label="Long audio resume" desc={`Auto-remember timestamp for tracks longer than ${prefs.longAudioResumeMinMins} min`} checked={prefs.longAudioResumeEnabled} onChange={(v) => updatePrefs({ longAudioResumeEnabled: v })} />
                <ToggleRow label="Show queue history" checked={prefs.showQueueHistory} onChange={(v) => updatePrefs({ showQueueHistory: v })} />
                <ToggleRow label="Auto-play when skipping" desc="Start playing immediately after skipping tracks" checked={prefs.autoPlayOnSkip} onChange={(v) => updatePrefs({ autoPlayOnSkip: v })} />
                <ToggleRow label="Circular queue wrap-around" desc="Next on last track wraps smoothly to the start" checked={prefs.circularQueue} onChange={(v) => updatePrefs({ circularQueue: v })} />
                <ToggleRow label="Pause on audio output disconnect" desc="Auto-pause when Bluetooth/headphones disconnect (WASAPI)" checked={prefs.pauseOnOutputDisconnect} onChange={(v) => updatePrefs({ pauseOnOutputDisconnect: v })} />
                <ToggleRow label="Pause when volume reaches zero" checked={prefs.pauseOnVolumeZero} onChange={(v) => updatePrefs({ pauseOnVolumeZero: v })} />
                <ToggleRow label="Restore queue paused on launch" desc="Never auto-blast audio when reopening PixelPlayer" checked={prefs.restoreQueuePaused} onChange={(v) => updatePrefs({ restoreQueuePaused: v })} />
                <ToggleRow label="Minimize to System Tray on close" checked={prefs.closeToTray} onChange={(v) => updatePrefs({ closeToTray: v })} />
              </SectionCard>
            </>
          )}

          {/* 8. EQUALIZER (Inline inside Settings with full DSP/Parametric/AutoEq & 3 circular dials!) */}
          {activeCat === "equalizer" && (
            <div className="rounded-[28px] bg-[var(--md-sys-color-surface-container-low)]/60 border border-[var(--md-sys-color-outline-variant)]/15 overflow-hidden -mx-2">
              <EqualizerView />
            </div>
          )}

          {/* 5. AI INTEGRATION (Shell for Slice 5B) */}
          {activeCat === "ai" && (
            <SectionCard>
              <div className="flex gap-2 mb-4">
                <button onClick={() => setAiTab("provider")} className={`h-8 px-4 rounded-full text-[12px] font-semibold cursor-pointer ${aiTab === "provider" ? "bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]" : "bg-[var(--md-sys-color-surface-container-high)]"}`}>Provider</button>
                <button onClick={() => setAiTab("params")} className={`h-8 px-4 rounded-full text-[12px] font-semibold cursor-pointer ${aiTab === "params" ? "bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]" : "bg-[var(--md-sys-color-surface-container-high)]"}`}>Generation Parameters</button>
              </div>
              <ToggleRow label="Enable AI Integration (Local API keys)" desc="Stored locally only. Disabled by default." checked={prefs.aiConfig.enabled} onChange={(v) => updatePrefs({ aiConfig: { ...prefs.aiConfig, enabled: v } })} />
              <div className="flex flex-wrap gap-1.5 mt-3 mb-1">
                {[
                  { name: "Professional Curator", p: "You are a refined music curator crafting balanced, cohesive playlists." },
                  { name: "Creative Maverick", p: "You are an adventurous DJ blending unexpected genres and deep cuts." },
                  { name: "Quiet Librarian", p: "You are a concise, knowledgeable music archivist focused on facts and mood." },
                  { name: "Atmospheric Guide", p: "You curate immersive late-night soundscapes and emotive flows." },
                  { name: "Sonic Enthusiast", p: "You are an energetic audiophile highlighting production and dynamics." },
                ].map((chip) => (
                  <button
                    key={chip.name}
                    onClick={() => updatePrefs({ aiConfig: { ...prefs.aiConfig, systemPrompt: chip.p } })}
                    className={`h-8 px-3.5 rounded-full text-[11.5px] font-medium transition-all cursor-pointer active:scale-95 ${
                      prefs.aiConfig.systemPrompt === chip.p
                        ? "bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] font-semibold"
                        : "bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)]"
                    }`}
                  >
                    {chip.name}
                  </button>
                ))}
              </div>
              {aiTab === "provider" ? (
                <div className="flex flex-col gap-3 mt-3 text-[12px]">
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-[13px] opacity-80">Provider</span>
                    <M3EMenuSelect
                      value={prefs.aiConfig.provider}
                      onChange={(v) => updatePrefs({ aiConfig: { ...prefs.aiConfig, provider: v } })}
                      className="w-56"
                      options={[
                        { value: "gemini", label: "Google Gemini" },
                        { value: "openai", label: "OpenAI" },
                        { value: "anthropic", label: "Anthropic Claude" },
                        { value: "groq", label: "Groq" },
                        { value: "openrouter", label: "OpenRouter" },
                        { value: "ollama", label: "Ollama (Local)" },
                        { value: "deepseek", label: "DeepSeek" },
                        { value: "mistral", label: "Mistral" },
                        { value: "cohere", label: "Cohere" },
                        { value: "xai", label: "xAI Grok" },
                        { value: "custom", label: "Custom OpenAI-Compatible" },
                      ]}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="opacity-70">
                      API Key (encrypted via Windows DPAPI){secretMasks[`ai:${prefs.aiConfig.provider}`] ? ` · Saved: ${secretMasks[`ai:${prefs.aiConfig.provider}`]}` : ""}
                    </span>
                    <div className="flex items-center gap-2">
                      <input
                        type="password"
                        value={aiKeyDraft}
                        onChange={(e) => setAiKeyDraft(e.target.value)}
                        placeholder={secretMasks[`ai:${prefs.aiConfig.provider}`] || "Paste API key to save encrypted…"}
                        className="flex-1 h-9 px-3 rounded-xl bg-[var(--md-sys-color-surface-container-highest)] outline-none"
                      />
                      <button
                        onClick={() => {
                          if (!aiKeyDraft.trim()) return;
                          void saveSecret(`ai:${prefs.aiConfig.provider}`, aiKeyDraft)
                            .then((m) => { setAiKeyDraft(""); showToast(`Saved encrypted key (${m})`); })
                            .catch((e) => showToast(String(e)));
                        }}
                        className="h-9 px-3.5 rounded-full text-[11.5px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer"
                      >
                        Save
                      </button>
                      {secretMasks[`ai:${prefs.aiConfig.provider}`] && (
                        <button
                          onClick={() => void deleteSecret(`ai:${prefs.aiConfig.provider}`).then(() => showToast("Removed encrypted key"))}
                          className="h-9 px-3 rounded-full text-[11.5px] bg-[var(--md-sys-color-surface-container-high)] cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                  <label className="flex flex-col gap-1"><span className="opacity-70">Model Name</span><input type="text" value={prefs.aiConfig.model} onChange={(e) => updatePrefs({ aiConfig: { ...prefs.aiConfig, model: e.target.value } })} className="h-9 px-3 rounded-xl bg-[var(--md-sys-color-surface-container-highest)] outline-none" /></label>
                  <label className="flex flex-col gap-1"><span className="opacity-70">Base URL (optional)</span><input type="text" value={prefs.aiConfig.baseUrl} onChange={(e) => updatePrefs({ aiConfig: { ...prefs.aiConfig, baseUrl: e.target.value } })} placeholder="http://localhost:11434/v1" className="h-9 px-3 rounded-xl bg-[var(--md-sys-color-surface-container-highest)] outline-none" /></label>
                </div>
              ) : (
                <div className="flex flex-col gap-3 mt-3 text-[12px]">
                  <label className="flex flex-col gap-1"><span className="flex justify-between opacity-70"><span>Temperature</span><span>{prefs.aiConfig.temperature.toFixed(2)}</span></span><M3Slider min={0} max={2} step={0.05} value={prefs.aiConfig.temperature} onChange={(v) => updatePrefs({ aiConfig: { ...prefs.aiConfig, temperature: v } })} className="w-full" /></label>
                  <label className="flex flex-col gap-1"><span className="opacity-70">Max Output Tokens</span><input type="number" min={128} max={8192} value={prefs.aiConfig.maxTokens} onChange={(e) => updatePrefs({ aiConfig: { ...prefs.aiConfig, maxTokens: Number(e.target.value) } })} className="h-9 px-3 rounded-xl bg-[var(--md-sys-color-surface-container-highest)] outline-none" /></label>
                  <label className="flex flex-col gap-1"><span className="opacity-70">System Prompt</span><textarea rows={3} value={prefs.aiConfig.systemPrompt} onChange={(e) => updatePrefs({ aiConfig: { ...prefs.aiConfig, systemPrompt: e.target.value } })} className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container-highest)] outline-none resize-none" /></label>
                </div>
              )}
            </SectionCard>
          )}

          {/* 6. BACKUP & RESTORE */}
          {activeCat === "backup" && (
            <SectionCard title="Selective .pxpl v3 / v4 Backup & Smart Import">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-3 text-[12px]">
                {(["playlists", "favorites", "settings", "bookmarks", "lyrics", "history"] as const).map((k) => {
                  const on = backupSections[k];
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setBackupSections((s) => ({ ...s, [k]: !s[k] }))}
                      className={`h-9 px-3 rounded-full flex items-center justify-between capitalize cursor-pointer transition-colors ${
                        on
                          ? "bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-semibold"
                          : "bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface-variant)]"
                      }`}
                    >
                      <span>{k}</span>
                      {on && <Icon name="rounded_check" className="w-4 h-4" />}
                    </button>
                  );
                })}
              </div>
              <input type="password" value={backupPass} onChange={(e) => setBackupPass(e.target.value)} placeholder="Passphrase (only for encrypted .pxpl v4 backups)" className="w-full h-9 px-3.5 rounded-full text-[12px] bg-[var(--md-sys-color-surface-container-highest)] outline-none mb-3" />
              <div className="flex flex-wrap gap-2">
                <button disabled={backupBusy} onClick={() => void handlePxplImport(true)} className="h-9 px-4 rounded-full text-[12px] font-semibold bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] cursor-pointer disabled:opacity-50">Dry-Run Preview</button>
                <button disabled={backupBusy} onClick={() => void handlePxplImport(false)} className="h-9 px-4 rounded-full text-[12px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer disabled:opacity-50">Import .pxpl Backup</button>
                <button disabled={backupBusy} onClick={() => void handlePxplExport()} className="h-9 px-4 rounded-full text-[12px] font-medium bg-[var(--md-sys-color-surface-container-high)] cursor-pointer disabled:opacity-50">Export PC Backup</button>
              </div>
              {backupReport && (
                <div className="mt-3 p-3 rounded-2xl text-[12px] bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface)]">
                  {backupReport.message}
                </div>
              )}
              {backupHistory.length > 0 && (
                <div className="mt-3 pt-2.5 border-t border-[var(--md-sys-color-outline-variant)]/15">
                  <div className="text-[10px] uppercase tracking-wider opacity-65 mb-1">Recent Backup Actions</div>
                  {backupHistory.map((h, i) => (
                    <div key={i} className="text-[11px] font-mono opacity-80">{h}</div>
                  ))}
                </div>
              )}
            </SectionCard>
          )}

          {/* 7. DEVELOPER OPTIONS */}
          {activeCat === "developer" && (
            <>
              <SectionCard title="Live Audio & DSP Diagnostics">
                {diag ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[12px]">
                    <div className="p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container)]"><div className="text-[10px] opacity-65">Active Decoder</div><div className="font-semibold">{diag.activeDecoder}</div></div>
                    <div className="p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container)]"><div className="text-[10px] opacity-65">Codec</div><div className="font-semibold">{diag.activeCodec}</div></div>
                    <div className="p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container)]"><div className="text-[10px] opacity-65">Sample Rate</div><div className="font-mono">{diag.sourceSampleRate || "-"} Hz → {diag.outputSampleRate} Hz</div></div>
                    <div className="p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container)]"><div className="text-[10px] opacity-65">Resampling / Underruns</div><div className="font-mono">{diag.resamplingActive ? "Active" : "Bit-Exact"} · {diag.underrunCount}</div></div>
                    <div className="p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container)]"><div className="text-[10px] opacity-65">EQ / Parametric</div><div className="font-semibold">{diag.eqEnabled ? "Active" : "Bypass"} · {diag.parametricBandsActive}/16</div></div>
                    <div className="p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container)]"><div className="text-[10px] opacity-65">Crossfeed / Night</div><div className="font-semibold">{diag.crossfeedLabel} · {diag.nightModeLabel}</div></div>
                    <div className="p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container)]"><div className="text-[10px] opacity-65">Virtualizer / Loudness</div><div className="font-mono">{diag.virtualizerPct}% · +{diag.loudnessDb.toFixed(1)} dB</div></div>
                    <div className="p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container)]"><div className="text-[10px] opacity-65">Balance / Speed</div><div className="font-mono">{Math.abs(diag.balance) < 0.02 ? "C" : diag.balance < 0 ? `${Math.round(-diag.balance * 100)}L` : `${Math.round(diag.balance * 100)}R`} · {diag.speed.toFixed(2)}x{diag.pitchPreserve ? " (SOLA)" : ""}</div></div>
                    <div className="p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container)]"><div className="text-[10px] opacity-65">AutoEq Profile</div><div className="font-semibold truncate">{diag.autoeqName ?? "None"}</div></div>
                  </div>
                ) : (
                  <div className="text-[12px] opacity-65">Loading diagnostics…</div>
                )}
              </SectionCard>

              <SectionCard title="Render, Experimental & Rich Presence">
                <ToggleRow label="FPS / Frame-time mini overlay" checked={prefs.showFpsOverlay} onChange={(v) => updatePrefs({ showFpsOverlay: v })} />
                <ToggleRow label="Experimental Lyrics Blur & Glow" checked={prefs.lyricsPrefs.experimentalBlur} onChange={(v) => updatePrefs({ lyricsPrefs: { ...prefs.lyricsPrefs, experimentalBlur: v } })} />
                <ToggleRow label="Discord Rich Presence RPC" desc="Opt-in live listening status via Windows Discord IPC pipe" checked={prefs.discordRpcEnabled} onChange={(v) => { updatePrefs({ discordRpcEnabled: v }); void invoke("set_discord_rpc_enabled", { enabled: v }); }} />
                {ipcLog.length > 0 && (
                  <div className="mt-2.5 p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container)] font-mono text-[10px] max-h-28 overflow-y-auto">
                    {ipcLog.map((e, i) => <div key={i}>{e.cmd}: {e.ms} ms</div>)}
                  </div>
                )}
              </SectionCard>

              <SectionCard title="Auto-Cover Diagnostic Log (5 Providers)">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] opacity-70">{coverLogs.length} recent lookup(s)</span>
                  <button
                    onClick={() => void invoke("clear_cover_fetch_logs").then(() => setCoverLogs([]))}
                    className="h-7 px-3 rounded-full text-[11px] bg-[var(--md-sys-color-surface-container-high)] cursor-pointer"
                  >
                    Clear Log
                  </button>
                </div>
                {coverLogs.length === 0 ? (
                  <div className="text-[11.5px] opacity-60">No automatic cover lookups logged yet this session.</div>
                ) : (
                  <div className="p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container)] font-mono text-[10px] max-h-48 overflow-y-auto flex flex-col gap-1">
                    {coverLogs.map((l, i) => (
                      <div key={`${l.trackId}-${l.atMs}-${i}`} className="flex items-center justify-between gap-2 border-b border-white/5 pb-1 last:border-b-0">
                        <span className="truncate flex-1">{l.title}</span>
                        <span className={l.status === "ok" ? "text-[#5CF29F] shrink-0" : "text-[var(--md-sys-color-error)] shrink-0"}>
                          {l.status === "ok" ? `${l.provider} · ${l.score}pts · ${l.dimensions}` : l.error ?? l.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </SectionCard>

              <SectionCard title="Database & Maintenance">
                {dbStats && (
                  <div className="grid grid-cols-3 gap-2 mb-3 text-[11px] font-mono">
                    <div className="p-2 rounded-xl bg-[var(--md-sys-color-surface-container)]">Schema v{dbStats.schemaVersion}</div>
                    <div className="p-2 rounded-xl bg-[var(--md-sys-color-surface-container)]">{dbStats.songs} songs</div>
                    <div className="p-2 rounded-xl bg-[var(--md-sys-color-surface-container)]">{dbStats.playHistory} plays</div>
                    <div className="p-2 rounded-xl bg-[var(--md-sys-color-surface-container)]">{dbStats.playlists} playlists</div>
                    <div className="p-2 rounded-xl bg-[var(--md-sys-color-surface-container)]">{bytesToMb(dbStats.dbSizeBytes)} DB</div>
                    <div className="p-2 rounded-xl bg-[var(--md-sys-color-surface-container)]">{bytesToMb(dbStats.artCacheBytes)} art</div>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => void rescanLibrary()} className="h-8 px-3 rounded-full text-[11px] bg-[var(--md-sys-color-surface-container-high)] cursor-pointer">Force Full Rescan</button>
                  <button onClick={() => void invoke("vacuum_db").then(() => showToast("SQLite VACUUM complete"))} className="h-8 px-3 rounded-full text-[11px] bg-[var(--md-sys-color-surface-container-high)] cursor-pointer">VACUUM DB</button>
                  <button onClick={() => { navigator.clipboard?.writeText(JSON.stringify({ diag, dbStats, ipcLog }, null, 2)); showToast("Diagnostics copied to clipboard"); }} className="h-8 px-3 rounded-full text-[11px] bg-[var(--md-sys-color-surface-container-high)] cursor-pointer">Copy Diagnostic Log</button>
                  <button onClick={() => void invoke("reset_settings").then(() => showToast("Settings reset — reload app"))} className="h-8 px-3 rounded-full text-[11px] bg-[var(--md-sys-color-surface-container-high)] cursor-pointer">Reset Settings Only</button>
                  <button onClick={() => setSetupWizardOpen(true)} className="h-8 px-3 rounded-full text-[11px] bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] font-semibold cursor-pointer">Test Setup Wizard</button>
                  <button onClick={() => void invoke("reprocess_art_letterboxes").then((n) => showToast(`Reprocessed ${String(n)} artwork files`))} className="h-8 px-3 rounded-full text-[11px] bg-[var(--md-sys-color-surface-container-high)] cursor-pointer">Crop Art Letterboxes</button>
                  {confirmFactory ? (
                    <button onClick={() => void invoke("factory_reset").then(() => { setConfirmFactory(false); void loadLibrary(); void loadPlaylists(); showToast("Factory reset complete"); })} className="h-8 px-3.5 rounded-full text-[11px] font-bold bg-[var(--md-sys-color-error)] text-[var(--md-sys-color-on-error)] cursor-pointer">Confirm Wipe All</button>
                  ) : (
                    <button onClick={() => setConfirmFactory(true)} className="h-8 px-3 rounded-full text-[11px] text-[var(--md-sys-color-error)] bg-[var(--md-sys-color-error-container)]/35 cursor-pointer">Factory Reset</button>
                  )}
                </div>
              </SectionCard>

              <SectionCard title={`Crash Reports (${crashReports.length})`}>
                {crashReports.length === 0 ? (
                  <p className="text-[12px] opacity-70">No crash reports recorded in %APPDATA%\PixelPlayer\crash_reports.</p>
                ) : (
                  <div className="space-y-2">
                    <div className="max-h-40 overflow-y-auto no-scrollbar space-y-1.5">
                      {crashReports.slice(0, 6).map((r) => (
                        <div key={r.id} className="p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container)] text-[11px]">
                          <div className="font-semibold text-[var(--md-sys-color-error)] truncate">{r.message}</div>
                          <div className="opacity-65 font-mono truncate">{r.location} · v{r.appVersion}</div>
                        </div>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => {
                          navigator.clipboard?.writeText(JSON.stringify(crashReports[0], null, 2));
                          showToast("Copied latest crash report");
                        }}
                        className="h-8 px-3 rounded-full text-[11px] bg-[var(--md-sys-color-surface-container-high)] cursor-pointer"
                      >
                        Copy Latest
                      </button>
                      <button
                        onClick={() => void invoke("clear_crash_reports").then(() => { setCrashReports([]); showToast("Cleared crash reports"); })}
                        className="h-8 px-3 rounded-full text-[11px] text-[var(--md-sys-color-error)] bg-[var(--md-sys-color-error-container)]/35 cursor-pointer"
                      >
                        Clear Reports
                      </button>
                    </div>
                  </div>
                )}
              </SectionCard>
            </>
          )}

          {/* 9. DEVICE CAPABILITIES */}
          {activeCat === "device" && (
            <>
              {/* 3-Tile "Ready for playback" Hero */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mb-5">
                {[
                  { title: "Audio Engine", value: "Ready", sub: "Symphonia + Opus + CPAL" },
                  { title: "Output Path", value: caps ? `${caps.outputSampleRate / 1000} kHz` : "—", sub: caps ? `${caps.outputChannels} ch WASAPI` : "Checking…" },
                  { title: "OS Hooks", value: caps?.smtcActive ? "Active" : "Limited", sub: "SMTC + System Tray" },
                ].map((tile) => (
                  <div key={tile.title} className="rounded-[24px] p-4 bg-[var(--md-sys-color-primary-container)]/50 text-[var(--md-sys-color-on-surface)]">
                    <div className="text-[11px] font-semibold opacity-75">{tile.title}</div>
                    <div className="font-display-expressive text-[24px] text-[var(--md-sys-color-primary)] mt-0.5">{tile.value}</div>
                    <div className="text-[10.5px] opacity-70 mt-0.5">{tile.sub}</div>
                  </div>
                ))}
              </div>

              <SectionCard title="Audio Output Device">
                {caps ? (
                  <>
                    <M3EMenuSelect
                      value={prefs.outputDevice}
                      onChange={(v) => { updatePrefs({ outputDevice: v }); showToast("Switching audio output…"); }}
                      className="w-full mb-3"
                      options={[
                        { value: "", label: `System Default (${caps.defaultDevice})` },
                        ...caps.outputDevices.map((d) => ({ value: d, label: d })),
                      ]}
                    />
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[12px]">
                      <div className="p-3 rounded-[18px] bg-[var(--md-sys-color-surface-container-highest)]/60"><div className="text-[10px] opacity-65">Output Rate</div><div className="font-mono font-semibold">{caps.outputSampleRate} Hz</div></div>
                      <div className="p-3 rounded-[18px] bg-[var(--md-sys-color-surface-container-highest)]/60"><div className="text-[10px] opacity-65">Channels</div><div className="font-mono font-semibold">{caps.outputChannels} ch</div></div>
                      <div className="p-3 rounded-[18px] bg-[var(--md-sys-color-surface-container-highest)]/60"><div className="text-[10px] opacity-65">CPU / Arch</div><div className="font-mono font-semibold">{caps.cpuCores} cores · {caps.arch}</div></div>
                    </div>
                  </>
                ) : (
                  <div className="text-[12px] opacity-65">Inspecting hardware…</div>
                )}
              </SectionCard>

              <SectionCard title="Format Compatibility">
                <div className="grid grid-cols-2 gap-2">
                  {(caps?.supportedCodecs ?? ["FLAC", "MP3", "WAV", "M4A / AAC", "ALAC", "OGG Vorbis", "OPUS", "AIFF"]).map((c) => (
                    <div key={c} className="px-3.5 py-2.5 rounded-[16px] bg-[var(--md-sys-color-surface-container-highest)]/50 flex items-center justify-between text-[12.5px] font-medium">
                      <span>{c}</span>
                      <span className="w-2.5 h-2.5 rounded-full bg-[#4ADE80]" title="Supported" />
                    </div>
                  ))}
                </div>
              </SectionCard>

              <SectionCard title="Performance Mode">
                <ToggleRow label="Low-RAM / Low-GPU Mode" desc="Disables backdrop blur filters and Cosmic Swirl animations" checked={prefs.lowRamMode} onChange={(v) => updatePrefs({ lowRamMode: v })} />
                <button
                  onClick={() => {
                    navigator.clipboard?.writeText(JSON.stringify({ caps, diag, dbStats }, null, 2));
                    showToast("Copied Device Capabilities report");
                  }}
                  className="mt-3 w-full h-10 rounded-full bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] text-[13px] font-semibold cursor-pointer active:scale-[0.98] transition-transform"
                >
                  Generate report
                </button>
              </SectionCard>
            </>
          )}

          {/* 9. ACCOUNT */}
          {activeCat === "account" && (
            <>
              <SectionCard title="Local Listener Profile">
                <div className="flex flex-wrap items-center gap-4 mb-3">
                  <ProfileAvatar size={64} />
                  <div className="flex-1 min-w-[200px] space-y-2">
                    <input
                      type="text"
                      value={prefs.localProfile.displayName}
                      onChange={(e) => updatePrefs({ localProfile: { ...prefs.localProfile, displayName: e.target.value } })}
                      placeholder="Display name"
                      className="w-full h-10 px-4 rounded-full text-[13px] bg-[var(--md-sys-color-surface-container-highest)] outline-none"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => void (async () => {
                          const sel = await open({ multiple: false, filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }] });
                          if (typeof sel === "string") {
                            try {
                              const url = await invoke<string>("save_profile_avatar", { imagePath: sel });
                              updatePrefs({ localProfile: { ...prefs.localProfile, avatarUrl: url } });
                              showToast("Profile avatar saved");
                            } catch (e) {
                              showToast(String(e));
                            }
                          }
                        })()}
                        className="h-8 px-3.5 rounded-full text-[11.5px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer"
                      >
                        Choose Photo
                      </button>
                      {prefs.localProfile.avatarUrl && (
                        <button
                          onClick={() => void invoke("clear_profile_avatar").then(() => {
                            updatePrefs({ localProfile: { ...prefs.localProfile, avatarUrl: null } });
                            showToast("Avatar photo removed");
                          })}
                          className="h-8 px-3 rounded-full text-[11.5px] bg-[var(--md-sys-color-surface-container-highest)] cursor-pointer"
                        >
                          Remove Photo
                        </button>
                      )}
                      {["🎧", "🎵", "🎸", "🎹", "🔥", "🌙", "✨"].map((em) => (
                        <button
                          key={em}
                          onClick={() => updatePrefs({ localProfile: { ...prefs.localProfile, avatarEmoji: em, avatarUrl: null } })}
                          className={`w-8 h-8 rounded-full flex items-center justify-center text-[15px] cursor-pointer ${
                            !prefs.localProfile.avatarUrl && prefs.localProfile.avatarEmoji === em
                              ? "bg-[var(--md-sys-color-primary-container)] ring-1 ring-[var(--md-sys-color-primary)]"
                              : "bg-[var(--md-sys-color-surface-container-highest)]"
                          }`}
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </SectionCard>

              <SectionCard title="ListenBrainz Scrobbling">
                <ToggleRow
                  label="Enable ListenBrainz Scrobbling"
                  desc="Automatically submit plays to ListenBrainz (queued offline if unreachable)"
                  checked={Boolean(prefs.scrobbleEnabled)}
                  onChange={(v) => updatePrefs({ scrobbleEnabled: v })}
                />
                <div className="flex flex-wrap gap-2 mt-2.5">
                  <input
                    type="password"
                    value={lbTokenDraft}
                    onChange={(e) => setLbTokenDraft(e.target.value)}
                    placeholder={secretMasks["listenbrainz:token"] || "ListenBrainz User Token (DPAPI vault)"}
                    className="flex-1 min-w-[180px] h-9 px-3.5 rounded-full text-[12px] bg-[var(--md-sys-color-surface-container-highest)] outline-none"
                  />
                  <button
                    onClick={() => {
                      if (!lbTokenDraft.trim()) return;
                      void saveSecret("listenbrainz:token", lbTokenDraft)
                        .then((m) => { setLbTokenDraft(""); showToast(`Saved ListenBrainz token (${m})`); })
                        .catch((e) => showToast(String(e)));
                    }}
                    className="h-9 px-3.5 rounded-full text-[12px] font-semibold bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] cursor-pointer"
                  >
                    Save
                  </button>
                  <button
                    onClick={() => void invoke<string>("listenbrainz_validate", { token: lbTokenDraft }).then((u) => showToast(`Verified ListenBrainz: ${u}`)).catch((e) => showToast(String(e)))}
                    className="h-9 px-4 rounded-full text-[12px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer"
                  >
                    Verify Token
                  </button>
                  <button
                    onClick={() => void invoke<number>("flush_scrobble_queue", { token: lbTokenDraft }).then((n) => showToast(`Flushed ${n} queued scrobbles`)).catch((e) => showToast(String(e)))}
                    className="h-9 px-3.5 rounded-full text-[12px] bg-[var(--md-sys-color-surface-container-high)] cursor-pointer"
                  >
                    Flush Queue
                  </button>
                  {secretMasks["listenbrainz:token"] && (
                    <button
                      onClick={() => void deleteSecret("listenbrainz:token").then(() => showToast("Cleared ListenBrainz token"))}
                      className="h-9 px-3 rounded-full text-[12px] bg-[var(--md-sys-color-surface-container-high)] cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </SectionCard>

              <SectionCard title="Servers, Radio & AI">
                <p className="text-[12px] text-[var(--md-sys-color-on-surface-variant)] mb-2.5">
                  Configure Navidrome/Subsonic, Jellyfin, Radio Browser, and AI Companion directly inside the Discover view.
                </p>
                <button
                  onClick={() => setRoute("discover")}
                  className="h-9 px-5 rounded-full text-[12px] font-semibold bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] cursor-pointer"
                >
                  Open Discover Hub
                </button>
              </SectionCard>
            </>
          )}

          {/* 10. ABOUT */}
          {activeCat === "about" && (
            <>
              <SectionCard>
                <div className="flex items-center gap-4 mb-3">
                  <div className="w-14 h-14 rounded-[16px] bg-[#EEFFE7] flex items-center justify-center text-[#26512B] text-[24px] font-bold shadow-sm">♪</div>
                  <div>
                    <div className="font-display-expressive text-[22px]">PixelPlayer PC</div>
                    <div className="text-[12px] opacity-75">v1.2.0 · Built with Rust + Tauri v2 + React 19</div>
                  </div>
                </div>
                <p className="text-[12px] text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
                  Offline-first Windows desktop port of PixelPlayer with Material 3 Expressive dynamic HCT theming, pure-Rust Symphonia/Opus/CPAL audio &amp; f64 DSP.
                </p>
                {dataDir && (
                  <div className="mt-2.5 px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] text-[11px] font-mono opacity-80 truncate">
                    Persistent Data: {dataDir}
                  </div>
                )}
              </SectionCard>
              <SectionCard title="Updates (Built-In GitHub Auto-Updater)">
                <ToggleRow label="Automatically check for updates on launch" desc="Silently checks GitHub Releases 5s after startup and verifies SHA-256 checksums before installing" checked={prefs.autoCheckUpdates} onChange={(v) => updatePrefs({ autoCheckUpdates: v })} />
                <div className="flex flex-wrap gap-2 mt-2">
                  <button onClick={() => void checkForUpdates(true)} className="h-9 px-5 rounded-full text-[12px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer">Check for Updates</button>
                  <button disabled={checkingUpdates} onClick={() => void handleCheckUpdates()} className="h-9 px-4 rounded-full text-[12px] font-medium bg-[var(--md-sys-color-surface-container-high)] cursor-pointer disabled:opacity-50">{checkingUpdates ? "Checking…" : "View Upstream Android Releases"}</button>
                </div>
                {updateErr && <div className="mt-2 text-[11px] text-[var(--md-sys-color-error)]">{updateErr}</div>}
                {updateResult && (
                  <div className="mt-2.5 p-3 rounded-xl bg-[var(--md-sys-color-surface-container)] text-[11px]">
                    <div className="font-semibold">Latest upstream: {updateResult.latestTag} {updateResult.isPrerelease ? "(pre-release)" : ""}</div>
                    <div className="opacity-70 mb-1">{updateResult.publishedAt.slice(0, 10)}</div>
                    <pre className="whitespace-pre-wrap opacity-80 font-sans">{updateResult.summary}</pre>
                  </div>
                )}
              </SectionCard>
              <SectionCard title="License, Credits & Privacy">
                <p className="text-[12px] text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
                  GPL-3.0 open-source lineage crediting <strong>PixelPlayerHQ/PixelPlayer</strong>, <strong>@theovilardo</strong>, <strong>@lostf1sh</strong>, and desktop UX inspiration from <strong>adlifarizi/PixelPlayerDesktop</strong> (GPL-3.0-or-later), plus Symphonia, CPAL, Lofty, Rusqlite, Material-Colors, RustFFT, Tauri, React, and Framer Motion. Zero telemetry; all optional network services are opt-in.
                </p>
                {contributors.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-[var(--md-sys-color-outline-variant)]/15">
                    <div className="text-[11px] font-semibold uppercase tracking-wider opacity-70 mb-2">GitHub Contributors</div>
                    <div className="flex flex-wrap gap-2">
                      {contributors.map((c) => (
                        <a
                          key={c.login}
                          href={c.htmlUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-2 pl-1 pr-3 py-1 rounded-full bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-primary-container)] text-[11.5px] font-medium transition-colors"
                        >
                          <img src={c.avatarUrl} alt={c.login} className="w-5 h-5 rounded-full object-cover" />
                          <span>@{c.login}</span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </SectionCard>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
