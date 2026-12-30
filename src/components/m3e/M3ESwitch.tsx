import React from "react";
import { motion } from "framer-motion";
import { Icon } from "../Icon";

interface M3ESwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel?: string;
}

/**
 * Authentic Android Material 3 Expressive Capsule Switch:
 * - 52x32px rounded-full capsule track
 * - OFF: 2px outline + 16px circular thumb
 * - ON: filled primary + 24px circular thumb with check icon & spring motion
 */
export const M3ESwitch: React.FC<M3ESwitchProps> = ({ checked, onChange, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    onClick={() => onChange(!checked)}
    className="relative w-[52px] h-[32px] rounded-full shrink-0 cursor-pointer flex items-center transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]/50"
    style={{
      backgroundColor: checked
        ? "var(--md-sys-color-primary)"
        : "var(--md-sys-color-surface-container-highest)",
      border: checked
        ? "2px solid var(--md-sys-color-primary)"
        : "2px solid var(--md-sys-color-outline)",
    }}
  >
    <motion.span
      animate={{
        x: checked ? 22 : 6,
        width: checked ? 24 : 16,
        height: checked ? 24 : 16,
      }}
      transition={{ type: "spring", stiffness: 520, damping: 32 }}
      className="rounded-full flex items-center justify-center shadow-sm"
      style={{
        backgroundColor: checked
          ? "var(--md-sys-color-on-primary)"
          : "var(--md-sys-color-outline)",
        color: "var(--md-sys-color-primary)",
      }}
    >
      {checked && <Icon name="rounded_check" className="w-4 h-4" />}
    </motion.span>
  </button>
);
