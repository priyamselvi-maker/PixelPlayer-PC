import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Icon } from "./Icon";

interface ShortcutEntry {
  title: string;
  desc?: string;
  combos: string[][];
}

interface ShortcutGroup {
  category: string;
  icon: string;
  items: ShortcutEntry[];
}

const GROUPS: ShortcutGroup[] = [
  {
    category: "Playback",
    icon: "rounded_play_arrow_filled",
    items: [
      { title: "Play / Pause", combos: [["Space"]] },
      { title: "Next Track", combos: [["Ctrl", "→"]] },
      { title: "Previous Track", combos: [["Ctrl", "←"]] },
      { title: "Seek Forward (+5s)", combos: [["→"]] },
      { title: "Seek Backward (−5s)", combos: [["←"]] },
      { title: "Toggle Shuffle", combos: [["Ctrl", "S"]] },
      { title: "Cycle Repeat Mode", combos: [["Ctrl", "R"]] },
      { title: "Toggle Favorite", combos: [["L"]] },
    ],
  },
  {
    category: "Volume",
    icon: "rounded_volume_down",
    items: [
      { title: "Volume Up (+5%)", combos: [["Ctrl", "↑"]] },
      { title: "Volume Down (−5%)", combos: [["Ctrl", "↓"]] },
      { title: "Mute / Unmute", combos: [["M"]] },
    ],
  },
  {
    category: "Navigation & Window",
    icon: "rounded_library_music",
    items: [
      { title: "Search Library", combos: [["Ctrl", "K"]] },
      { title: "Toggle Queue Panel", combos: [["Ctrl", "Q"], ["Alt", "Q"]] },
      { title: "Navigate Back", combos: [["Alt", "←"]] },
      { title: "Navigate Forward", combos: [["Alt", "→"]] },
      { title: "Toggle Mini-Widget", combos: [["Ctrl", "Shift", "M"]] },
      { title: "StandBy Mode", combos: [["F11"]] },
      { title: "Close Overlay / Back", combos: [["Esc"]] },
      { title: "Keyboard Shortcuts", combos: [["Ctrl", "/"], ["F1"]] },
    ],
  },
];

interface ShortcutsDialogProps {
  open: boolean;
  onClose: () => void;
}

export const ShortcutsDialog: React.FC<ShortcutsDialogProps> = ({ open, onClose }) => (
  <AnimatePresence>
    {open && (
      <motion.div
        key="shortcuts-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.16 }}
        className="fixed inset-0 z-[80] bg-black/55 backdrop-blur-md flex items-center justify-center p-6"
        onClick={onClose}
      >
        <motion.div
          key="shortcuts-card"
          initial={{ opacity: 0, scale: 0.94, y: 14 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 10 }}
          transition={{ type: "spring", stiffness: 420, damping: 32 }}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-[660px] max-h-[82vh] flex flex-col rounded-[28px] bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)]/25 shadow-2xl overflow-hidden"
        >
          {/* Header */}
          <div className="px-6 pt-5 pb-4 flex items-center justify-between gap-4 border-b border-[var(--md-sys-color-outline-variant)]/15 shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] flex items-center justify-center">
                <Icon name="rounded_tune" className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display-expressive text-[20px] text-[var(--md-sys-color-on-surface)] leading-tight">
                  Keyboard Shortcuts
                </h2>
                <p className="text-[12px] text-[var(--md-sys-color-on-surface-variant)]">
                  Press Ctrl+/ or F1 anytime to open this guide
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="w-9 h-9 rounded-full flex items-center justify-center bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] cursor-pointer"
              aria-label="Close shortcuts"
            >
              <Icon name="rounded_close" className="w-4 h-4" />
            </button>
          </div>

          {/* Groups */}
          <div className="flex-1 overflow-y-auto no-scrollbar px-6 py-4 space-y-5">
            {GROUPS.map((group) => (
              <div key={group.category}>
                <div className="flex items-center gap-2 mb-2 px-1">
                  <Icon name={group.icon} className="w-4 h-4 text-[var(--md-sys-color-primary)]" />
                  <h3 className="text-[12px] font-semibold uppercase tracking-wider text-[var(--md-sys-color-primary)]">
                    {group.category}
                  </h3>
                </div>
                <div className="flex flex-col gap-[2px]">
                  {group.items.map((item, idx) => {
                    const isFirst = idx === 0;
                    const isLast = idx === group.items.length - 1;
                    return (
                      <div
                        key={item.title}
                        style={{
                          borderTopLeftRadius: isFirst ? 20 : 6,
                          borderTopRightRadius: isFirst ? 20 : 6,
                          borderBottomLeftRadius: isLast ? 20 : 6,
                          borderBottomRightRadius: isLast ? 20 : 6,
                        }}
                        className="px-4 py-2.5 bg-[var(--md-sys-color-surface-container)] flex items-center justify-between gap-4"
                      >
                        <span className="text-[13px] font-medium text-[var(--md-sys-color-on-surface)]">
                          {item.title}
                        </span>
                        <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                          {item.combos.map((combo, ci) => (
                            <React.Fragment key={ci}>
                              {ci > 0 && (
                                <span className="text-[10.5px] opacity-50">or</span>
                              )}
                              <div className="flex items-center gap-1">
                                {combo.map((key) => (
                                  <kbd
                                    key={key}
                                    className="px-2 py-0.5 rounded-[8px] text-[11px] font-semibold bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] border border-[var(--md-sys-color-outline-variant)]/30 shadow-xs"
                                  >
                                    {key}
                                  </kbd>
                                ))}
                              </div>
                            </React.Fragment>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* Footer */}
          <div className="px-6 py-3.5 border-t border-[var(--md-sys-color-outline-variant)]/15 flex justify-end shrink-0">
            <button
              onClick={onClose}
              className="h-9 px-5 rounded-full bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] text-[13px] font-semibold hover:brightness-110 active:scale-95 transition-all cursor-pointer"
            >
              Got it
            </button>
          </div>
        </motion.div>
      </motion.div>
    )}
  </AnimatePresence>
);
