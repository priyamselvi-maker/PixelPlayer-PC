import React from "react";

interface M3ESegmentedGroupProps {
  title?: string;
  children: React.ReactNode;
  className?: string;
}

/**
 * Android Material 3 Expressive grouped settings stack:
 * - Tight 3px vertical gap
 * - 24px outer corners on first/last item, 8px inner corners between rows
 * - Standalone single item uses 24px all around
 */
export const M3ESegmentedGroup: React.FC<M3ESegmentedGroupProps> = ({
  title,
  children,
  className = "",
}) => {
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <div className={`mb-5 ${className}`}>
      {title && (
        <h3 className="text-[12px] font-bold tracking-wide text-[var(--md-sys-color-primary)] px-4 mb-2">
          {title}
        </h3>
      )}
      <div className="flex flex-col gap-[3px]">
        {items.map((child, idx) => {
          const isFirst = idx === 0;
          const isLast = idx === items.length - 1;
          const radius =
            items.length === 1
              ? "24px"
              : isFirst
                ? "24px 24px 8px 8px"
                : isLast
                  ? "8px 8px 24px 24px"
                  : "8px";
          return (
            <div
              key={idx}
              style={{ borderRadius: radius }}
              className="bg-[var(--md-sys-color-surface-container)] px-5 py-3.5 m3-surface-transition overflow-hidden"
            >
              {child}
            </div>
          );
        })}
      </div>
    </div>
  );
};
