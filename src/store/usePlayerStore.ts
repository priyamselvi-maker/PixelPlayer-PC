import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type {
  AppPreferences,
  AppUpdateInfo,
  AudioBookmark,
  BuiltinEqPreset,
  CornerRadiusPreset,
  DetailView,
  EqAssignment,
  EqSettings,
  FolderEntry,
  HomeSectionId,
  LibraryTab,
  LyricLine,
  LyricsResult,
  MiniPlayerStyle,
  NavRoute,
  PaletteStyle,
  PersistedBootstrap,
  PersistedPlaybackSession,
  PlaybackSnapshot,
  PlaylistSummary,
  RepeatMode,
  ReplayGainMode,
  ScanResult,
  ThemeMode,
  ThemePair,
  Track,
  UserEqPreset,
  VisualizerStyle,
} from "../lib/types";
import { applyCornerRadius, applyThemeTokens } from "../lib/utils";

export const DEFAULT_HOME_ORDER: HomeSectionId[] = [
  "quick_actions",
  "recently_played",
  "smart_mixes",
  "bookmarks",
  "albums",
];

export const DEFAULT_PREFS: AppPreferences = {
  themeMode: "dark",
  paletteStyle: "tonal_spot",
  dynamicThemeEnabled: true,
  fallbackSeedHex: "#6C4FF5",
  cornerRadius: "expressive",
  smoothCorners: true,
  titleFontWeight: 750,
  titleFontWidth: 112,
  marqueeTitles: true,
  roundArtistPictures: true,
  appIconVariant: "emerald",
  language: "en",
  playerCoverBackdrop: true,
  backdropBlurIntensity: 68,
  defaultRailExpanded: true,
  miniPlayerStyle: "floating",
  miniPlayerProgressStyle: "line",
  seekbarStyle: "wavy",
  playPauseShapeStyle: "spinning_cookie",
  playerLayoutMode: "immersive",
  fullscreenBackdropMode: "ambient",
  homeSectionsOrder: DEFAULT_HOME_ORDER,
  homeSectionsHidden: [],
  onlineServices: {
    lrclib: true,
    deezerArtistImages: true,
    musicBrainz: false,
    radioBrowser: false,
  },
  artistDelimiters: ", ; / feat.",
  artistWordDelimiters: "feat. ft. featuring x vs.",
  extractArtistsFromTitle: false,
  groupByAlbumArtist: true,
  groupLocalAlbumsByTitle: false,
  minTrackDurationSecs: 0,
  minTracksPerAlbum: 1,
  minTracksPerArtist: 1,
  customGenres: [],
  m3uAutoSyncEnabled: false,
  m3uConflictPolicy: "keep_both",
  songsSort: "artist",
  songsSortAsc: true,
  albumsListView: false,
  genresListView: false,
  playlistsGridView: false,
  showAppScrollbars: true,
  crossfadeSecs: 0,
  playPauseFadeMs: 50,
  playFadeMs: 60,
  pauseFadeMs: 50,
  pitchPreserve: false,
  autoPlayOnSkip: true,
  skipSilence: false,
  circularQueue: true,
  playbackSpeed: 1.0,
  previousBehavior: "restart_or_prev",
  shuffleFavorLiked: true,
  shuffleSpreadArtists: true,
  longAudioResumeEnabled: false,
  longAudioResumeMinMins: 15,
  showQueueHistory: true,
  autoCropArt: true,
  autoFetchCovers: true,
  autoUpgradeCovers: true,
  autoEmbedCovers: false,
  pauseOnOutputDisconnect: true,
  pauseOnVolumeZero: false,
  restoreQueuePaused: true,
  outputDevice: "",
  replayGainMode: "off",
  visualizerEnabled: false,
  visualizerStyle: "bars",
  closeToTray: false,
  lyricsPrefs: {
    sourcePriority: "local_first",
    align: "left",
    fontSizePx: 22,
    lineSpacing: 1.38,
    inactiveDim: 0.42,
    experimentalBlur: false,
    showTranslations: true,
    showRomanization: true,
    confirmOverwriteLrc: true,
    wordHighlightStyle: "glow",
    duetLayout: false,
    immersiveAutoHideSecs: 4,
  },
  lowRamMode: false,
  showFpsOverlay: false,
  discordRpcEnabled: false,
  updateChannel: "stable",
  autoCheckUpdates: true,
  aiConfig: {
    provider: "gemini",
    apiKey: "",
    baseUrl: "",
    model: "gemini-2.5-flash",
    temperature: 0.7,
    maxTokens: 1024,
    systemPrompt: "You are a helpful music curator and listener companion.",
    enabled: false,
  },
  localProfile: {
    displayName: "Listener",
    avatarEmoji: "🎧",
    avatarUrl: null,
  },
  hasCompletedSetup: true,
  listenBrainzToken: "",
  scrobbleEnabled: false,
  showRowBitrateBadges: false,
};

const DEFAULT_EQ: EqSettings = {
  enabled: false,
  bandsDb: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  bassBoostDb: 0,
  preampDb: 0,
  autoHeadroom: true,
  parametricEnabled: false,
  parametricPreampDb: 0,
  parametricFilters: [],
  virtualizerStrength: 0,
  loudnessGainDb: 0,
  crossfeedEnabled: false,
  crossfeedLevel: "light",
  nightModeEnabled: false,
  nightModePreset: "medium",
  balance: 0,
  comparingOriginal: false,
  autoeqName: null,
  autoeqPreampDb: 0,
  autoeqFilters: [],
};

export interface IpcTimingEntry {
  cmd: string;
  ms: number;
  at: number;
}

interface PlayerStore {
  route: NavRoute;
  libraryTab: LibraryTab;
  detailView: DetailView;
  railExpanded: boolean;
  playerExpanded: boolean;
  immersiveLyricsOpen: boolean;
  standbyMode: boolean;
  visualizerScreenOpen: boolean;
  editingTrackId: number | null;
  transitionEditingTrackId: number | null;
  coverPickerTrackId: number | null;
  shortcutsOpen: boolean;
  navHistory: NavRoute[];
  navIndex: number;
  setupWizardOpen: boolean;
  queueOpen: boolean;
  lyricsDockOpen: boolean;
  searchQuery: string;
  showRemainingTime: boolean;

  prefs: AppPreferences;
  // Convenience top-level mirrors kept in sync for existing components
  themeMode: ThemeMode;
  paletteStyle: PaletteStyle;
  dynamicThemeEnabled: boolean;
  fallbackSeedHex: string;
  cornerRadius: CornerRadiusPreset;
  playerCoverBackdrop: boolean;
  backdropBlurIntensity: number;
  defaultRailExpanded: boolean;
  miniPlayerStyle: MiniPlayerStyle;
  crossfadeSecs: number;
  replayGainMode: ReplayGainMode;
  visualizerEnabled: boolean;
  visualizerStyle: VisualizerStyle;
  closeToTray: boolean;
  showFpsOverlay: boolean;
  appIconVariant: AppPreferences["appIconVariant"];
  currentThemePair: ThemePair | null;
  seedHex: string;

  // Slice 5A extras
  recentlyPlayedIds: number[];
  bookmarks: AudioBookmark[];
  abStartMs: number | null;
  abEndMs: number | null;
  sleepTimerEndsAt: number | null;
  sleepEndOfTrack: boolean;
  ipcLog: IpcTimingEntry[];
  hydrated: boolean;
  dataDir: string;
  secretMasks: Record<string, string>;
  availableUpdate: AppUpdateInfo | null;

  coverBatchProgress: { done: number; total: number; updated: number; skipped: number; title: string; finished: boolean } | null;
  // Equalizer
  eq: EqSettings;
  builtinEqPresets: BuiltinEqPreset[];
  userEqPresets: UserEqPreset[];
  pinnedEqPresets: string[];
  playlistEqAssignments: EqAssignment[];
  deviceEqAssignments: EqAssignment[];
  autoeqTotalCount: number;
  activePlaylistEqId: number | null;
  baseEqBeforePlaylist: EqSettings | null;

  // Lyrics
  lyrics: LyricsResult | null;
  lyricsLoading: boolean;

