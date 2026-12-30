import React, { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import { usePlayerStore } from "../store/usePlayerStore";
import { Icon } from "./Icon";

const appWindow = getCurrentWindow();

const ICON_PALETTES: Record<string, { bg: string; g0: string; g1: string; pill: string; note: string }> = {
  emerald: { bg: "#EEFFE7", g0: "#5CF29F", g1: "#35D06F", pill: "#D3FBD8", note: "#26512B" },
  indigo: { bg: "#ECEBFF", g0: "#9E95FF", g1: "#6C4FF5", pill: "#E2DEFF", note: "#2B1F68" },
  rose: { bg: "#FFEBF2", g0: "#FF8BB0", g1: "#E14B84", pill: "#FFD6E5", note: "#5C1432" },
  mono: { bg: "#F2F2F5", g0: "#4A4A52", g1: "#1E1E24", pill: "#E0E0E6", note: "#111115" },
};

/** Crisp inline SVG of PixelPlayer's official play triangle + note logo (supports alternate variants). */
const PixelPlayerBadge: React.FC<{ variant: string }> = ({ variant }) => {
  const p = ICON_PALETTES[variant] ?? ICON_PALETTES.emerald;
  return (
    <svg className="w-[18px] h-[18px] shrink-0" viewBox="0 0 64 64" fill="none">
      <defs>
        <linearGradient id={`ppGrad-${variant}`} x1="12" y1="8" x2="54" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={p.g0} />
          <stop offset="100%" stopColor={p.g1} />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="16" fill={p.bg} />
      <path
        d="M21 15.5c0-4.2 4.6-6.7 8.2-4.5l22.2 13.6c3.4 2.1 3.4 7 0 9.1L29.2 47.3c-3.6 2.2-8.2-.3-8.2-4.5V15.5Z"
        fill={`url(#ppGrad-${variant})`}
      />
      <ellipse cx="32" cy="31" rx="10.5" ry="11.5" transform="rotate(-18 32 31)" fill={p.pill} />
      <path
        d="M35.5 18.5v13.2a5.8 5.8 0 1 1-3.8-5.4V20c0-1.5 1.3-2.6 2.8-2.3l4.8 1c1.1.2 1.9 1.2 1.9 2.3v2.4l-5.7-1.2v-3.7Z"
        fill={p.note}
      />
    </svg>
  );
};

export const TitleBar: React.FC = () => {
  const [maximized, setMaximized] = useState(false);
  const {
    searchQuery,
    setSearchQuery,
    setRoute,
    appIconVariant,
    playerExpanded,
    immersiveLyricsOpen,
    standbyMode,
    navIndex,
    navHistory,
    navigateBack,
    navigateForward,
    setShortcutsOpen,
  } = usePlayerStore();
  const canBack = navIndex > 0;
  const canFwd = navIndex < navHistory.length - 1;
  const hideSearch = playerExpanded || immersiveLyricsOpen || standbyMode;

  useEffect(() => {
    void appWindow.isMaximized().then(setMaximized).catch(() => {});
    const unlistenPromise = appWindow.onResized(async () => {
      try {
        setMaximized(await appWindow.isMaximized());
      } catch {
        // ignore
      }
    });
    return () => {
      void unlistenPromise.then((u) => u());
    };
  }, []);

  return (
    <header
      data-tauri-drag-region
      className="h-9 w-full flex items-center justify-between pl-3 pr-0 bg-[var(--md-sys-color-surface-container-lowest)] border-b border-[var(--md-sys-color-outline-variant)]/25 m3-surface-transition shrink-0 z-50"
    >
      {/* Left: Crisp inline PixelPlayer logo + search shifted cleanly out of top-center */}
      <div data-tauri-drag-region className="flex items-center gap-3 min-w-0 flex-1">
        <div data-tauri-drag-region className="flex items-center gap-2 shrink-0">
          <PixelPlayerBadge variant={appIconVariant} />
          <span
            data-tauri-drag-region
            className="text-[13px] font-semibold tracking-tight text-[var(--md-sys-color-on-surface)]"
          >
            PixelPlayer
          </span>
        </div>

        {/* Desktop Back / Forward history arrows */}
        {!hideSearch && (
          <div className="flex items-center gap-0.5 ml-1 shrink-0">
            <button
              onClick={navigateBack}
              disabled={!canBack}
              className="w-6 h-6 rounded-full flex items-center justify-center text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
              title="Back (Alt+←)"
              aria-label="Navigate back"
            >
              <Icon name="rounded_arrow_back" className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={navigateForward}
              disabled={!canFwd}
              className="w-6 h-6 rounded-full flex items-center justify-center text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
              title="Forward (Alt+→)"
              aria-label="Navigate forward"
            >
              <Icon name="rounded_arrow_forward" className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {!hideSearch && (
          <div className="w-full max-w-[280px] ml-2">
            <div className="relative flex items-center">
              <Icon
                name="rounded_search"
                className="w-3.5 h-3.5 absolute left-2.5 text-[var(--md-sys-color-on-surface-variant)] pointer-events-none"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (e.target.value.trim()) setRoute("search");
                }}
                placeholder="Search library… (Ctrl+K)"
                className="w-full h-6 pl-8 pr-6 rounded-full text-[11.5px] bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-on-surface-variant)]/70 outline-none focus:ring-1 focus:ring-[var(--md-sys-color-primary)]/60 m3-surface-transition"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2 text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] cursor-pointer"
                  aria-label="Clear search"
                >
                  <Icon name="rounded_close" className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Right: Shortcuts + Mini-widget popout + Frameless window controls */}
      <div className="flex items-center h-full">
        <button
          onClick={() => setShortcutsOpen(true)}
          className="h-full w-9 flex items-center justify-center text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] transition-colors cursor-pointer text-[12px] font-bold"
          title="Keyboard Shortcuts (Ctrl+/ or F1)"
          aria-label="Keyboard shortcuts"
        >
          ?
        </button>
        <button
          onClick={() => void invoke("toggle_widget")}
          className="h-full w-9 flex items-center justify-center text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] transition-colors cursor-pointer"
          title="Toggle Floating Desktop Mini-Widget"
        >
          <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none">
            <rect x="1.5" y="2.5" width="13" height="11" rx="2.5" stroke="currentColor" strokeWidth="1.3" />
            <rect x="7.5" y="7.5" width="5" height="4" rx="1" fill="currentColor" />
          </svg>
        </button>
        <button
          onClick={() => void appWindow.minimize()}
          className="h-full w-11 flex items-center justify-center text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] transition-colors cursor-pointer"
          aria-label="Minimize"
        >
          <svg className="w-3 h-3" viewBox="0 0 12 12" fill="none">
            <path d="M2 6h8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
          </svg>
        </button>
        <button
          onClick={() => void appWindow.toggleMaximize()}
          className="h-full w-11 flex items-center justify-center text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] transition-colors cursor-pointer"
          aria-label={maximized ? "Restore" : "Maximize"}
        >
          {maximized ? (
            <svg className="w-3 h-3" viewBox="0 0 12 12" fill="none">
              <rect x="2.2" y="3.8" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.2" />
              <path d="M4.2 3.8V2.8a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H8.2" stroke="currentColor" strokeWidth="1.2" />
            </svg>
          ) : (
            <svg className="w-3 h-3" viewBox="0 0 12 12" fill="none">
              <rect x="2" y="2" width="8" height="8" rx="1.2" stroke="currentColor" strokeWidth="1.2" />
            </svg>
          )}
        </button>
        <button
          onClick={() => void appWindow.close()}
          className="h-full w-11 flex items-center justify-center text-[var(--md-sys-color-on-surface-variant)] hover:bg-[#E81123] hover:text-white transition-colors cursor-pointer"
          aria-label="Close"
        >
          <svg className="w-3 h-3" viewBox="0 0 12 12" fill="none">
            <path d="M2.5 2.5l7 7m0-7l-7 7" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </header>
  );
};
