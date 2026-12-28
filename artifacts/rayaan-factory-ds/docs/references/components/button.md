# Button

- **Source:** `artifacts/rayaan-erp/src/components/ui.tsx`, lines 20–42.
- **Public API:** native button props plus `variant` (`default`, `outline`,
  `ghost`, `destructive`) and `size` (`default`, `sm`, `lg`, `icon`).
- **Behavior:** native button semantics, forwarded ref, focus-visible ring,
  disabled pointer/opacity treatment.
- **Style evidence:** 40px default height, small 32px and large 48px heights;
  primary and destructive variants use subtle shadow; outline and ghost use
  theme surfaces.
- **Usage evidence:** repeated primary, outline, ghost, destructive, and icon
  actions throughout order, finance, admin, login, and dashboard pages.
- **Dependencies:** React, `cn` utility, generated token theme.