  tracks: Track[];
  hiddenTracks: Track[];
  folders: FolderEntry[];
  playlists: PlaylistSummary[];
  isScanning: boolean;
  lastScan: ScanResult | null;

  playback: PlaybackSnapshot;
  lastSkipDir: 1 | -1;
  queueIds: number[];
  playbackError: string | null;
  toast: string | null;

  init: () => Promise<void>;
  setRoute: (route: NavRoute) => void;
  setLibraryTab: (tab: LibraryTab) => void;
  setDetailView: (view: DetailView) => void;
  toggleRail: () => void;
  setPlayerExpanded: (expanded: boolean) => void;
  setImmersiveLyricsOpen: (open: boolean) => void;
  setStandbyMode: (on: boolean) => void;
  setVisualizerScreenOpen: (open: boolean) => void;
  setEditingTrackId: (id: number | null) => void;
  setTransitionEditingTrackId: (id: number | null) => void;
  setCoverPickerTrackId: (id: number | null) => void;
  setShortcutsOpen: (open: boolean) => void;
  navigateBack: () => void;
  navigateForward: () => void;
  setSetupWizardOpen: (open: boolean) => void;
  setAvailableUpdate: (info: AppUpdateInfo | null) => void;
  checkForUpdates: (manual?: boolean) => Promise<void>;
  saveSecret: (key: string, value: string) => Promise<string>;
  deleteSecret: (key: string) => Promise<void>;
  setQueueOpen: (open: boolean) => void;
  setLyricsDockOpen: (open: boolean) => void;
  setSearchQuery: (q: string) => void;
  toggleRemainingTime: () => void;
  showToast: (msg: string) => void;

  updatePrefs: (patch: Partial<AppPreferences>) => void;
  setThemeMode: (mode: ThemeMode) => void;
  setPaletteStyle: (style: PaletteStyle) => void;
  setDynamicThemeEnabled: (on: boolean) => void;
  setFallbackSeedHex: (hex: string) => void;
  setCornerRadius: (preset: CornerRadiusPreset) => void;
  setPlayerCoverBackdrop: (on: boolean) => void;
  setBackdropBlurIntensity: (pct: number) => void;
  setDefaultRailExpanded: (expanded: boolean) => void;
  setMiniPlayerStyle: (style: MiniPlayerStyle) => void;
  setCrossfadeSecs: (secs: number) => void;
  setReplayGainMode: (mode: ReplayGainMode) => void;
  setVisualizerEnabled: (on: boolean) => void;
  setVisualizerStyle: (style: VisualizerStyle) => void;
  setCloseToTray: (on: boolean) => void;

  // A–B Repeat & Sleep Timer
  setAbLoop: (startMs: number | null, endMs: number | null) => void;
  setSleepTimerMinutes: (minutes: number | null, endOfTrack?: boolean) => void;

  // Bookmarks & History
  loadRecentlyPlayed: () => Promise<void>;
  loadBookmarks: () => Promise<void>;
  addBookmark: (songId: number, label: string, positionMs: number) => Promise<void>;
  deleteBookmark: (id: number) => Promise<void>;

  // EQ actions
  loadEqPresets: () => Promise<void>;
  updateEq: (eq: EqSettings) => void;
  saveUserEqPreset: (name: string) => Promise<void>;
  deleteUserEqPreset: (id: number) => Promise<void>;
  togglePinnedEqPreset: (presetKey: string) => Promise<void>;
  setPlaylistEqAssignment: (playlistId: number, presetName: string, eqJson: string) => Promise<void>;
  removePlaylistEqAssignment: (playlistId: number) => Promise<void>;
  setDeviceEqAssignment: (deviceName: string, presetName: string, eqJson: string) => Promise<void>;
  removeDeviceEqAssignment: (deviceName: string) => Promise<void>;
  setActivePlaylistContext: (playlistId: number | null) => void;

  // Lyrics actions
  loadLyrics: (trackId: number, forceRefresh?: boolean) => Promise<void>;
  saveLyrics: (trackId: number, lines: LyricLine[], offsetMs: number) => Promise<void>;
  applyLyricsMatch: (trackId: number, syncedLrc: string | null, plainText: string | null, isInstrumental?: boolean) => Promise<void>;
  exportLyricsFile: (trackId: number, lines: LyricLine[]) => Promise<string | null>;

  loadLibrary: () => Promise<void>;
  addFolderAndScan: (path: string, mode?: "include" | "exclude") => Promise<void>;
  setFolderEnabled: (path: string, enabled: boolean) => Promise<void>;
  removeFolderAndScan: (path: string) => Promise<void>;
  rescanLibrary: () => Promise<void>;

  loadPlaylists: () => Promise<void>;
  createPlaylist: (name: string, description?: string, songIds?: number[]) => Promise<number | null>;
  renamePlaylist: (id: number, name: string, description?: string) => Promise<void>;
  deletePlaylist: (id: number) => Promise<void>;
  mergePlaylists: (sourceIds: number[], newName: string) => Promise<void>;
  toggleTracksHidden: (ids: number[], hidden: boolean) => Promise<void>;
  addSongsToPlaylist: (playlistId: number, songIds: number[]) => Promise<void>;
  replacePlaylistSongs: (playlistId: number, songIds: number[]) => Promise<void>;
  getPlaylistSongIds: (playlistId: number) => Promise<number[]>;

  playTrack: (trackId: number, queueIds?: number[]) => Promise<void>;
  togglePlayback: () => Promise<void>;
  stopPlayback: () => Promise<void>;
  seek: (positionMs: number) => Promise<void>;
  skipNext: () => Promise<void>;
  skipPrevious: () => Promise<void>;
  setVolume: (vol: number) => Promise<void>;
  toggleMute: () => Promise<void>;
  toggleShuffle: () => Promise<void>;
  cycleRepeat: () => Promise<void>;
  toggleFavorite: (trackId: number) => Promise<void>;

  playNextInQueue: (trackId: number) => void;
  addToQueue: (trackId: number) => void;
  removeFromQueue: (index: number) => void;
  removeTrackFromQueue: (trackId: number) => void;
  clearQueue: () => void;
  reorderQueue: (newIds: number[]) => void;
  saveQueueAsPlaylist: (name: string) => Promise<void>;

  syncGaplessNext: () => void;
  refreshThemeForTrack: (track: Track | null, styleOverride?: PaletteStyle) => Promise<void>;
}

const initialPlayback: PlaybackSnapshot = {
  trackId: null,
  isPlaying: false,
  positionMs: 0,
  durationMs: 0,
  playbackEpoch: 0,
  seekEpoch: 0,
  volume: 0.85,
  isMuted: false,
  shuffle: false,
  repeatMode: "off",
  error: null,
};

let listenersRegistered = false;
let isHydrated = false;
let sessionSaveTimer: ReturnType<typeof setTimeout> | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let eqSaveTimer: ReturnType<typeof setTimeout> | null = null;
// Monotonic client-side guards preventing stale async IPC responses from overwriting newer tracks.
let activeLoadReq = 0;
let settledLoadReq = 0;
let activeLyricsReq = 0;
let activeThemeReq = 0;
let lastHandledEofEpoch = -1;
let consecutivePlayErrors = 0;

function shouldAcceptSnapshot(incoming: PlaybackSnapshot, cur: PlaybackSnapshot): boolean {
  const inEp = incoming.playbackEpoch ?? 0;
  const curEp = cur.playbackEpoch ?? 0;
  if (inEp < curEp) return false;
  if (inEp === curEp && incoming.seekEpoch < cur.seekEpoch) return false;
  // While a newer playTrack IPC is in flight, drop ticks belonging to the previous track
  if (activeLoadReq > settledLoadReq && incoming.trackId !== cur.trackId) return false;
  return true;
}

