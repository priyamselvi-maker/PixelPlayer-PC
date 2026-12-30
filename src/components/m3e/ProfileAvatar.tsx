import React, { useEffect, useState } from "react";
import { usePlayerStore } from "../../store/usePlayerStore";

interface ProfileAvatarProps {
  size?: number;
  className?: string;
}

/**
 * Reusable M3 Expressive Local Listener Profile avatar.
 * Renders custom uploaded avatar from pxart://profile_avatar when present,
 * falling back cleanly to the configured emoji or display-name initial (never broken image icons!).
 */
export const ProfileAvatar: React.FC<ProfileAvatarProps> = ({ size = 44, className = "" }) => {
  const { prefs } = usePlayerStore();
  const [imgFailed, setImgFailed] = useState(false);
  const avatarUrl = prefs.localProfile.avatarUrl;

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const initial = (prefs.localProfile.displayName || "L").trim().charAt(0).toUpperCase() || "L";

  if (avatarUrl && !imgFailed) {
    return (
      <img
        src={avatarUrl}
        alt=""
        draggable={false}
        onError={() => setImgFailed(true)}
        style={{ width: size, height: size }}
        className={`rounded-full object-cover shrink-0 bg-[var(--md-sys-color-primary-container)] border border-[var(--md-sys-color-outline-variant)]/25 select-none ${className}`}
      />
    );
  }

  return (
    <div
      style={{ width: size, height: size, fontSize: Math.round(size * 0.48) }}
      className={`rounded-full flex items-center justify-center shrink-0 bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-bold select-none ${className}`}
    >
      {prefs.localProfile.avatarEmoji?.trim() || initial}
    </div>
  );
};
