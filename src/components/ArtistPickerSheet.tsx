import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { usePlayerStore } from "../store/usePlayerStore";
import { Icon } from "./Icon";

interface ArtistPickerSheetProps {
  open: boolean;
  artists: string[];
  onClose: () => void;
}

/** Direct port of PixelPlayer's `PlayerArtistPickerBottomSheet.kt`. */
export const ArtistPickerSheet: React.FC<ArtistPickerSheetProps> = ({ open, artists, onClose }) => {
  const { setPlayerExpanded, setRoute, setLibraryTab, setDetailView } = usePlayerStore();

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[76] bg-black/55 backdrop-blur-sm flex items-center justify-center p-6"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: 24, scale: 0.96, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            exit={{ y: 18, scale: 0.96, opacity: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-[28px] p-5 bg-[var(--md-sys-color-surface-container-high)] shadow-2xl"
          >
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display-expressive text-[20px]">Select Artist</h3>
              <button onClick={onClose} className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/15 cursor-pointer">
                <Icon name="rounded_close" className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-col gap-1.5">
              {artists.map((name) => (
                <button
                  key={name}
                  onClick={() => {
                    onClose();
                    setPlayerExpanded(false);
                    setRoute("library");
                    setLibraryTab("artists");
                    setDetailView({ kind: "artist", artist: name });
                  }}
                  className="h-11 px-4 rounded-2xl bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-primary-container)] text-left text-[13.5px] font-medium flex items-center gap-3 cursor-pointer transition-colors"
                >
                  <Icon name="rounded_artist" className="w-4 h-4 opacity-75" />
                  <span className="truncate">{name}</span>
                </button>
              ))}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