function applyPrefsToDomAndRust(p: AppPreferences): void {
  applyCornerRadius(p.cornerRadius);
  const root = document.documentElement;
  root.classList.toggle("smooth-corners", p.smoothCorners);
  root.classList.toggle("low-ram-mode", p.lowRamMode);
  root.classList.toggle("hide-app-scrollbars", !p.showAppScrollbars);
  root.style.setProperty("--title-wght", String(p.titleFontWeight));
  root.style.setProperty("--title-wdth", String(p.titleFontWidth));

  void invoke("set_crossfade_secs", { secs: p.crossfadeSecs }).catch(() => {});
  void invoke("set_play_fade_ms", { ms: p.playFadeMs }).catch(() => {});
  void invoke("set_pause_fade_ms", { ms: p.pauseFadeMs }).catch(() => {});
  void invoke("set_pitch_preserve", { enabled: p.pitchPreserve }).catch(() => {});
  void invoke("set_auto_crop_art", { enabled: p.autoCropArt }).catch(() => {});
  void invoke("set_auto_cover_config", {
    enabled: (p.autoFetchCovers ?? true) && p.onlineServices.deezerArtistImages,
    upgradePoor: p.autoUpgradeCovers ?? true,
    embedInFile: p.autoEmbedCovers ?? false,
  }).catch(() => {});
  void invoke("set_playback_speed", { speed: p.playbackSpeed }).catch(() => {});
  void invoke("set_skip_silence", { enabled: p.skipSilence }).catch(() => {});
  void invoke("set_replay_gain_mode", { mode: p.replayGainMode }).catch(() => {});
  void invoke("set_close_to_tray", { enabled: p.closeToTray }).catch(() => {});
  void invoke("set_discord_rpc_enabled", { enabled: p.discordRpcEnabled }).catch(() => {});
  if (p.outputDevice) {
    void invoke("set_output_device", { deviceName: p.outputDevice }).catch(() => {});
  }
}

function mirrorsFromPrefs(p: AppPreferences) {
  return {
    prefs: p,
    themeMode: p.themeMode,
    paletteStyle: p.paletteStyle,
    dynamicThemeEnabled: p.dynamicThemeEnabled,
    fallbackSeedHex: p.fallbackSeedHex,
    cornerRadius: p.cornerRadius,
    playerCoverBackdrop: p.playerCoverBackdrop,
    backdropBlurIntensity: p.backdropBlurIntensity,
    defaultRailExpanded: p.defaultRailExpanded,
    miniPlayerStyle: p.miniPlayerStyle,
    crossfadeSecs: p.crossfadeSecs,
    replayGainMode: p.replayGainMode,
    visualizerEnabled: p.visualizerEnabled && !p.lowRamMode,
    visualizerStyle: p.visualizerStyle,
    closeToTray: p.closeToTray,
    showFpsOverlay: p.showFpsOverlay,
    appIconVariant: p.appIconVariant,
  };
}

function persistPrefs(p: AppPreferences): void {
  if (!isHydrated) return;
  // Never write raw API keys or tokens into plaintext preferences JSON!
  const sanitized: AppPreferences = {
    ...p,
    listenBrainzToken: "",
    aiConfig: { ...p.aiConfig, apiKey: "" },
  };
  void invoke("save_setting", { key: "preferences", valueJson: JSON.stringify(sanitized) }).catch(() => {});
}

function scheduleSaveSession(get: () => PlayerStore): void {
  if (!isHydrated || sessionSaveTimer) return;
  sessionSaveTimer = setTimeout(() => {
    sessionSaveTimer = null;
    const s = get();
    const session: PersistedPlaybackSession = {
      queueIds: s.queueIds,
      trackId: s.playback.trackId,
      positionMs: s.playback.positionMs,
      volume: s.playback.volume,
      isMuted: s.playback.isMuted,
      shuffle: s.playback.shuffle,
      repeatMode: s.playback.repeatMode,
    };
    void invoke("save_setting", { key: "playback_session", valueJson: JSON.stringify(session) }).catch(() => {});
  }, 1000);
}

function mergePrefs(raw: Partial<AppPreferences>): AppPreferences {
  return {
    ...DEFAULT_PREFS,
    ...raw,
    onlineServices: { ...DEFAULT_PREFS.onlineServices, ...(raw.onlineServices ?? {}) },
    lyricsPrefs: { ...DEFAULT_PREFS.lyricsPrefs, ...(raw.lyricsPrefs ?? {}) },
    aiConfig: { ...DEFAULT_PREFS.aiConfig, ...(raw.aiConfig ?? {}) },
    localProfile: { ...DEFAULT_PREFS.localProfile, ...(raw.localProfile ?? {}) },
    homeSectionsOrder:
      raw.homeSectionsOrder && raw.homeSectionsOrder.length > 0
        ? raw.homeSectionsOrder
        : DEFAULT_HOME_ORDER,
    homeSectionsHidden: raw.homeSectionsHidden ?? [],
  };
}

