import { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { TitleBar } from "./components/TitleBar";
import { NavRail } from "./components/NavRail";
import { HomeView } from "./components/HomeView";
import { SearchView } from "./components/SearchView";
import { LibraryView } from "./components/LibraryView";
import { EqualizerView } from "./components/EqualizerView";
import { DiscoveryView } from "./components/DiscoveryView";
import { StatsRecapView } from "./components/StatsRecapView";
import { SetupWizardOverlay } from "./components/SetupWizardOverlay";
import { UpdateDialog } from "./components/UpdateDialog";
import { SettingsView } from "./components/SettingsView";
import { MiniPlayer } from "./components/MiniPlayer";
import { NowPlayingOverlay } from "./components/NowPlayingOverlay";
import { QueueDrawer } from "./components/QueueDrawer";
import { LyricsPane } from "./components/LyricsPane";
import { TagEditorModal } from "./components/TagEditorModal";
import { TransitionEditorSheet } from "./components/TransitionEditorSheet";
import { StandByOverlay } from "./components/StandByOverlay";
import { ImmersiveLyricsOverlay } from "./components/ImmersiveLyricsOverlay";
import { FpsOverlay } from "./components/FpsOverlay";
import { ExternalDropOverlay } from "./components/ExternalDropOverlay";
import { VisualizerScreen } from "./components/VisualizerScreen";
import { DesktopWidget } from "./components/DesktopWidget";
import { ShortcutsDialog } from "./components/ShortcutsDialog";
import { CoverPickerModal } from "./components/CoverPickerModal";
import { Icon } from "./components/Icon";
import { invoke } from "@tauri-apps/api/core";
import { usePlayerStore } from "./store/usePlayerStore";

const isWidgetWindow =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("view") === "widget";

export default function App() {
  const {
    init,
    route,
    setRoute,
    playerExpanded,
    standbyMode,
    setStandbyMode,
    lyricsDockOpen,
    setLyricsDockOpen,
    togglePlayback,
    playback,
    seek,
    abStartMs,
    abEndMs,
    sleepTimerEndsAt,
    setSleepTimerMinutes,
    setupWizardOpen,
    setSetupWizardOpen,
    shortcutsOpen,
    setShortcutsOpen,
    coverPickerTrackId,
    setCoverPickerTrackId,
    coverBatchProgress,
    showToast,
    toast,
  } = usePlayerStore();

  useEffect(() => {
    if (isWidgetWindow) return;
    void init();
  }, [init]);

  // A–B repeat loop watcher
  useEffect(() => {
    if (isWidgetWindow || abStartMs == null || abEndMs == null) return;
    if (playback.isPlaying && playback.positionMs >= abEndMs) {
      void seek(abStartMs);
    }
  }, [playback.positionMs, playback.isPlaying, abStartMs, abEndMs, seek]);

  // Sleep timer countdown ticker with smooth 4-second fade-out ramp before pause
  useEffect(() => {
    if (isWidgetWindow || sleepTimerEndsAt == null) return;
    let origVol = usePlayerStore.getState().playback.volume;
    let fading = false;
    let finished = false;
    const t = setInterval(() => {
      const rem = sleepTimerEndsAt - Date.now();
      if (rem <= 0) {
        finished = true;
        setSleepTimerMinutes(null, false);
        if (usePlayerStore.getState().playback.isPlaying) {
          void usePlayerStore.getState().togglePlayback();
        }
        if (fading) void usePlayerStore.getState().setVolume(origVol);
        showToast("Sleep timer paused playback");
      } else if (rem <= 4000) {
        if (!fading) {
          origVol = usePlayerStore.getState().playback.volume;
          fading = true;
        }
        const factor = Math.max(0.05, rem / 4000);
        void usePlayerStore.getState().setVolume(origVol * factor);
      }
    }, 350);
    return () => {
      clearInterval(t);
      // Restore volume cleanly only if cancelled mid-fade
      if (!finished && fading) {
        void usePlayerStore.getState().setVolume(origVol);
      }
    };
  }, [sleepTimerEndsAt, setSleepTimerMinutes, showToast]);

  // Global desktop keyboard shortcuts (PixelPlayerDesktop v1.2.0 parity)
  useEffect(() => {
    if (isWidgetWindow) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === "k") {
        e.preventDefault();
        setRoute("search");
        return;
      }
      if ((mod && e.key === "/") || e.key === "F1") {
        e.preventDefault();
        const st = usePlayerStore.getState();
        st.setShortcutsOpen(!st.shortcutsOpen);
        return;
      }
      if (mod && e.shiftKey && key === "m") {
        e.preventDefault();
        void invoke("toggle_widget");
        return;
      }
      if ((mod && key === "q") || (e.altKey && key === "q")) {
        e.preventDefault();
        const st = usePlayerStore.getState();
        st.setQueueOpen(!st.queueOpen);
        return;
      }
      if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        usePlayerStore.getState().navigateBack();
        return;
      }
      if (e.altKey && e.key === "ArrowRight") {
        e.preventDefault();
        usePlayerStore.getState().navigateForward();
        return;
      }
      if (e.key === "F11") {
        e.preventDefault();
        setStandbyMode(!standbyMode);
        return;
      }
      if (e.key === "Escape") {
        const st = usePlayerStore.getState();
        if (st.shortcutsOpen) { st.setShortcutsOpen(false); return; }
        if (st.coverPickerTrackId != null) { st.setCoverPickerTrackId(null); return; }
        if (st.setupWizardOpen) { st.setSetupWizardOpen(false); return; }
        if (st.transitionEditingTrackId != null) { st.setTransitionEditingTrackId(null); return; }
        if (st.editingTrackId != null) { st.setEditingTrackId(null); return; }
        if (st.queueOpen) { st.setQueueOpen(false); return; }
        if (st.playerExpanded && !st.immersiveLyricsOpen && !st.standbyMode && !st.visualizerScreenOpen) {
          st.setPlayerExpanded(false);
          return;
        }
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) return;
      if (mod && e.key === "ArrowRight") {
        e.preventDefault();
        void usePlayerStore.getState().skipNext();
        return;
      }
      if (mod && e.key === "ArrowLeft") {
        e.preventDefault();
        void usePlayerStore.getState().skipPrevious();
        return;
      }
      if (mod && e.key === "ArrowUp") {
        e.preventDefault();
        const st = usePlayerStore.getState();
        void st.setVolume(Math.min(1, +(st.playback.volume + 0.05).toFixed(2)));
        return;
      }
      if (mod && e.key === "ArrowDown") {
        e.preventDefault();
        const st = usePlayerStore.getState();
        void st.setVolume(Math.max(0, +(st.playback.volume - 0.05).toFixed(2)));
        return;
      }
      if (mod && !e.shiftKey && key === "s") {
        e.preventDefault();
        void usePlayerStore.getState().toggleShuffle();
        return;
      }
      if (mod && !e.shiftKey && key === "r") {
        e.preventDefault();
        void usePlayerStore.getState().cycleRepeat();
        return;
      }
      if (!mod && !e.altKey && e.key === "ArrowRight") {
        e.preventDefault();
        const st = usePlayerStore.getState();
        void st.seek(Math.min(st.playback.durationMs || st.playback.positionMs + 5000, st.playback.positionMs + 5000));
        return;
      }
      if (!mod && !e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        const st = usePlayerStore.getState();
        void st.seek(Math.max(0, st.playback.positionMs - 5000));
        return;
      }
      if (!mod && !e.altKey && key === "m") {
        e.preventDefault();
        void usePlayerStore.getState().toggleMute();
        return;
      }
      if (!mod && !e.altKey && key === "l") {
        e.preventDefault();
        const st = usePlayerStore.getState();
        if (st.playback.trackId != null) void st.toggleFavorite(st.playback.trackId);
        return;
      }
      if (e.code === "Space") {
        e.preventDefault();
        void togglePlayback();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [togglePlayback, setRoute, standbyMode, setStandbyMode]);

  if (isWidgetWindow) {
    return <DesktopWidget />;
  }

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[var(--md-sys-color-background)] text-[var(--md-sys-color-on-background)] m3-surface-transition">
      <TitleBar />

      {/* Main shell gently blurs/scales back when Full Now Playing opens */}
      <motion.div
        animate={{
          scale: playerExpanded ? 0.97 : 1,
          filter: playerExpanded ? "blur(10px)" : "blur(0px)",
        }}
        transition={{ type: "spring", stiffness: 360, damping: 34 }}
        className="flex-1 flex min-h-0 overflow-hidden"
      >
        <NavRail />

        <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden relative">
          <div className="flex-1 flex min-h-0 overflow-hidden">
            <div className="flex-1 min-w-0 min-h-0 overflow-hidden relative">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={route}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ type: "spring", stiffness: 380, damping: 32, mass: 0.78 }}
                  className="w-full h-full overflow-hidden"
                >
                  {route === "home" && <HomeView />}
                  {route === "discover" && <DiscoveryView />}
                  {route === "stats" && <StatsRecapView />}
                  {route === "search" && <SearchView />}
                  {route === "library" && <LibraryView />}
                  {route === "equalizer" && <EqualizerView />}
                  {route === "settings" && <SettingsView />}
                </motion.div>
              </AnimatePresence>
            </div>

            {/* Optional right-side docked Synced Lyrics pane for wide desktop layouts */}
            <AnimatePresence>
              {lyricsDockOpen && (
                <motion.aside
                  key="lyrics-dock"
                  initial={{ width: 0, opacity: 0 }}
                  animate={{ width: 340, opacity: 1 }}
                  exit={{ width: 0, opacity: 0 }}
                  transition={{ type: "spring", stiffness: 400, damping: 36 }}
                  className="hidden md:flex flex-col shrink-0 border-l border-[var(--md-sys-color-outline-variant)]/20 bg-[var(--md-sys-color-surface-container-low)]/60 overflow-hidden m3-surface-transition"
                >
                  <div className="w-[340px] h-full flex flex-col p-4 min-h-0">
                    <div className="flex items-center justify-between mb-1 shrink-0">
                      <span className="text-[12px] font-semibold uppercase tracking-wider text-[var(--md-sys-color-primary)]">
                        Lyrics
                      </span>
                      <button
                        onClick={() => setLyricsDockOpen(false)}
                        className="w-6 h-6 rounded-full flex items-center justify-center text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] cursor-pointer"
                        title="Close lyrics pane"
                      >
                        <Icon name="rounded_close" className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex-1 min-h-0">
                      <LyricsPane compact />
                    </div>
                  </div>
                </motion.aside>
              )}
            </AnimatePresence>
          </div>
          <MiniPlayer />
        </main>
      </motion.div>

      <NowPlayingOverlay />
      <ImmersiveLyricsOverlay />
      <QueueDrawer />
      <TagEditorModal />
      <TransitionEditorSheet />
      <SetupWizardOverlay open={setupWizardOpen} onClose={() => setSetupWizardOpen(false)} />
      <UpdateDialog />
      <StandByOverlay />
      <VisualizerScreen />
      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <CoverPickerModal trackId={coverPickerTrackId} onClose={() => setCoverPickerTrackId(null)} />
      <FpsOverlay />
      <ExternalDropOverlay />

      {/* Subtle non-intrusive Auto-Cover status chip (only while active) */}
      <AnimatePresence>
        {coverBatchProgress && !coverBatchProgress.finished && coverBatchProgress.total > 0 && !playerExpanded && (route === "library" || route === "home") && (
          <motion.div
            key="cover-chip"
            initial={{ opacity: 0, y: -8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.96 }}
            className="fixed top-12 right-5 z-[55] px-3.5 py-1.5 rounded-full bg-[var(--md-sys-color-surface-container-high)]/92 backdrop-blur-md border border-[var(--md-sys-color-outline-variant)]/20 text-[11px] font-medium text-[var(--md-sys-color-on-surface)] shadow-md flex items-center gap-2 pointer-events-none"
          >
            <span className="w-3 h-3 rounded-full border-2 border-[var(--md-sys-color-primary)] border-t-transparent animate-spin" />
            <span>
              Covers {coverBatchProgress.done}/{coverBatchProgress.total}
              {coverBatchProgress.updated > 0 ? ` · ${coverBatchProgress.updated} updated` : ""}
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Expressive snackbar toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            key="toast"
            initial={{ y: 24, opacity: 0, scale: 0.95 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 16, opacity: 0, scale: 0.95 }}
            transition={{ type: "spring", stiffness: 450, damping: 32 }}
            className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[80] px-4 py-2 rounded-full bg-[var(--md-sys-color-inverse-surface)] text-[var(--md-sys-color-inverse-on-surface)] text-[13px] font-medium shadow-xl pointer-events-none"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
