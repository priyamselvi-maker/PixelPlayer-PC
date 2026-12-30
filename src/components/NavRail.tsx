import React from "react";
import { motion } from "framer-motion";
import { usePlayerStore } from "../store/usePlayerStore";
import { getStrings } from "../lib/i18n";
import type { NavRoute, ThemeMode } from "../lib/types";
import { Icon } from "./Icon";

const MAIN_ITEMS: { id: NavRoute; label: string; icon: string; activeIcon: string }[] = [
  { id: "home", label: "Home", icon: "rounded_home", activeIcon: "home_rounded_filled" },
  { id: "search", label: "Search", icon: "rounded_search", activeIcon: "rounded_search" },
  { id: "library", label: "Library", icon: "rounded_library_music", activeIcon: "round_library_music" },
  { id: "stats", label: "Stats", icon: "rounded_monitoring", activeIcon: "rounded_monitoring" },
];

export const NavRail: React.FC = () => {
  const {
    route,
    setRoute,
    libraryTab,
    setLibraryTab,
    railExpanded,
    toggleRail,
    themeMode,
    setThemeMode,
    prefs,
  } = usePlayerStore();
  const s = getStrings(prefs.language);
  const labelFor = (id: NavRoute, fallback: string) =>
    id in s ? (s as unknown as Record<string, string>)[id] : fallback;

  const cycleTheme = () => {
    const order: ThemeMode[] = ["dark", "amoled", "light"];
    const next = order[(order.indexOf(themeMode) + 1) % order.length];
    setThemeMode(next);
  };

  const themeIcon =
    themeMode === "light"
      ? "rounded_light_mode"
      : themeMode === "amoled"
        ? "rounded_contrast"
        : "rounded_dark_mode";

  const isSettings = route === "settings" || route === "equalizer";

  return (
    <motion.aside
      initial={false}
      animate={{ width: railExpanded ? 196 : 74 }}
      transition={{ type: "spring", stiffness: 380, damping: 34 }}
      className="h-full shrink-0 flex flex-col justify-between py-4 px-2.5 bg-[var(--md-sys-color-surface-container-low)]/85 border-r border-[var(--md-sys-color-outline-variant)]/12 m3-surface-transition overflow-hidden"
    >
      {/* Top: Collapse Toggle + Calm Primary Nav */}
      <div className="flex flex-col gap-3">
        <div className={`flex items-center ${railExpanded ? "justify-between px-2" : "justify-center"}`}>
          {railExpanded && (
            <span className="font-display-expressive text-[18px] text-[var(--md-sys-color-on-surface)] tracking-tight">
              PixelPlayer
            </span>
          )}
          <button
            onClick={toggleRail}
            className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] transition-colors cursor-pointer"
            title={railExpanded ? "Collapse rail" : "Expand rail"}
          >
            <Icon
              name={railExpanded ? "rounded_arrow_back" : "rounded_arrow_forward"}
              className="w-4 h-4"
            />
          </button>
        </div>

        <nav className="flex flex-col gap-1.5 mt-1">
          {MAIN_ITEMS.map((item) => {
            const active = route === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setRoute(item.id)}
                className={`relative flex items-center gap-3 rounded-full h-11 cursor-pointer transition-all active:scale-[0.95] ${
                  railExpanded ? "px-4 w-full justify-start" : "w-13 mx-auto justify-center"
                } ${
                  active
                    ? "text-[var(--md-sys-color-on-primary-container)] font-semibold"
                    : "text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-on-surface)]/6 hover:text-[var(--md-sys-color-on-surface)]"
                }`}
                title={labelFor(item.id, item.label)}
              >
                {active && (
                  <motion.div
                    layoutId="nav-active-pill"
                    transition={{ type: "spring", stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-full bg-[var(--md-sys-color-primary-container)] m3-surface-transition shadow-xs"
                  />
                )}
                <Icon
                  name={active ? item.activeIcon : item.icon}
                  className="w-5 h-5 relative z-10"
                />
                {railExpanded && (
                  <span className="text-[13.5px] relative z-10 whitespace-nowrap">
                    {labelFor(item.id, item.label)}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Quick Access shortcuts when expanded (desktop convenience inspired by PixelPlayerDesktop) */}
        {railExpanded && (
          <div className="mt-3 pt-3 border-t border-[var(--md-sys-color-outline-variant)]/15 flex flex-col gap-0.5 px-1">
            <span className="px-3 mb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--md-sys-color-on-surface-variant)]/70">
              Quick Access
            </span>
            {(
              [
                { tab: "favorites", label: "Liked", icon: "round_favorite" },
                { tab: "albums", label: "Albums", icon: "rounded_album" },
                { tab: "artists", label: "Artists", icon: "rounded_artist" },
                { tab: "playlists", label: "Playlists", icon: "rounded_playlist_play" },
                { tab: "folders", label: "Folders", icon: "rounded_folder" },
              ] as const
            ).map((q) => {
              const active = route === "library" && libraryTab === q.tab;
              return (
                <button
                  key={q.tab}
                  onClick={() => {
                    setLibraryTab(q.tab);
                    setRoute("library");
                  }}
                  className={`h-8.5 px-3 rounded-full flex items-center gap-2.5 text-[12.5px] transition-colors cursor-pointer ${
                    active
                      ? "bg-[var(--md-sys-color-secondary-container)]/80 text-[var(--md-sys-color-on-secondary-container)] font-semibold"
                      : "text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-on-surface)]/6 hover:text-[var(--md-sys-color-on-surface)]"
                  }`}
                >
                  <Icon name={q.icon} className="w-4 h-4 shrink-0 opacity-80" />
                  <span className="truncate">{q.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom: Pinned Settings + Minimal Theme Icon Toggle */}
      <div className="flex flex-col gap-1.5">
        <button
          onClick={() => setRoute("settings")}
          className={`relative flex items-center gap-3 rounded-full h-11 cursor-pointer transition-all active:scale-[0.95] ${
            railExpanded ? "px-4 w-full justify-start" : "w-13 mx-auto justify-center"
          } ${
            isSettings
              ? "text-[var(--md-sys-color-on-primary-container)] font-semibold"
              : "text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-on-surface)]/6 hover:text-[var(--md-sys-color-on-surface)]"
          }`}
          title="Settings"
        >
          {isSettings && (
            <motion.div
              layoutId="nav-active-pill"
              transition={{ type: "spring", stiffness: 420, damping: 32 }}
              className="absolute inset-0 rounded-full bg-[var(--md-sys-color-primary-container)] m3-surface-transition shadow-xs"
            />
          )}
          <Icon name="rounded_settings" className="w-5 h-5 relative z-10" />
          {railExpanded && (
            <span className="text-[13.5px] relative z-10 whitespace-nowrap">
              {labelFor("settings", "Settings")}
            </span>
          )}
        </button>

        <button
          onClick={cycleTheme}
          className={`flex items-center gap-3 h-9 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]/80 hover:text-[var(--md-sys-color-on-surface)] transition-all active:scale-[0.95] cursor-pointer ${
            railExpanded ? "px-4 w-full justify-start" : "w-10 mx-auto justify-center"
          }`}
          title={`Theme: ${themeMode} (click to cycle)`}
        >
          <Icon name={themeIcon} className="w-[17px] h-[17px] text-[var(--md-sys-color-primary)]" />
          {railExpanded && (
            <span className="text-[12px] font-medium capitalize opacity-80 whitespace-nowrap">
              {themeMode}
            </span>
          )}
        </button>
      </div>
    </motion.aside>
  );
};
