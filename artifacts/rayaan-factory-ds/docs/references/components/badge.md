# Badge

- **Source:** `artifacts/rayaan-erp/src/components/ui.tsx`, lines 116–138.
- **Public API:** `variant` (`default`, `secondary`, `destructive`, `outline`,
  `success`, `warning`, `info`, `purple`) plus native div props.
- **Behavior:** inline-flex rounded pill with a border and compact bold text.
- **Style evidence:** semantic variants use lightly tinted backgrounds and
  readable semantic foregrounds; primary and secondary use theme roles.
- **Usage evidence:** order and invoice status, role labels, production states,
  and stock activity.
- **Dependencies:** React, `cn` utility, generated token theme.
