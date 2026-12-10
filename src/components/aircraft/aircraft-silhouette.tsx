import { cn } from "@/lib/utils";

export type SilhouetteKind = "single" | "multi" | "helicopter" | "glider";

export function silhouetteKindFor(categoryClass?: string | null): SilhouetteKind {
  const v = (categoryClass ?? "").toLowerCase();
  if (v.includes("helicopter") || v.includes("rotor") || v.includes("gyro")) return "helicopter";
  if (v.includes("glider") || v.includes("sailplane")) return "glider";
  if (v.includes("multi")) return "multi";
  return "single";
}

/**
 * Clean top-down aviation silhouettes matched to aircraft category.
 * Replaces the generic airliner icon on cards without a photo.
 */
export function AircraftSilhouette({
  categoryClass,
  className,
}: {
  categoryClass?: string | null;
  className?: string;
}) {
  const kind = silhouetteKindFor(categoryClass);

  if (kind === "helicopter") {
    return (
      <svg
        viewBox="0 0 96 64"
        fill="none"
        aria-hidden="true"
        className={cn("shrink-0", className)}
      >
        <path
          d="M16 32h34c9 0 18-3.5 22-8.5 2-2.5 2-5.5 0-8-4-5-13-8.5-22-8.5H38"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          opacity="0.22"
        />
        <ellipse
          cx="58"
          cy="32"
          rx="14"
          ry="9"
          fill="currentColor"
          fillOpacity="0.12"
          stroke="currentColor"
          strokeWidth="1.75"
        />
        <path
          d="M44 32H18l-5-7m5 7l-4 6"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <line x1="34" y1="12" x2="82" y2="52" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
        <line x1="82" y1="12" x2="34" y2="52" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
        <circle cx="58" cy="32" r="3" fill="currentColor" />
      </svg>
    );
  }

  if (kind === "glider") {
    return (
      <svg
        viewBox="0 0 96 64"
        fill="none"
        aria-hidden="true"
        className={cn("shrink-0", className)}
      >
        {/* Long high-aspect sailplane wings */}
        <path
          d="M6 31.5L46 28h6l38 3.5-38 2.5h-6L6 31.5Z"
          fill="currentColor"
          fillOpacity="0.14"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        {/* Slender fuselage */}
        <path
          d="M49 12c2 0 3 6 3 18l-1.5 23h-3L46 30c0-12 1-18 3-18Z"
          fill="currentColor"
          fillOpacity="0.16"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        {/* T-tail */}
        <path d="M40 53h18" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      </svg>
    );
  }

  if (kind === "multi") {
    return (
      <svg
        viewBox="0 0 96 64"
        fill="none"
        aria-hidden="true"
        className={cn("shrink-0", className)}
      >
        {/* Twin piston wing */}
        <path
          d="M12 33l31-6h10l31 6-2 4.5-29-2.5H43l-29 2.5-2-4.5Z"
          fill="currentColor"
          fillOpacity="0.14"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        {/* Fuselage */}
        <path
          d="M48 11c2.8 0 4.5 5 4.5 14v13l-2.5 16h-4l-2.5-16V25c0-9 1.7-14 4.5-14Z"
          fill="currentColor"
          fillOpacity="0.16"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        {/* Twin engine nacelles + props */}
        <rect x="29" y="22" width="5" height="12" rx="2.5" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.4" />
        <rect x="62" y="22" width="5" height="12" rx="2.5" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.4" />
        <line x1="27" y1="20.5" x2="36" y2="20.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <line x1="60" y1="20.5" x2="69" y2="20.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        {/* Horizontal stabilizer */}
        <path d="M36 52l12-2 12 2-1.5 3H37.5L36 52Z" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
    );
  }

  // Default: GA single-engine aircraft (Cessna 172 / Piper Cherokee planform)
  return (
    <svg
      viewBox="0 0 96 64"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      {/* Straight tapered GA wing */}
      <path
        d="M12 31l31-4.5h10L84 31l-1.5 5.5-29.5-2H43l-29.5 2L12 31Z"
        fill="currentColor"
        fillOpacity="0.14"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      {/* Fuselage */}
      <path
        d="M48 11c2.5 0 4.2 4.5 4.2 13v13l-2.4 16.5h-3.6L43.8 37V24c0-8.5 1.7-13 4.2-13Z"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      {/* Nose propeller arc */}
      <line x1="41.5" y1="9.5" x2="54.5" y2="9.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      {/* Tailplane */}
      <path
        d="M36 52l12-2.2L60 52l-1.2 3.2H37.2L36 52Z"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}
