/* GENERATED FROM tokens.json -- DO NOT EDIT. Run scripts/build-tokens.mjs. */
// Portable design tokens (colors as hex). Web consumes the theme via
// src/index.css; mobile (Expo) and any other platform import this object so the
// whole product shares one source of truth.
export const tokens = {
  "color": {
    "light": {
      "background": "#f8fafc",
      "foreground": "#0f1729",
      "border": "#e1e7ef",
      "card": "#ffffff",
      "cardForeground": "#0f1729",
      "popover": "#ffffff",
      "popoverForeground": "#0f1729",
      "primary": "#6419e6",
      "primaryForeground": "#f8fafc",
      "secondary": "#e1e7ef",
      "secondaryForeground": "#0f1729",
      "muted": "#e1e7ef",
      "mutedForeground": "#65758b",
      "accent": "#e1e7ef",
      "accentForeground": "#0f1729",
      "destructive": "#ef4343",
      "destructiveForeground": "#ffffff",
      "input": "#e1e7ef",
      "ring": "#6419e6",
      "chart1": "#10b981",
      "chart2": "#f43f5e",
      "chart3": "#3b82f6",
      "chart4": "#a855f7",
      "chart5": "#f59e0b",
      "sidebar": "#0f1729",
      "sidebarForeground": "#f8fafc",
      "sidebarBorder": "#1d283a",
      "sidebarPrimary": "#6419e6",
      "sidebarPrimaryForeground": "#f8fafc",
      "sidebarAccent": "#1d283a",
      "sidebarAccentForeground": "#f8fafc",
      "sidebarRing": "#a78bfa"
    },
    "dark": {
      "background": "#0b1020",
      "foreground": "#f8fafc",
      "border": "#27334a",
      "card": "#111a2d",
      "cardForeground": "#f8fafc",
      "popover": "#101827",
      "popoverForeground": "#f8fafc",
      "primary": "#a78bfa",
      "primaryForeground": "#1b1134",
      "secondary": "#202b40",
      "secondaryForeground": "#e2e8f0",
      "muted": "#1b2638",
      "mutedForeground": "#a5b4c5",
      "accent": "#25334c",
      "accentForeground": "#f8fafc",
      "destructive": "#7f1d1d",
      "destructiveForeground": "#fee2e2",
      "input": "#324057",
      "ring": "#a78bfa",
      "chart1": "#34d399",
      "chart2": "#fb7185",
      "chart3": "#60a5fa",
      "chart4": "#c084fc",
      "chart5": "#fbbf24",
      "sidebar": "#080e1b",
      "sidebarForeground": "#e2e8f0",
      "sidebarBorder": "#1e293b",
      "sidebarPrimary": "#a78bfa",
      "sidebarPrimaryForeground": "#1b1134",
      "sidebarAccent": "#17243b",
      "sidebarAccentForeground": "#f8fafc",
      "sidebarRing": "#a78bfa"
    }
  },
  "fontFamily": {
    "sans": [
      "Plus Jakarta Sans",
      "sans-serif"
    ],
    "serif": [
      "Georgia",
      "serif"
    ],
    "mono": [
      "Spline Sans Mono",
      "monospace"
    ]
  },
  "radius": "0.5rem",
  "spacing": "0.25rem"
} as const;

export type Tokens = typeof tokens;
export default tokens;
