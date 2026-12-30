import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Icon } from "../Icon";

export interface M3EMenuOption<T extends string> {
  value: T;
  label: string;
}

interface M3EMenuSelectProps<T extends string> {
  options: M3EMenuOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

/**
 * Authentic Material 3 Expressive pill dropdown menu (replaces raw browser `<select>`).
 */
export function M3EMenuSelect<T extends string>({
  options,
  value,
  onChange,
  className = "",
}: M3EMenuSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const active = options.find((o) => o.value === value) ?? options[0];

  return (
    <div ref={rootRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full h-9 pl-4 pr-3 rounded-full bg-[var(--md-sys-color-surface-container-highest)] hover:brightness-108 text-[12.5px] font-medium text-[var(--md-sys-color-on-surface)] inline-flex items-center justify-between gap-2 cursor-pointer transition-all active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]/50"
      >
        <span className="truncate">{active?.label ?? value}</span>
        <Icon
          name="rounded_keyboard_arrow_down"
          className={`w-4 h-4 opacity-75 transition-transform duration-200 ${open ? "rotate-180" : ""}`}
        />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.96 }}
            transition={{ duration: 0.14 }}
            className="absolute right-0 mt-1.5 min-w-[180px] max-h-60 overflow-y-auto no-scrollbar rounded-[20px] p-1.5 bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)]/25 shadow-2xl z-50 flex flex-col gap-0.5"
          >
            {options.map((opt) => {
              const selected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`h-8.5 px-3 rounded-xl text-left text-[12.5px] flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                    selected
                      ? "bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-semibold"
                      : "text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-on-surface)]/8"
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {selected && <Icon name="rounded_check" className="w-4 h-4 shrink-0" />}
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
