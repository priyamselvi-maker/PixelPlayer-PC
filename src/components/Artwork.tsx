import React, { useEffect, useState } from "react";
import { artworkUrl } from "../lib/utils";
import { Icon } from "./Icon";

interface ArtworkProps {
  artHash: string | null | undefined;
  artVersion?: number;
  alt?: string;
  className?: string;
  iconClassName?: string;
}

export const Artwork: React.FC<ArtworkProps> = ({
  artHash,
  artVersion,
  alt = "",
  className = "w-12 h-12 rounded-xl",
  iconClassName = "w-1/2 h-1/2",
}) => {
  const [failed, setFailed] = useState(false);
  const url = artworkUrl(artHash, artVersion);

  // Reset error state whenever the track/artwork hash changes so a previous failure
  // never sticks onto a valid cover!
  useEffect(() => {
    setFailed(false);
  }, [url]);

  if (!url || failed) {
    return (
      <div
        role="img"
        aria-label={alt || "Album artwork placeholder"}
        className={`flex items-center justify-center bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface-variant)]/55 overflow-hidden shrink-0 select-none m3-surface-transition ${className}`}
      >
        <Icon name="ic_music_placeholder" className={iconClassName} />
      </div>
    );
  }

  return (
    <img
      src={url}
      alt=""
      aria-label={alt || undefined}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setFailed(true)}
      className={`object-cover bg-[var(--md-sys-color-surface-container-highest)] shrink-0 select-none ${className}`}
    />
  );
};
