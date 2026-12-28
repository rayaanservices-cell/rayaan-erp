# Select

- **Source:** `artifacts/rayaan-erp/src/components/ui.tsx`, lines 61–75.
- **Public API:** native select props and a forwarded ref; options remain native
  `<option>` children.
- **Behavior:** browser-native keyboard and selection behavior.
- **Style evidence:** 40px height, rounded border, card background, focus ring,
  and native chevron hidden for a consistent surface.
- **Usage evidence:** filters and form choices in orders, machines, finance,
  administration, and production.
- **Dependencies:** React, `cn` utility, generated token theme.
