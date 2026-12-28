# Input

- **Source:** `artifacts/rayaan-erp/src/components/ui.tsx`, lines 44–59.
- **Public API:** native input props and a forwarded ref; preserves the native
  `type`.
- **Behavior:** native file input styling and disabled states; keyboard focus
  receives the theme ring.
- **Style evidence:** 40px height, 12px horizontal padding, rounded border, card
  background, and muted placeholder.
- **Usage evidence:** search, text, amount, numeric, date, and form inputs.
- **Dependencies:** React, `cn` utility, generated token theme.
