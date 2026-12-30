import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { invoke } from "@tauri-apps/api/core";
import { usePlayerStore } from "../store/usePlayerStore";
import { Icon } from "./Icon";

const AUDIO_EXT_RE = /\.(flac|mp3|wav|m4a|aac|ogg|opus|aiff|alac)$/i;

/** Drag-and-drop external audio file handler overlay. */
export const ExternalDropOverlay: React.FC = () => {
  const [dragging, setDragging] = useState(false);
  const { showToast } = usePlayerStore();

  useEffect(() => {
    let depth = 0;
    const onEnter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      depth += 1;
      setDragging(true);
    };
    const onOver = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
    };
    const onLeave = () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const onDrop = async (e: DragEvent) => {
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const file = e.dataTransfer?.files?.[0] as (File & { path?: string }) | undefined;
      if (!file) return;
      if (!AUDIO_EXT_RE.test(file.name)) {
        showToast("Unsupported audio file format");
        return;
      }
      if (file.path) {
        try {
          await invoke("play_external_file", { path: file.path });
          showToast(`Playing ${file.name}`);
        } catch (err) {
          showToast(String(err));
        }
      } else {
        showToast("Add the folder in Music Management to index this file");
      }
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [showToast]);

  return (
    <AnimatePresence>
      {dragging && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[95] bg-[var(--md-sys-color-background)]/80 backdrop-blur-md flex items-center justify-center pointer-events-none"
        >
          <div className="px-10 py-8 rounded-[32px] border-2 border-dashed border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)]/35 text-center">
            <Icon name="rounded_audio_file" className="w-12 h-12 mx-auto mb-3 text-[var(--md-sys-color-primary)]" />
            <div className="font-display-expressive text-[24px]">Drop to Play Instantly</div>
            <p className="text-[12.5px] opacity-75 mt-1">FLAC · MP3 · WAV · M4A · OGG · OPUS</p>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
