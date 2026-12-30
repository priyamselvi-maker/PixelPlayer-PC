interface M3EConnectedOption<T extends string> {
  id: T;
  label: string;
}

interface M3EConnectedGroupProps<T extends string> {
  options: M3EConnectedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

/**
 * Android Material 3 Expressive Connected Pill Group:
 * - ZERO sharp 90° corners anywhere!
 * - Soft rounded outer capsule track (`rounded-full` / 22px)
 * - Unselected segments remain softly rounded pills (`14px` corners)
 * - Active segment morphs smoothly to a full bright primary capsule (`9999px`)
 */
export function M3EConnectedGroup<T extends string>({
  options,
  value,
  onChange,
  className = "",
}: M3EConnectedGroupProps<T>) {
  return (
    <div
      className={`inline-flex flex-wrap items-center gap-1 p-1 rounded-[22px] bg-[var(--md-sys-color-surface-container-highest)]/70 m3-surface-transition ${className}`}
    >
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={`h-9 px-4 rounded-full text-[12.5px] transition-all duration-200 cursor-pointer active:scale-[0.94] whitespace-nowrap ${
              active
                ? "bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] font-semibold shadow-sm"
                : "bg-transparent text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] font-medium"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
