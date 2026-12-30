import React from "react";

interface M3SliderProps {
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (value: number) => void;
  className?: string;
  ariaLabel?: string;
  disabled?: boolean;
  style?: React.CSSProperties;
}

/**
 * Authentic Android Material 3 Expressive Thick Slider:
 * - Thick rounded active bar (12px tall) with outer capsule cap
 * - Subtle rounded inactive bar with end stop dot
 * - Crisp vertical pill handle (4.5px x 26px) cleanly separated by gaps on both sides
 * - Accessible transparent range input overlay for smooth 60fps mouse/touch/keyboard control
 */
export const M3Slider: React.FC<M3SliderProps> = ({
  min,
  max,
  step = 1,
  value,
  onChange,
  className = "w-44",
  ariaLabel,
  disabled = false,
  style,
}) => {
  const safeMin = Number.isFinite(min) ? min : 0;
  const safeMax = Number.isFinite(max) && max > safeMin ? max : safeMin + 1;
  const safeVal = Number.isFinite(value) ? Math.max(safeMin, Math.min(safeMax, value)) : safeMin;
  const pct = Math.max(0, Math.min(100, ((safeVal - safeMin) / (safeMax - safeMin)) * 100));

  return (
    <div
      className={`relative h-7 flex items-center select-none group ${disabled ? "opacity-40 pointer-events-none" : ""} ${className}`}
      style={style}
    >
      {/* Active thick rounded track */}
      <div
        className="absolute left-0 h-[12px] rounded-full bg-[var(--md-sys-color-primary)] transition-[width] duration-75"
        style={{ width: `max(0px, calc(${pct}% - 7px))` }}
      />

      {/* Inactive thick rounded track */}
      <div
        className="absolute right-0 h-[12px] rounded-full transition-[width] duration-75 flex items-center justify-end pr-[4px]"
        style={{
          width: `max(0px, calc(${100 - pct}% - 7px))`,
          backgroundColor: "color-mix(in srgb, var(--md-sys-color-primary) 20%, var(--md-sys-color-surface-container-highest))",
        }}
      >
        {/* Subtle M3 end stop dot */}
        <span className="w-1 h-1 rounded-full bg-[var(--md-sys-color-primary)] opacity-75" />
      </div>

      {/* Crisp vertical pill thumb with clean visual gap on both sides */}
      <div
        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[4.5px] h-[24px] rounded-full bg-[var(--md-sys-color-primary)] shadow-sm transition-[height,width] duration-150 group-hover:h-[26px] group-active:w-[5.5px] group-active:h-[27px] pointer-events-none"
        style={{ left: `${pct}%` }}
      />

      {/* Accessible native range input driving drag & keyboard seamlessly */}
      <input
        type="range"
        min={safeMin}
        max={safeMax}
        step={step}
        value={safeVal}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(e) => {
          const next = Number(e.target.value);
          if (Number.isFinite(next)) onChange(next);
        }}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer m-0"
      />
    </div>
  );
};
