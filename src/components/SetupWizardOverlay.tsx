import React, { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { AnimatePresence, motion } from "framer-motion";
import { usePlayerStore } from "../store/usePlayerStore";
import { ProfileAvatar } from "./m3e/ProfileAvatar";
import { M3EConnectedGroup } from "./m3e/M3EConnectedGroup";

interface SetupWizardOverlayProps {
  open: boolean;
  onClose: () => void;
}

export const SetupWizardOverlay: React.FC<SetupWizardOverlayProps> = ({ open: isOpen, onClose }) => {
  const { prefs, updatePrefs, addFolderAndScan, folders, showToast } = usePlayerStore();
  const [step, setStep] = useState(0);

  const pickAvatar = async () => {
    try {
      const sel = await open({
        multiple: false,
        filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }],
      });
      if (typeof sel === "string") {
        const url = await invoke<string>("save_profile_avatar", { imagePath: sel });
        updatePrefs({ localProfile: { ...prefs.localProfile, avatarUrl: url } });
        showToast("Profile avatar updated");
      }
    } catch (e) {
      showToast(String(e));
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[80] bg-[var(--md-sys-color-background)]/92 backdrop-blur-xl flex items-center justify-center p-6"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ type: "spring", stiffness: 360, damping: 30 }}
            className="w-full max-w-lg rounded-[32px] p-8 bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]/25 shadow-2xl flex flex-col items-center text-center"
          >
            {/* Brand Squircle */}
            <div className="w-16 h-16 rounded-[20px] bg-[#EEFFE7] flex items-center justify-center text-[#26512B] text-[30px] font-bold shadow-md mb-4">
              ♪
            </div>

            {step === 0 && (
              <>
                <h1 className="font-display-expressive text-[32px] text-[var(--md-sys-color-on-surface)] mb-2">
                  Welcome to PixelPlayer
                </h1>
                <p className="text-[13.5px] text-[var(--md-sys-color-on-surface-variant)] max-w-sm leading-relaxed mb-7">
                  Material 3 Expressive offline music player powered by Rust, Symphonia, Opus, CPAL &amp; dynamic HCT theming.
                </p>
                <button
                  onClick={() => setStep(1)}
                  className="h-12 px-8 rounded-full text-[14px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] shadow-md active:scale-95 transition-transform cursor-pointer"
                >
                  Get Started
                </button>
              </>
            )}

            {step === 1 && (
              <>
                <h2 className="font-display-expressive text-[26px] mb-1">Your Profile</h2>
                <p className="text-[12px] text-[var(--md-sys-color-on-surface-variant)] mb-5">
                  Stored 100% locally for Home greetings, Recaps &amp; Share cards.
                </p>
                <ProfileAvatar size={76} className="mb-3" />
                <button
                  onClick={() => void pickAvatar()}
                  className="h-8 px-4 rounded-full text-[12px] font-medium bg-[var(--md-sys-color-surface-container-highest)] mb-4 cursor-pointer"
                >
                  Choose Avatar Image
                </button>
                <input
                  type="text"
                  value={prefs.localProfile.displayName}
                  onChange={(e) => updatePrefs({ localProfile: { ...prefs.localProfile, displayName: e.target.value } })}
                  placeholder="Your display name"
                  className="w-full max-w-xs h-11 px-4 rounded-full text-center text-[14px] bg-[var(--md-sys-color-surface-container-highest)] outline-none mb-6"
                />
                <div className="flex gap-2.5 justify-center">
                  <button onClick={() => setStep(0)} className="h-10 px-5 rounded-full text-[13px] bg-[var(--md-sys-color-surface-container-high)] cursor-pointer">Back</button>
                  <button onClick={() => setStep(2)} className="h-10 px-7 rounded-full text-[13px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer">Continue</button>
                </div>
              </>
            )}

            {step === 2 && (
              <>
                <h2 className="font-display-expressive text-[26px] mb-1">Music &amp; Theme</h2>
                <p className="text-[12px] text-[var(--md-sys-color-on-surface-variant)] mb-5">
                  Pick your appearance mode and add a local music folder.
                </p>
                <div className="mb-5">
                  <M3EConnectedGroup
                    value={prefs.themeMode}
                    onChange={(v) => updatePrefs({ themeMode: v })}
                    options={[
                      { id: "dark", label: "Dark" },
                      { id: "amoled", label: "AMOLED" },
                      { id: "light", label: "Light" },
                    ]}
                  />
                </div>
                <button
                  onClick={() => void (async () => {
                    const sel = await open({ directory: true, multiple: false, title: "Add Music Folder" });
                    if (typeof sel === "string" && sel.length > 0) await addFolderAndScan(sel);
                  })()}
                  className="h-10 px-6 rounded-full text-[13px] font-semibold bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] mb-2 cursor-pointer"
                >
                  + Add Music Folder ({folders.length} added)
                </button>
                <div className="flex gap-2.5 justify-center mt-5">
                  <button onClick={() => setStep(1)} className="h-10 px-5 rounded-full text-[13px] bg-[var(--md-sys-color-surface-container-high)] cursor-pointer">Back</button>
                  <button
                    onClick={() => {
                      updatePrefs({ hasCompletedSetup: true });
                      void import("@tauri-apps/api/core").then(({ invoke }) => invoke("mark_setup_completed")).catch(() => {});
                      onClose();
                    }}
                    className="h-10 px-8 rounded-full text-[13px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] shadow-md cursor-pointer"
                  >
                    Start Listening
                  </button>
                </div>
              </>
            )}

            <div className="flex gap-1.5 mt-6">
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  className={`h-1.5 rounded-full transition-all ${
                    i === step ? "w-6 bg-[var(--md-sys-color-primary)]" : "w-1.5 bg-[var(--md-sys-color-outline-variant)]"
                  }`}
                />
              ))}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
