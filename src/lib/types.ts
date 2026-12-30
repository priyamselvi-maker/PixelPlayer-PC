export interface Track {
  id: number;
  path: string;
  title: string;
  artist: string;
  albumArtist: string;
  album: string;
  genre: string;
  year: number | null;
  trackNo: number | null;
  discNo: number | null;
  durationMs: number;
  bitrate: number | null;
  sampleRate: number | null;
  bitDepth: number | null;
  channels: number | null;
  codec: string;
  fileSize: number;
  mtime: number;
  artHash: string | null;
  artVersion?: number;
  artSource?: string | null;
  artCheckedAt?: number | null;
  replayGainTrack: number | null;
  replayGainAlbum: number | null;
  isFavorite: boolean;
  isExplicit: boolean;
  isHidden: boolean;
  playCount: number;
  lastPlayedAt: number | null;
  dateAdded: number;
}

export interface FolderEntry {
  path: string;
  mode: "include" | "exclude" | string;
  enabled: boolean;
}

export interface PlaylistSummary {
  id: number;
  name: string;
  description: string;
  songCount: number;
  coverArtHash: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface AudioBookmark {
  id: number;
  songId: number;
  label: string;
  positionMs: number;
  createdAt: number;
}

export interface ScanResult {
  added: number;
  updated: number;
  removed: number;
  total: number;
  errors: number;
}

export type ColorSchemeTokens = Record<string, string>;

export interface ThemePair {
  light: ColorSchemeTokens;
  dark: ColorSchemeTokens;
  seedHex: string;
  isNeutral: boolean;
}

export type PaletteStyle = "tonal_spot" | "vibrant" | "expressive" | "fruit_salad";
export type ThemeMode = "dark" | "light" | "amoled";
export type NavRoute = "home" | "discover" | "stats" | "search" | "library" | "equalizer" | "settings";
export type LibraryTab = "songs" | "albums" | "artists" | "genres" | "playlists" | "folders" | "favorites";
export type RepeatMode = "off" | "all" | "one";
export type CornerRadiusPreset = "sharp" | "balanced" | "expressive";
export type MiniPlayerStyle = "floating" | "docked";
export type MiniPlayerProgressStyle = "line" | "fill" | "ring";
export type SeekbarStyle = "wavy" | "waveform" | "flat";
export type PlayPauseShapeStyle = "spinning_cookie" | "cookie" | "rounded_square";
export type PlayerLayoutMode = "immersive" | "classic";
export type FullscreenBackdropMode = "ambient" | "split" | "plain";
export type PreviousBehavior = "restart_or_prev" | "always_prev";
export type ReplayGainMode = "off" | "track" | "album";
export type VisualizerStyle = "bars" | "wave";
export type LyricsSourcePriority = "local_first" | "embedded_first" | "api_first";
export type LyricsAlign = "left" | "center" | "right" | "auto";
export type AppIconVariant = "emerald" | "indigo" | "rose" | "mono";
export type HomeSectionId = "quick_actions" | "recently_played" | "smart_mixes" | "bookmarks" | "albums";

export type DetailView =
  | { kind: "album"; album: string; artist: string }
  | { kind: "artist"; artist: string }
  | { kind: "genre"; genre: string }
  | { kind: "playlist"; playlistId: number }
  | null;

export interface PlaybackSnapshot {
  trackId: number | null;
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
  playbackEpoch: number;
  seekEpoch: number;
  volume: number;
  isMuted: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  error: string | null;
}

export interface LyricsDisplayPrefs {
  sourcePriority: LyricsSourcePriority;
  align: LyricsAlign;
  fontSizePx: number;
  lineSpacing: number;
  inactiveDim: number;
  experimentalBlur: boolean;
  showTranslations: boolean;
  showRomanization: boolean;
  confirmOverwriteLrc: boolean;
  wordHighlightStyle?: "sweep" | "glow" | "fill" | "pop";
  duetLayout?: boolean;
  immersiveAutoHideSecs?: number;
}

export interface OnlineServicesPrefs {
  lrclib: boolean;
  deezerArtistImages: boolean;
  musicBrainz: boolean;
  radioBrowser: boolean;
}

export interface AiIntegrationPrefs {
  provider: string;
  apiKey: string;
  baseUrl: string;
  model: string;
  temperature: number;
  maxTokens: number;
  systemPrompt: string;
  enabled: boolean;
}

export interface LocalProfile {
  displayName: string;
  avatarEmoji: string;
  avatarUrl?: string | null;
}

export interface AppPreferences {
  themeMode: ThemeMode;
  paletteStyle: PaletteStyle;
  dynamicThemeEnabled: boolean;
  fallbackSeedHex: string;
  cornerRadius: CornerRadiusPreset;
  smoothCorners: boolean;
  titleFontWeight: number;
  titleFontWidth: number;
  marqueeTitles: boolean;
  roundArtistPictures: boolean;
  appIconVariant: AppIconVariant;
  language: string;
  playerCoverBackdrop: boolean;
  backdropBlurIntensity: number;
  defaultRailExpanded: boolean;
  miniPlayerStyle: MiniPlayerStyle;
  miniPlayerProgressStyle: MiniPlayerProgressStyle;
  seekbarStyle: SeekbarStyle;
  playPauseShapeStyle: PlayPauseShapeStyle;
  playerLayoutMode?: PlayerLayoutMode;
  fullscreenBackdropMode?: FullscreenBackdropMode;
  homeSectionsOrder: HomeSectionId[];
  homeSectionsHidden: HomeSectionId[];
  // Music Management
  onlineServices: OnlineServicesPrefs;
  artistDelimiters: string;
  artistWordDelimiters: string;
  extractArtistsFromTitle: boolean;
  groupByAlbumArtist: boolean;
  groupLocalAlbumsByTitle: boolean;
  minTrackDurationSecs: number;
  minTracksPerAlbum: number;
  minTracksPerArtist: number;
  customGenres: string[];
  m3uAutoSyncEnabled: boolean;
  m3uConflictPolicy: "keep_both" | "prefer_local" | "prefer_m3u";
  // Library view prefs
  songsSort: "artist" | "title" | "album" | "recent" | "plays" | "duration";
  songsSortAsc: boolean;
  albumsListView: boolean;
  genresListView: boolean;
  playlistsGridView: boolean;
  showAppScrollbars: boolean;
  // Playback Behavior
  crossfadeSecs: number;
  playPauseFadeMs: number;
  playFadeMs: number;
  pauseFadeMs: number;
  pitchPreserve: boolean;
  autoPlayOnSkip: boolean;
  skipSilence: boolean;
  circularQueue: boolean;
  playbackSpeed: number;
  previousBehavior: PreviousBehavior;
  shuffleFavorLiked: boolean;
  shuffleSpreadArtists: boolean;
  longAudioResumeEnabled: boolean;
  longAudioResumeMinMins: number;
  showQueueHistory: boolean;
  autoCropArt: boolean;
  autoFetchCovers?: boolean;
  autoUpgradeCovers?: boolean;
  autoEmbedCovers?: boolean;
  pauseOnOutputDisconnect: boolean;
  pauseOnVolumeZero: boolean;
  restoreQueuePaused: boolean;
  outputDevice: string;
  replayGainMode: ReplayGainMode;
  visualizerEnabled: boolean;
  visualizerStyle: VisualizerStyle;
  closeToTray: boolean;
  // Lyrics
  lyricsPrefs: LyricsDisplayPrefs;
  // Dev / Perf / Account / Updates
  lowRamMode: boolean;
  showFpsOverlay: boolean;
  discordRpcEnabled: boolean;
  updateChannel: "stable" | "alpha";
  autoCheckUpdates: boolean;
  aiConfig: AiIntegrationPrefs;
  localProfile: LocalProfile;
  hasCompletedSetup?: boolean;
  listenBrainzToken?: string;
  scrobbleEnabled?: boolean;
  showRowBitrateBadges?: boolean;
}

export interface PersistedPlaybackSession {
  queueIds: number[];
  trackId: number | null;
  positionMs: number;
  volume: number;
  isMuted: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
}

export type FilterKind = "off" | "peak" | "low_shelf" | "high_shelf" | "low_pass" | "high_pass";
export type CrossfeedLevel = "light" | "medium" | "strong";
export type NightModePreset = "light" | "medium" | "strong";

export interface ParametricFilter {
  kind: FilterKind;
  freqHz: number;
  gainDb: number;
  q: number;
  enabled: boolean;
}

export interface EqSettings {
  enabled: boolean;
  bandsDb: number[];
  bassBoostDb: number;
  preampDb: number;
  autoHeadroom: boolean;
  parametricEnabled: boolean;
  parametricPreampDb: number;
  parametricFilters: ParametricFilter[];
  virtualizerStrength: number;
  loudnessGainDb: number;
  crossfeedEnabled: boolean;
  crossfeedLevel: CrossfeedLevel;
  nightModeEnabled: boolean;
  nightModePreset: NightModePreset;
  balance: number;
  comparingOriginal: boolean;
  autoeqName: string | null;
  autoeqPreampDb: number;
  autoeqFilters: ParametricFilter[];
}

export interface EqAssignment {
  targetId: string;
  presetName: string;
  eqJson: string;
}

export interface TrackTransitionEntry {
  songId: number;
  crossfadeSecs: number;
  curve: "equal_power" | "linear" | "smooth_s" | string;
}

export interface BuiltinEqPreset {
  id: string;
  name: string;
  bandsDb: number[];
  bassBoostDb: number;
}

export interface UserEqPreset {
  id: number;
  name: string;
  bandsDb: number[];
  bassBoostDb: number;
  preampDb: number;
}

export interface AutoEqProfile {
  name: string;
  source: string;
  rig: string;
  recommended?: boolean;
  preampDb: number;
  filters: ParametricFilter[];
}

export interface LyricWord {
  startMs: number;
  endMs: number;
  text: string;
}

export interface LyricLine {
  timeMs: number;
  text: string;
  isInstrumental: boolean;
  translation?: string | null;
  romanization?: string | null;
  words?: LyricWord[];
}

export interface LyricsResult {
  songId: number;
  source: "local_ttml" | "local_lrc" | "embedded" | "lrclib" | "user" | "instrumental" | "none" | string;
  isSynced: boolean;
  lines: LyricLine[];
  plainText: string | null;
  offsetMs: number;
  rawLrc: string;
}

export interface LyricsSearchCandidate {
  id: number;
  trackName: string;
  artistName: string;
  albumName: string;
  durationMs: number;
  hasSynced: boolean;
  isInstrumental: boolean;
  syncedLyrics: string | null;
  plainLyrics: string | null;
}

export interface TagEditRequest {
  trackId: number;
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  genre: string;
  year: number | null;
  trackNo: number | null;
  coverImagePath: string | null;
}

export interface BulkTagEditRequest {
  trackIds: number[];
  artist: string | null;
  album: string | null;
  albumArtist: string | null;
  genre: string | null;
  year: number | null;
}

export interface ChapterItem {
  title: string;
  startMs: number;
}

export interface CueTrack {
  trackNo: number;
  title: string;
  performer: string;
  startMs: number;
  audioFile: string;
}

export interface CueSheet {
  cuePath: string;
  album: string;
  performer: string;
  tracks: CueTrack[];
}

export interface BackupSections {
  playlists: boolean;
  favorites: boolean;
  settings: boolean;
  bookmarks: boolean;
  lyrics: boolean;
  history: boolean;
}

export interface BackupImportReport {
  playlistsImported: number;
  playlistSongsMatched: number;
  playlistSongsTotal: number;
  favoritesMatched: number;
  favoritesTotal: number;
  settingsApplied: number;
  dryRun: boolean;
  message: string;
}

export interface AudioDiagnostics {
  activeDecoder: string;
  activeCodec: string;
  sourceSampleRate: number;
  outputSampleRate: number;
  resamplingActive: boolean;
  bufferFrames: number;
  underrunCount: number;
  crossfadeSecs: number;
  fadeMs: number;
  speed: number;
  pitchPreserve: boolean;
  skipSilence: boolean;
  eqEnabled: boolean;
  parametricBandsActive: number;
  autoeqName: string | null;
  crossfeedLabel: string;
  nightModeLabel: string;
  virtualizerPct: number;
  loudnessDb: number;
  balance: number;
}

export interface DeviceCapabilities {
  outputDevices: string[];
  defaultDevice: string;
  outputSampleRate: number;
  outputChannels: number;
  supportedCodecs: string[];
  os: string;
  arch: string;
  cpuCores: number;
  smtcActive: boolean;
  trayActive: boolean;
}

export interface DbStats {
  schemaVersion: number;
  songs: number;
  playlists: number;
  favorites: number;
  lyricsCached: number;
  playHistory: number;
  bookmarks: number;
  dbSizeBytes: number;
  artCacheBytes: number;
}

export interface CoverFetchLogEntry {
  trackId: number;
  title: string;
  status: string;
  provider: string;
  score: number;
  dimensions: string;
  error: string | null;
  atMs: number;
}

export interface AppUpdateInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseNotes: string;
  publishedAt: string;
  htmlUrl: string;
  setupName: string | null;
  setupUrl: string | null;
  sumsUrl: string | null;
}

export interface PersistedBootstrap {
  dataDir: string;
  preferencesJson: string | null;
  eqJson: string | null;
  sessionJson: string | null;
  setupCompleted: boolean;
  folderCount: number;
  trackCount: number;
  secretMasks: Record<string, string>;
}

export interface ReleaseCheckResult {
  latestTag: string;
  publishedAt: string;
  htmlUrl: string;
  isPrerelease: boolean;
  summary: string;
}
