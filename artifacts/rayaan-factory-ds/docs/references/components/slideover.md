# SlideOver

- **Source:** `artifacts/rayaan-erp/src/components/SlideOver.tsx`, lines 1–47.
- **Public API:** `open`, `onClose`, `title`, `children`, optional `wide`.
- **Behavior:** right-side animated panel with backdrop dismissal and a close
  button; spring transition uses Framer Motion.
- **Style evidence:** narrow panel maxes at 32rem, wide at 48rem; full-height
  panel, fixed backdrop, header separator, and scrollable body.
- **Usage evidence:** create/edit forms across orders, finance, administration,
  and operations.
- **Dependencies:** React, Framer Motion, Lucide close icon, Button, token theme.