export const usePlayerStore = create<PlayerStore>((set, get) => ({
  route: "home",
  libraryTab: "songs",
  detailView: null,
  railExpanded: DEFAULT_PREFS.defaultRailExpanded,
  playerExpanded: false,
  immersiveLyricsOpen: false,
  standbyMode: false,
  visualizerScreenOpen: false,
  editingTrackId: null,
  transitionEditingTrackId: null,
  coverPickerTrackId: null,
  shortcutsOpen: false,
  navHistory: ["home"],
  navIndex: 0,
  setupWizardOpen: false,
  queueOpen: false,
  lyricsDockOpen: false,
  searchQuery: "",
  showRemainingTime: false,

  ...mirrorsFromPrefs(DEFAULT_PREFS),
  currentThemePair: null,
  seedHex: DEFAULT_PREFS.fallbackSeedHex,

  recentlyPlayedIds: [],
  bookmarks: [],
  abStartMs: null,
  abEndMs: null,
  sleepTimerEndsAt: null,
  sleepEndOfTrack: false,
  ipcLog: [],
  hydrated: false,
  dataDir: "",
  secretMasks: {},
  availableUpdate: null,

  coverBatchProgress: null,
  eq: DEFAULT_EQ,
  builtinEqPresets: [],
  userEqPresets: [],
  pinnedEqPresets: [],
  playlistEqAssignments: [],
  deviceEqAssignments: [],
  autoeqTotalCount: 0,
  activePlaylistEqId: null,
  baseEqBeforePlaylist: null,

  lyrics: null,
  lyricsLoading: false,

  tracks: [],
  hiddenTracks: [],
  folders: [],
  playlists: [],
  isScanning: false,
  lastScan: null,

  playback: initialPlayback,
  lastSkipDir: 1,
  queueIds: [],
  playbackError: null,
  toast: null,

  init: async () => {
    // 1. Rust-authoritative single-shot hydration from %APPDATA%\PixelPlayer
    let boot: PersistedBootstrap | null = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        boot = await invoke<PersistedBootstrap>("load_all_persisted_state");
        break;
      } catch (err) {
        if (String(err).includes("state not managed") && attempt < 4) {
          await new Promise((r) => setTimeout(r, 200));
        } else {
          break;
        }
      }
    }

    if (boot) {
      try {
        const parsed = boot.preferencesJson
          ? mergePrefs(JSON.parse(boot.preferencesJson) as Partial<AppPreferences>)
          : DEFAULT_PREFS;
        set({
          ...mirrorsFromPrefs(parsed),
          railExpanded: parsed.defaultRailExpanded,
          dataDir: boot.dataDir,
          secretMasks: boot.secretMasks ?? {},
          setupWizardOpen: false,
        });
        applyPrefsToDomAndRust(parsed);
      } catch {
        applyPrefsToDomAndRust(DEFAULT_PREFS);
      }

      try {
        if (boot.eqJson) {
          const parsedEq = { ...DEFAULT_EQ, ...(JSON.parse(boot.eqJson) as Partial<EqSettings>) };
          set({ eq: parsedEq });
          void invoke("update_eq_settings", { settings: parsedEq }).catch(() => {});
        }
      } catch {
        // keep flat
      }
    } else {
      applyPrefsToDomAndRust(DEFAULT_PREFS);
    }

    // Unlock persistence writes strictly AFTER Rust hydration finishes so defaults can NEVER overwrite!
    isHydrated = true;
    set({ hydrated: true });

    try {
      const st = get();
      const seedTheme = await invoke<ThemePair>("get_seed_theme", {
        seedHex: st.fallbackSeedHex,
        paletteStyle: st.paletteStyle,
      });
      set({ currentThemePair: seedTheme, seedHex: seedTheme.seedHex });
      applyThemeTokens(st.themeMode === "light" ? seedTheme.light : seedTheme.dark, st.themeMode);
    } catch {
      // keep CSS defaults
    }

    await Promise.all([
      get().loadLibrary(),
      get().loadPlaylists(),
      get().loadEqPresets(),
      get().loadRecentlyPlayed(),
      get().loadBookmarks(),
    ]);

    try {
      const rawSession = await invoke<string | null>("load_setting", { key: "playback_session" });
      if (rawSession && get().prefs.restoreQueuePaused) {
        const session = JSON.parse(rawSession) as Partial<PersistedPlaybackSession>;
        const validIds = new Set(get().tracks.map((t) => t.id));
        const restoredQueue = (session.queueIds ?? []).filter((id) => validIds.has(id));
        if (restoredQueue.length > 0) set({ queueIds: restoredQueue });

        if (typeof session.volume === "number") await invoke("set_volume", { volume: session.volume }).catch(() => {});
        if (session.shuffle) await invoke("set_shuffle", { enabled: true }).catch(() => {});
        if (session.repeatMode) await invoke("set_repeat_mode", { mode: session.repeatMode }).catch(() => {});
        if (session.isMuted) await invoke("toggle_mute").catch(() => {});

        if (session.trackId != null && validIds.has(session.trackId)) {
          const snap = await invoke<PlaybackSnapshot>("restore_track_paused", {
            trackId: session.trackId,
            positionMs: session.positionMs ?? 0,
          });
          set({ playback: snap });
          const cur = get().tracks.find((t) => t.id === session.trackId) ?? null;
          void get().refreshThemeForTrack(cur);
          void get().loadLyrics(session.trackId);
          get().syncGaplessNext();
        } else {
          set({ playback: await invoke<PlaybackSnapshot>("get_playback_state") });
        }
      } else {
        set({ playback: await invoke<PlaybackSnapshot>("get_playback_state") });
      }
    } catch {
      // ignore
    }

    if (!listenersRegistered) {
      listenersRegistered = true;

      await listen<PlaybackSnapshot>("playback-state", (event) => {
        const incoming = event.payload;
        const cur = get().playback;
        // Drop stale out-of-order backend ticks from older playback/seek epochs
        if (!shouldAcceptSnapshot(incoming, cur)) return;
        if (incoming.isPlaying && incoming.positionMs > 500 && !incoming.error) {
          consecutivePlayErrors = 0;
        }
        set({ playback: incoming, playbackError: incoming.error });
        if (incoming.trackId != null) scheduleSaveSession(get);
      });

      await listen<{ epoch: number; trackId: number }>("track-transitioned", (event) => {
        const { epoch, trackId: newId } = event.payload;
        const cur = get().playback;
        if (epoch < cur.playbackEpoch) return;
        if (activeLoadReq > settledLoadReq && epoch <= cur.playbackEpoch) return;
        const track = get().tracks.find((t) => t.id === newId) ?? null;
        if (get().sleepEndOfTrack) {
          set({ sleepEndOfTrack: false, sleepTimerEndsAt: null });
          void get().togglePlayback();
          get().showToast("Sleep timer paused playback");
          return;
        }
        set((s) => ({
          abStartMs: null,
          abEndMs: null,
          lyrics: null,
          playback: {
            ...s.playback,
            trackId: newId,
            positionMs: 0,
            durationMs: track?.durationMs ?? s.playback.durationMs,
            playbackEpoch: epoch,
            isPlaying: true,
          },
        }));
        consecutivePlayErrors = 0;
        void get().refreshThemeForTrack(track);
        void get().loadLyrics(newId);
        void get().loadRecentlyPlayed();
        get().syncGaplessNext();
      });

      await listen<{ epoch: number; trackId: number }>("track-ended", (event) => {
        const { epoch, trackId } = event.payload;
        const st = get();
        // Guarantee EOF advances at most ONCE per playbackEpoch and never skips over a newer track
        if (epoch !== st.playback.playbackEpoch || epoch === lastHandledEofEpoch) return;
        if (trackId !== st.playback.trackId) return;
        lastHandledEofEpoch = epoch;
        if (st.sleepEndOfTrack) {
          set({ sleepEndOfTrack: false, sleepTimerEndsAt: null });
          st.showToast("Sleep timer paused playback");
          return;
        }
        if (st.playback.repeatMode === "one" && st.playback.trackId != null) {
          void st.playTrack(st.playback.trackId);
        } else {
          void st.skipNext();
        }
      });

      await listen<string>("automation-cmd", (event) => {
        const st = get();
        if (event.payload === "shuffle_all" && st.tracks.length > 0) {
          const ids = [...st.tracks.map((t) => t.id)].sort(() => Math.random() - 0.5);
          void st.playTrack(ids[0], ids);
          st.showToast("Shuffling all tracks");
        } else if (event.payload === "sleep_30") {
          st.setSleepTimerMinutes(30, false);
          st.showToast("Sleep timer set for 30 minutes");
        }
      });

      await listen<{ action: string; positionMs?: number | null }>("smtc-control", (event) => {
        const st = get();
        switch (event.payload.action) {
          case "play":
            if (!st.playback.isPlaying) void st.togglePlayback();
            break;
          case "pause":
            if (st.playback.isPlaying) void st.togglePlayback();
            break;
          case "toggle":
            void st.togglePlayback();
            break;
          case "next":
            void st.skipNext();
            break;
          case "previous":
            void st.skipPrevious();
            break;
          case "stop":
            void st.stopPlayback();
            break;
          case "seek":
            if (event.payload.positionMs != null) void st.seek(event.payload.positionMs);
            break;
        }
      });

      await listen("output-disconnected", () => {
        const st = get();
        if (st.prefs.pauseOnOutputDisconnect && st.playback.isPlaying) {
          void st.togglePlayback();
          st.showToast("Audio output disconnected — paused");
        }
      });

      await listen<{ done: number; total: number; updated: number; skipped?: number; title?: string; finished?: boolean }>("cover-batch-progress", (event) => {
        const p = event.payload;
        set({
          coverBatchProgress: {
            done: p.done,
            total: p.total,
            updated: p.updated,
            skipped: p.skipped ?? Math.max(0, p.done - p.updated),
            title: p.title ?? "",
            finished: Boolean(p.finished),
          },
        });
      });

      await listen<Track>("track-updated", (event) => {
        const u = event.payload;
        set((s) => ({ tracks: s.tracks.map((t) => (t.id === u.id ? u : t)) }));
        if (get().playback.trackId === u.id) {
          void get().refreshThemeForTrack(u);
        }
      });

      await listen<{ trackId: number; artHash: string | null; artVersion: number; artSource?: string | null; provider?: string }>("track-artwork-updated", (event) => {
        const { trackId, artHash, artVersion, artSource } = event.payload;
        set((s) => ({
          tracks: s.tracks.map((t) =>
            t.id === trackId
              ? { ...t, artHash, artVersion, artSource: artSource ?? t.artSource }
              : t
          ),
        }));
        if (get().playback.trackId === trackId) {
          const fresh = get().tracks.find((t) => t.id === trackId) ?? null;
          void get().refreshThemeForTrack(fresh);
        }
      });

      await listen<ScanResult>("library-updated", (event) => {
        set({ lastScan: event.payload });
        void get().loadLibrary();
        void get().loadPlaylists();
        if (event.payload.added > 0 || event.payload.removed > 0) {
          get().showToast(`Library auto-synced (+${event.payload.added} / -${event.payload.removed})`);
        }
      });
    }

    // Silent background GitHub release check 5s after launch when enabled (ON by default)
    if (get().prefs.autoCheckUpdates) {
      setTimeout(() => {
        void get().checkForUpdates(false);
      }, 5000);
    }
  },

  setRoute: (route) =>
    set((s) => {
      if (s.route === route) return s;
      const sliced = s.navHistory.slice(0, s.navIndex + 1);
      const next = [...sliced, route];
      if (next.length > 40) next.shift();
      return { route, navHistory: next, navIndex: next.length - 1 };
    }),
  navigateBack: () =>
    set((s) => {
      if (s.navIndex <= 0) return s;
      const navIndex = s.navIndex - 1;
      return { navIndex, route: s.navHistory[navIndex] };
    }),
  navigateForward: () =>
    set((s) => {
      if (s.navIndex >= s.navHistory.length - 1) return s;
      const navIndex = s.navIndex + 1;
      return { navIndex, route: s.navHistory[navIndex] };
    }),
  setCoverPickerTrackId: (coverPickerTrackId) => set({ coverPickerTrackId }),
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
  setLibraryTab: (libraryTab) => set({ libraryTab, detailView: null }),
  setDetailView: (detailView) => set({ detailView }),
  toggleRail: () => set((s) => ({ railExpanded: !s.railExpanded })),
  setPlayerExpanded: (expanded) => set({ playerExpanded: expanded }),
  setImmersiveLyricsOpen: (immersiveLyricsOpen) => set({ immersiveLyricsOpen }),
  setStandbyMode: (standbyMode) => set({ standbyMode }),
  setVisualizerScreenOpen: (visualizerScreenOpen) => set({ visualizerScreenOpen }),
  setEditingTrackId: (editingTrackId) => set({ editingTrackId }),
  setTransitionEditingTrackId: (transitionEditingTrackId) => set({ transitionEditingTrackId }),
  setSetupWizardOpen: (setupWizardOpen) => set({ setupWizardOpen }),
  setAvailableUpdate: (availableUpdate) => set({ availableUpdate }),
  checkForUpdates: async (manual = false) => {
    try {
      const info = await invoke<AppUpdateInfo>("check_app_update");
      if (info.hasUpdate) {
        set({ availableUpdate: info });
      } else if (manual) {
        get().showToast(`You're on the latest version (v${info.currentVersion})`);
      }
    } catch (e) {
      if (manual) get().showToast(String(e));
    }
  },
  saveSecret: async (key, value) => {
    const masked = await invoke<string>("vault_set_secret", { key, value });
    set((s) => {
      const next = { ...s.secretMasks };
      if (masked) next[key] = masked;
      else delete next[key];
      return { secretMasks: next };
    });
    return masked;
  },
  deleteSecret: async (key) => {
    await invoke("vault_delete_secret", { key });
    set((s) => {
      const next = { ...s.secretMasks };
      delete next[key];
      return { secretMasks: next };
    });
  },
  setQueueOpen: (queueOpen) => set({ queueOpen }),
  setLyricsDockOpen: (lyricsDockOpen) => set({ lyricsDockOpen }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  toggleRemainingTime: () => set((s) => ({ showRemainingTime: !s.showRemainingTime })),

  showToast: (msg) => {
    set({ toast: msg });
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => set({ toast: null }), 2600);
  },

  updatePrefs: (patch) => {
    const prev = get().prefs;
    const next = mergePrefs({ ...prev, ...patch });
    set({ ...mirrorsFromPrefs(next) });
    applyPrefsToDomAndRust(next);
    persistPrefs(next);

    if (patch.outputDevice !== undefined && patch.outputDevice !== prev.outputDevice) {
      const bound = get().deviceEqAssignments.find((a) => a.targetId === patch.outputDevice);
      if (bound) {
        try {
          const parsed = { ...DEFAULT_EQ, ...(JSON.parse(bound.eqJson) as Partial<EqSettings>) };
          set({ eq: parsed });
          void invoke("update_eq_settings", { settings: parsed }).catch(() => {});
          get().showToast(`Device EQ: ${bound.presetName}`);
        } catch {
          // ignore invalid JSON
        }
      }
    }

    if (
      patch.themeMode !== undefined ||
      patch.paletteStyle !== undefined ||
      patch.dynamicThemeEnabled !== undefined ||
      patch.fallbackSeedHex !== undefined
    ) {
      if (patch.themeMode !== undefined && get().currentThemePair) {
        const pair = get().currentThemePair!;
        applyThemeTokens(next.themeMode === "light" ? pair.light : pair.dark, next.themeMode);
      } else {
        const cur = get().tracks.find((t) => t.id === get().playback.trackId) ?? null;
        void get().refreshThemeForTrack(cur, next.paletteStyle);
      }
    }

    if (patch.lyricsPrefs?.sourcePriority !== undefined && get().playback.trackId != null) {
      void get().loadLyrics(get().playback.trackId!, true);
    }
  },

  setThemeMode: (mode) => get().updatePrefs({ themeMode: mode }),
  setPaletteStyle: (style) => get().updatePrefs({ paletteStyle: style }),
  setDynamicThemeEnabled: (on) => get().updatePrefs({ dynamicThemeEnabled: on }),
  setFallbackSeedHex: (hex) => get().updatePrefs({ fallbackSeedHex: hex }),
  setCornerRadius: (preset) => get().updatePrefs({ cornerRadius: preset }),
  setPlayerCoverBackdrop: (on) => get().updatePrefs({ playerCoverBackdrop: on }),
  setBackdropBlurIntensity: (pct) => get().updatePrefs({ backdropBlurIntensity: Math.max(0, Math.min(100, pct)) }),
  setDefaultRailExpanded: (expanded) => {
    set({ railExpanded: expanded });
    get().updatePrefs({ defaultRailExpanded: expanded });
  },
  setMiniPlayerStyle: (style) => get().updatePrefs({ miniPlayerStyle: style }),
  setCrossfadeSecs: (secs) => get().updatePrefs({ crossfadeSecs: Math.max(0, Math.min(12, secs)) }),
  setReplayGainMode: (mode) => get().updatePrefs({ replayGainMode: mode }),
  setVisualizerEnabled: (on) => get().updatePrefs({ visualizerEnabled: on }),
  setVisualizerStyle: (style) => get().updatePrefs({ visualizerStyle: style }),
  setCloseToTray: (on) => get().updatePrefs({ closeToTray: on }),

  setAbLoop: (abStartMs, abEndMs) => set({ abStartMs, abEndMs }),
  setSleepTimerMinutes: (minutes, endOfTrack = false) => {
    if (endOfTrack) {
      set({ sleepTimerEndsAt: null, sleepEndOfTrack: true });
      get().showToast("Sleep timer: end of current track");
    } else if (minutes == null || minutes <= 0) {
      set({ sleepTimerEndsAt: null, sleepEndOfTrack: false });
      get().showToast("Sleep timer off");
    } else {
      set({ sleepTimerEndsAt: Date.now() + minutes * 60_000, sleepEndOfTrack: false });
      get().showToast(`Sleep timer set for ${minutes} min`);
    }
  },

  loadRecentlyPlayed: async () => {
    try {
      set({ recentlyPlayedIds: await invoke<number[]>("get_recently_played_ids", { limit: 20 }) });
    } catch {
      // ignore
    }
  },
  loadBookmarks: async () => {
    try {
      set({ bookmarks: await invoke<AudioBookmark[]>("list_bookmarks") });
    } catch {
      // ignore
    }
  },
  addBookmark: async (songId, label, positionMs) => {
    try {
      await invoke("add_bookmark", { songId, label, positionMs: Math.round(positionMs) });
      await get().loadBookmarks();
      get().showToast("Bookmark saved");
    } catch (e) {
      get().showToast(String(e));
    }
  },
  deleteBookmark: async (id) => {
    await invoke("delete_bookmark", { id });
    await get().loadBookmarks();
  },

  // ---- EQ ----
  loadEqPresets: async () => {
    try {
      const [builtinEqPresets, userEqPresets, pinnedEqPresets, playlistEqAssignments, deviceEqAssignments, autoeqTotalCount] =
        await Promise.all([
          invoke<BuiltinEqPreset[]>("get_builtin_eq_presets"),
          invoke<UserEqPreset[]>("get_user_eq_presets"),
          invoke<string[]>("get_pinned_eq_presets"),
          invoke<EqAssignment[]>("get_playlist_eq_assignments"),
          invoke<EqAssignment[]>("get_device_eq_assignments"),
          invoke<number>("get_autoeq_count"),
        ]);
      set({
        builtinEqPresets,
        userEqPresets,
        pinnedEqPresets,
        playlistEqAssignments,
        deviceEqAssignments,
        autoeqTotalCount,
      });
    } catch {
      // ignore
    }
  },
  updateEq: (eq) => {
    set({ eq });
    void invoke("update_eq_settings", { settings: eq }).catch(() => {});
    if (!isHydrated) return;
    if (eqSaveTimer) clearTimeout(eqSaveTimer);
    eqSaveTimer = setTimeout(() => {
      void invoke("save_setting", { key: "eq_settings", valueJson: JSON.stringify(get().eq) }).catch(() => {});
    }, 300);
  },
  saveUserEqPreset: async (name) => {
    const { eq } = get();
    try {
      await invoke("save_user_eq_preset", {
        name,
        bandsDb: eq.bandsDb,
        bassBoostDb: eq.bassBoostDb,
        preampDb: eq.preampDb,
      });
      await get().loadEqPresets();
      get().showToast(`Saved EQ preset “${name}”`);
    } catch (e) {
      get().showToast(String(e));
    }
  },
  deleteUserEqPreset: async (id) => {
    await invoke("delete_user_eq_preset", { id });
    await get().loadEqPresets();
  },
  togglePinnedEqPreset: async (presetKey) => {
    try {
      const pinnedEqPresets = await invoke<string[]>("toggle_pinned_eq_preset", { presetKey });
      set({ pinnedEqPresets });
    } catch (e) {
      get().showToast(String(e));
    }
  },
  setPlaylistEqAssignment: async (playlistId, presetName, eqJson) => {
    await invoke("set_playlist_eq_assignment", { playlistId, presetName, eqJson });
    const playlistEqAssignments = await invoke<EqAssignment[]>("get_playlist_eq_assignments");
    set({ playlistEqAssignments });
    get().showToast(`Bound “${presetName}” to playlist`);
  },
  removePlaylistEqAssignment: async (playlistId) => {
    await invoke("remove_playlist_eq_assignment", { playlistId });
    const playlistEqAssignments = await invoke<EqAssignment[]>("get_playlist_eq_assignments");
    set({ playlistEqAssignments });
    get().showToast("Removed playlist EQ binding");
  },
  setDeviceEqAssignment: async (deviceName, presetName, eqJson) => {
    await invoke("set_device_eq_assignment", { deviceName, presetName, eqJson });
    const deviceEqAssignments = await invoke<EqAssignment[]>("get_device_eq_assignments");
    set({ deviceEqAssignments });
    get().showToast(`Bound “${presetName}” to ${deviceName}`);
  },
  removeDeviceEqAssignment: async (deviceName) => {
    await invoke("remove_device_eq_assignment", { deviceName });
    const deviceEqAssignments = await invoke<EqAssignment[]>("get_device_eq_assignments");
    set({ deviceEqAssignments });
    get().showToast("Removed device EQ binding");
  },
  setActivePlaylistContext: (playlistId) => {
    const st = get();
    if (playlistId === st.activePlaylistEqId) return;
    if (playlistId == null) {
      if (st.baseEqBeforePlaylist) {
        const restore = st.baseEqBeforePlaylist;
        set({ activePlaylistEqId: null, baseEqBeforePlaylist: null, eq: restore });
        void invoke("update_eq_settings", { settings: restore }).catch(() => {});
      } else {
        set({ activePlaylistEqId: null });
      }
      return;
    }
    const found = st.playlistEqAssignments.find((a) => a.targetId === String(playlistId));
    if (found) {
      try {
        const parsed = { ...DEFAULT_EQ, ...(JSON.parse(found.eqJson) as Partial<EqSettings>) };
        const base = st.baseEqBeforePlaylist ?? st.eq;
        set({ activePlaylistEqId: playlistId, baseEqBeforePlaylist: base, eq: parsed });
        void invoke("update_eq_settings", { settings: parsed }).catch(() => {});
        st.showToast(`Playlist EQ: ${found.presetName}`);
      } catch {
        set({ activePlaylistEqId: playlistId });
      }
    } else if (st.baseEqBeforePlaylist) {
      const restore = st.baseEqBeforePlaylist;
      set({ activePlaylistEqId: playlistId, baseEqBeforePlaylist: null, eq: restore });
      void invoke("update_eq_settings", { settings: restore }).catch(() => {});
    } else {
      set({ activePlaylistEqId: playlistId });
    }
  },

  // ---- Lyrics ----
  loadLyrics: async (trackId, forceRefresh = false) => {
    const reqId = ++activeLyricsReq;
    const reqEpoch = get().playback.playbackEpoch;
    const st = get();
    set({ lyricsLoading: true });
    const t0 = performance.now();
    try {
      const res = await invoke<LyricsResult>("get_lyrics", {
        trackId,
        forceRefresh,
        sourcePriority: st.prefs.lyricsPrefs.sourcePriority,
        allowOnline: st.prefs.onlineServices.lrclib,
      });
      const dt = performance.now() - t0;
      set((s) => ({
        ipcLog: [{ cmd: "get_lyrics", ms: Math.round(dt), at: Date.now() }, ...s.ipcLog].slice(0, 12),
      }));
      if (reqId === activeLyricsReq && get().playback.trackId === trackId && get().playback.playbackEpoch === reqEpoch) {
        set({ lyrics: res });
      }
    } catch {
      if (reqId === activeLyricsReq && get().playback.trackId === trackId && get().playback.playbackEpoch === reqEpoch) {
        set({ lyrics: null });
      }
    } finally {
      if (reqId === activeLyricsReq) {
        set({ lyricsLoading: false });
      }
    }
  },
  saveLyrics: async (trackId, lines, offsetMs) => {
    const res = await invoke<LyricsResult>("save_lyrics", { trackId, lines, offsetMs, plainText: null });
    set({ lyrics: res });
  },
  applyLyricsMatch: async (trackId, syncedLrc, plainText, isInstrumental = false) => {
    const res = await invoke<LyricsResult>("apply_lyrics_match", {
      trackId,
      syncedLrc,
      plainText,
      isInstrumental,
    });
    set({ lyrics: res });
    get().showToast(isInstrumental ? "Marked as instrumental track" : "Lyrics applied & cached");
  },
  exportLyricsFile: async (trackId, lines) => {
    try {
      return await invoke<string>("export_lyrics_file", { trackId, lines });
    } catch (e) {
      get().showToast(String(e));
      return null;
    }
  },

  // ---- Library & Folders ----
  loadLibrary: async () => {
    const t0 = performance.now();
    try {
      const fetchOnce = () =>
        Promise.all([
          invoke<Track[]>("get_tracks"),
          invoke<FolderEntry[]>("get_folders"),
        ]);
      let allTracks: Track[];
      let folders: FolderEntry[];
      try {
        [allTracks, folders] = await fetchOnce();
      } catch (err) {
        if (String(err).includes("state not managed")) {
          await new Promise((r) => setTimeout(r, 250));
          [allTracks, folders] = await fetchOnce();
        } else {
          throw err;
        }
      }
      const minMs = get().prefs.minTrackDurationSecs * 1000;
      const hiddenTracks = allTracks.filter((t) => t.isHidden);
      const tracks = allTracks.filter((t) => !t.isHidden && (minMs <= 0 || t.durationMs >= minMs));
      const dt = performance.now() - t0;
      set((s) => ({
        tracks,
        hiddenTracks,
        folders,
        ipcLog: [{ cmd: "get_tracks", ms: Math.round(dt), at: Date.now() }, ...s.ipcLog].slice(0, 12),
      }));
      if (get().queueIds.length === 0 && tracks.length > 0) {
        set({ queueIds: tracks.map((t) => t.id) });
      }
    } catch (e) {
      console.error("loadLibrary failed:", e);
    }
  },
  addFolderAndScan: async (path, mode = "include") => {
    set({ isScanning: true, playbackError: null });
    try {
      const res = await invoke<ScanResult>("add_folder_and_scan", { path, mode });
      set({ lastScan: res });
      await get().loadLibrary();
      get().showToast(mode === "exclude" ? `Excluded folder added (${res.removed} removed)` : `Scanned +${res.added} tracks`);
      if (mode === "include") set({ route: "library", libraryTab: "songs", detailView: null });
    } catch (e) {
      set({ playbackError: String(e) });
    } finally {
      set({ isScanning: false });
    }
  },
  setFolderEnabled: async (path, enabled) => {
    set({ isScanning: true });
    try {
      set({ lastScan: await invoke<ScanResult>("set_folder_enabled", { path, enabled }) });
      await get().loadLibrary();
    } finally {
      set({ isScanning: false });
    }
  },
  removeFolderAndScan: async (path) => {
    set({ isScanning: true });
    try {
      set({ lastScan: await invoke<ScanResult>("remove_folder_and_scan", { path }) });
      await get().loadLibrary();
    } finally {
      set({ isScanning: false });
    }
  },
  rescanLibrary: async () => {
    set({ isScanning: true });
    try {
      const res = await invoke<ScanResult>("rescan_library");
      set({ lastScan: res });
      await get().loadLibrary();
      get().showToast(`Library up to date (${res.total} tracks)`);
    } finally {
      set({ isScanning: false });
    }
  },

  // ---- Playlists ----
  loadPlaylists: async () => {
    try {
      set({ playlists: await invoke<PlaylistSummary[]>("get_playlists") });
    } catch {
      // ignore
    }
  },
  createPlaylist: async (name, description = "", songIds = []) => {
    try {
      const id = await invoke<number>("create_playlist", { name, description, songIds });
      await get().loadPlaylists();
      get().showToast(`Created playlist “${name}”`);
      return id;
    } catch (e) {
      get().showToast(String(e));
      return null;
    }
  },
  renamePlaylist: async (id, name, description) => {
    await invoke("rename_playlist", { id, name, description });
    await get().loadPlaylists();
  },
  deletePlaylist: async (id) => {
    await invoke("delete_playlist", { id });
    const dv = get().detailView;
    if (dv?.kind === "playlist" && dv.playlistId === id) set({ detailView: null });
    await get().loadPlaylists();
    get().showToast("Playlist deleted");
  },
  mergePlaylists: async (sourceIds, newName) => {
    try {
      await invoke("merge_playlists", { sourceIds, newName });
      await get().loadPlaylists();
      get().showToast(`Merged into “${newName}”`);
    } catch (e) {
      get().showToast(String(e));
    }
  },
  toggleTracksHidden: async (ids, hidden) => {
    try {
      await invoke("set_songs_hidden", { ids, hidden });
      await get().loadLibrary();
      get().showToast(hidden ? `Hidden ${ids.length} track(s)` : `Restored ${ids.length} track(s)`);
    } catch (e) {
      get().showToast(String(e));
    }
  },
  addSongsToPlaylist: async (playlistId, songIds) => {
    await invoke("add_songs_to_playlist", { playlistId, songIds });
    await get().loadPlaylists();
    get().showToast(`Added ${songIds.length} ${songIds.length === 1 ? "track" : "tracks"} to playlist`);
  },
  replacePlaylistSongs: async (playlistId, songIds) => {
    await invoke("replace_playlist_songs", { playlistId, songIds });
    await get().loadPlaylists();
  },
  getPlaylistSongIds: async (playlistId) => invoke<number[]>("get_playlist_song_ids", { playlistId }),

  // ---- Playback ----
  playTrack: async (trackId, queueIds) => {
    const reqId = ++activeLoadReq;
    if (queueIds) set({ queueIds });
    const track = get().tracks.find((t) => t.id === trackId) ?? null;
    // Immediately reset UI elapsed clock to 0:00 and clear stale track state so old song
    // timestamps, covers, or lyrics can never flash during rapid skipping.
    set((s) => ({
      playbackError: null,
      lyrics: null,
      abStartMs: null,
      abEndMs: null,
      playback: {
        ...s.playback,
        trackId,
        positionMs: 0,
        durationMs: track?.durationMs ?? 0,
        isPlaying: true,
      },
    }));
    try {
      const snap = await invoke<PlaybackSnapshot>("play_track", { trackId });
      // Drop stale response if user already tapped Next/Prev again while IPC was in flight
      if (reqId !== activeLoadReq) return;
      settledLoadReq = reqId;
      consecutivePlayErrors = 0;
      set((s) => ({
        playback: shouldAcceptSnapshot(snap, s.playback) || snap.playbackEpoch > s.playback.playbackEpoch
          ? { ...snap, positionMs: 0 }
          : s.playback,
      }));
      const loadEpoch = snap.playbackEpoch;
      scheduleSaveSession(get);
      void get().refreshThemeForTrack(track);
      void get().loadLyrics(trackId);
      void get().loadRecentlyPlayed();
      if (track && get().prefs.scrobbleEnabled && get().prefs.listenBrainzToken) {
        void invoke("listenbrainz_scrobble", {
          token: get().prefs.listenBrainzToken,
          artist: track.artist,
          title: track.title,
          album: track.album,
        }).catch(() => {});
      }
      if (track && !track.artHash && get().prefs.onlineServices.deezerArtistImages) {
        void invoke<string | null>("fetch_track_artwork", { trackId })
          .then(() => {
            if (get().playback.playbackEpoch !== loadEpoch || get().playback.trackId !== trackId) return;
            const updated = get().tracks.find((t) => t.id === trackId) ?? null;
            if (updated?.artHash) void get().refreshThemeForTrack(updated);
          })
          .catch(() => {});
      }
      if (reqId === activeLoadReq && get().playback.playbackEpoch === loadEpoch) {
        get().syncGaplessNext();
      }
    } catch (e) {
      if (reqId !== activeLoadReq) return;
      settledLoadReq = reqId;
      const msg = String(e);
      set({ playbackError: msg });
      consecutivePlayErrors += 1;
      if (consecutivePlayErrors < 5 && get().queueIds.length > 1) {
        get().showToast(`Skipped unplayable track (${consecutivePlayErrors}/5)`);
        setTimeout(() => {
          if (reqId === activeLoadReq) void get().skipNext();
        }, 120);
      } else {
        set((s) => ({ playback: { ...s.playback, isPlaying: false } }));
        get().showToast("Stopped after 5 unplayable files");
      }
    }
  },
  togglePlayback: async () => {
    const st = get();
    if (st.playback.trackId == null) {
      const first = st.queueIds[0] ?? st.tracks[0]?.id;
      if (first != null) await st.playTrack(first);
      return;
    }
    const reqEpoch = st.playback.playbackEpoch;
    try {
      const snap = await invoke<PlaybackSnapshot>("toggle_playback");
      set((s) => (s.playback.playbackEpoch === reqEpoch && shouldAcceptSnapshot(snap, s.playback) ? { playback: snap } : s));
      scheduleSaveSession(get);
    } catch (e) {
      set({ playbackError: String(e) });
    }
  },
  stopPlayback: async () => {
    activeLoadReq += 1;
    settledLoadReq = activeLoadReq;
    try {
      const snap = await invoke<PlaybackSnapshot>("stop_playback");
      set({ playback: snap });
      scheduleSaveSession(get);
    } catch {
      // ignore
    }
  },
  seek: async (positionMs) => {
    const target = Number.isFinite(positionMs) ? Math.max(0, Math.round(positionMs)) : 0;
    const reqEpoch = get().playback.playbackEpoch;
    const dur = get().playback.durationMs;
    const safeTarget = dur > 300 ? Math.min(target, dur - 150) : target;
    set((s) => ({
      playback: {
        ...s.playback,
        positionMs: safeTarget,
      },
    }));
    try {
      const snap = await invoke<PlaybackSnapshot>("seek_playback", { positionMs: safeTarget });
      set((s) => (s.playback.playbackEpoch === reqEpoch && shouldAcceptSnapshot(snap, s.playback) ? { playback: snap } : s));
      scheduleSaveSession(get);
    } catch {
      // ignore
    }
  },
  skipNext: async () => {
    set({ lastSkipDir: 1 });
    const { queueIds, tracks, playback, prefs } = get();
    const list = queueIds.length > 0 ? queueIds : tracks.map((t) => t.id);
    if (list.length === 0) return;
    if (playback.shuffle && list.length > 1) {
      // Rule-Based Shuffle port (Efraimidis-Spirakis favor-liked weight 3.0 + spread artists)
      const trackMap = new Map(tracks.map((t) => [t.id, t]));
      const curArtist = trackMap.get(playback.trackId ?? -1)?.artist.toLowerCase() ?? "";
      const candidates = list.filter((id) => id !== playback.trackId);
      const nonSameArtist = prefs.shuffleSpreadArtists
        ? candidates.filter((id) => (trackMap.get(id)?.artist.toLowerCase() ?? "") !== curArtist)
        : candidates;
      const pool = nonSameArtist.length > 0 ? nonSameArtist : candidates;
      let bestId = pool[0];
      let bestScore = -Infinity;
      for (const id of pool) {
        const w = prefs.shuffleFavorLiked && trackMap.get(id)?.isFavorite ? 3.0 : 1.0;
        const score = Math.log(Math.max(1e-9, Math.random())) / w;
        if (score > bestScore) {
          bestScore = score;
          bestId = id;
        }
      }
      if (prefs.autoPlayOnSkip) await get().playTrack(bestId);
      return;
    }
    const idx = playback.trackId != null ? list.indexOf(playback.trackId) : -1;
    const nextIdx = idx + 1;
    if (nextIdx >= list.length) {
      if (playback.repeatMode === "all" || prefs.circularQueue || idx === -1) {
        await get().playTrack(list[0]);
      }
      return;
    }
    await get().playTrack(list[nextIdx]);
  },
  skipPrevious: async () => {
    set({ lastSkipDir: -1 });
    const { queueIds, tracks, playback, prefs } = get();
    if (prefs.previousBehavior === "restart_or_prev" && playback.positionMs > 3000) {
      await get().seek(0);
      return;
    }
    const list = queueIds.length > 0 ? queueIds : tracks.map((t) => t.id);
    if (list.length === 0) return;
    const idx = playback.trackId != null ? list.indexOf(playback.trackId) : 0;
    if (idx <= 0 && !prefs.circularQueue && playback.repeatMode !== "all") {
      await get().seek(0);
      return;
    }
    await get().playTrack(list[idx <= 0 ? list.length - 1 : idx - 1]);
  },
  setVolume: async (vol) => {
    const clamped = Number.isFinite(vol) ? Math.max(0, Math.min(1, vol)) : 0;
    const reqEpoch = get().playback.playbackEpoch;
    set((s) => ({ playback: { ...s.playback, volume: clamped, isMuted: clamped === 0 } }));
    try {
      const snap = await invoke<PlaybackSnapshot>("set_volume", { volume: clamped });
      set((s) => (s.playback.playbackEpoch === reqEpoch && shouldAcceptSnapshot(snap, s.playback) ? { playback: snap } : s));
      if (clamped === 0 && get().prefs.pauseOnVolumeZero && snap.isPlaying) {
        void get().togglePlayback();
      }
      scheduleSaveSession(get);
    } catch {
      // ignore
    }
  },
  toggleMute: async () => {
    const reqEpoch = get().playback.playbackEpoch;
    try {
      const snap = await invoke<PlaybackSnapshot>("toggle_mute");
      set((s) => (s.playback.playbackEpoch === reqEpoch && shouldAcceptSnapshot(snap, s.playback) ? { playback: snap } : s));
      scheduleSaveSession(get);
    } catch {
      // ignore
    }
  },
  toggleShuffle: async () => {
    const reqEpoch = get().playback.playbackEpoch;
    try {
      const snap = await invoke<PlaybackSnapshot>("set_shuffle", { enabled: !get().playback.shuffle });
      set((s) => (s.playback.playbackEpoch === reqEpoch && shouldAcceptSnapshot(snap, s.playback) ? { playback: snap } : s));
      scheduleSaveSession(get);
      get().syncGaplessNext();
    } catch {
      // ignore
    }
  },
  cycleRepeat: async () => {
    const cur = get().playback.repeatMode;
    const next: RepeatMode = cur === "off" ? "all" : cur === "all" ? "one" : "off";
    const reqEpoch = get().playback.playbackEpoch;
    try {
      const snap = await invoke<PlaybackSnapshot>("set_repeat_mode", { mode: next });
      set((s) => (s.playback.playbackEpoch === reqEpoch && shouldAcceptSnapshot(snap, s.playback) ? { playback: snap } : s));
      scheduleSaveSession(get);
      get().syncGaplessNext();
    } catch {
      // ignore
    }
  },
  toggleFavorite: async (trackId) => {
    try {
      const isFav = await invoke<boolean>("toggle_favorite", { trackId });
      set((s) => ({ tracks: s.tracks.map((t) => (t.id === trackId ? { ...t, isFavorite: isFav } : t)) }));
    } catch {
      // ignore
    }
  },

  playNextInQueue: (trackId) => {
    const { queueIds, playback } = get();
    const filtered = queueIds.filter((id) => id !== trackId);
    const curIdx = playback.trackId != null ? filtered.indexOf(playback.trackId) : -1;
    const next = [...filtered];
    next.splice(curIdx + 1, 0, trackId);
    set({ queueIds: next });
    scheduleSaveSession(get);
    get().syncGaplessNext();
    get().showToast("Playing next");
  },
  addToQueue: (trackId) => {
    set((s) => ({ queueIds: [...s.queueIds, trackId] }));
    scheduleSaveSession(get);
    get().syncGaplessNext();
    get().showToast("Added to queue");
  },
  removeFromQueue: (index) => {
    set((s) => ({ queueIds: s.queueIds.filter((_, i) => i !== index) }));
    scheduleSaveSession(get);
    get().syncGaplessNext();
  },
  removeTrackFromQueue: (trackId) => {
    set((s) => ({ queueIds: s.queueIds.filter((id) => id !== trackId) }));
    scheduleSaveSession(get);
    get().syncGaplessNext();
  },
  clearQueue: () => {
    const curId = get().playback.trackId;
    set({ queueIds: curId != null ? [curId] : [] });
    scheduleSaveSession(get);
    get().syncGaplessNext();
    get().showToast("Queue cleared");
  },
  reorderQueue: (newIds) => {
    set({ queueIds: newIds });
    scheduleSaveSession(get);
    get().syncGaplessNext();
  },
  saveQueueAsPlaylist: async (name) => {
    const ids = get().queueIds;
    if (ids.length === 0) {
      get().showToast("Queue is empty");
      return;
    }
    await get().createPlaylist(name, `Saved from queue (${ids.length} tracks)`, ids);
  },

  syncGaplessNext: () => {
    const { queueIds, tracks, playback, prefs } = get();
    const list = queueIds.length > 0 ? queueIds : tracks.map((t) => t.id);
    const epoch = playback.playbackEpoch;
    if (playback.trackId == null || list.length === 0 || playback.shuffle) {
      void invoke("queue_next_track", { trackId: null, epoch }).catch(() => {});
      return;
    }
    if (playback.repeatMode === "one") {
      void invoke("queue_next_track", { trackId: playback.trackId, epoch }).catch(() => {});
      return;
    }
    const idx = list.indexOf(playback.trackId);
    const nextIdx = idx + 1;
    const nextId =
      idx >= 0 && nextIdx < list.length
        ? list[nextIdx]
        : playback.repeatMode === "all" || prefs.circularQueue
          ? list[0]
          : null;
    void invoke("queue_next_track", { trackId: nextId, epoch }).catch(() => {});
  },

  refreshThemeForTrack: async (track, styleOverride) => {
    const reqId = ++activeThemeReq;
    const reqEpoch = get().playback.playbackEpoch;
    const expectedTrackId = track?.id ?? null;
    const st = get();
    const style = styleOverride ?? st.paletteStyle;
    const artHash = st.dynamicThemeEnabled ? (track?.artHash ?? null) : null;
    try {
      const pair = await invoke<ThemePair>("get_track_theme", {
        artHash,
        paletteStyle: style,
        fallbackSeedHex: st.fallbackSeedHex,
      });
      // Ignore stale theme response if user already skipped to another song!
      if (reqId !== activeThemeReq || get().playback.playbackEpoch !== reqEpoch) return;
      if (expectedTrackId != null && get().playback.trackId !== expectedTrackId) return;
      const liveMode = get().themeMode;
      set({ currentThemePair: pair, seedHex: pair.seedHex });
      applyThemeTokens(liveMode === "light" ? pair.light : pair.dark, liveMode);
    } catch {
      // keep existing theme
    }
  },
}));
