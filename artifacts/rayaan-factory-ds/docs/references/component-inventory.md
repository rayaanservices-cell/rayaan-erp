# Rayaan ERP component inventory

Source: `artifacts/rayaan-erp/src/components/ui.tsx` and
`artifacts/rayaan-erp/src/components/SlideOver.tsx`.

The ERP's active shared library is the tailored `ui.tsx` module. The separate
generated `components/ui/` shadcn folder is not used by product screens as the
shared library and is excluded from this inventory.

| Rank | Family | Reference | Evidence of use | Chunk | Status |
|---:|---|---|---|---:|---|
| 1 | Button | `components/button.md` | 11 consumer files: actions across admin, payments, dashboard, dispatch, expenses, GST, login, orders, production, users, and vendor ledger. | 1 | implemented |
| 2 | Card | `components/card.md` | 11 consumer files: shared surfaces across the dashboard, registers, admin, orders, production, and login. | 1 | implemented |
| 3 | Badge | `components/badge.md` | 11 consumer files: status and category labels across orders, finance, stock activity, admin, and production. | 1 | implemented |
| 4 | Table | `components/table.md` | 11 consumer files: operational data in orders, stock, finance, users, and production. | 1 | implemented |
| 5 | Input | `components/input.md` | 10 consumer files: text, numeric, date, and search fields across order and finance forms. | 1 | implemented |
| 6 | Label | `components/label.md` | 10 consumer files: form labels across orders, finance, admin, production, users, and login. | 2 | implemented |
| 7 | SlideOver | `components/slideover.md` | 9 consumer files: animated create/edit panels across admin, finance, orders, and operations. | 2 | implemented |
| 8 | Select | `components/select.md` | 8 consumer files: native choices across order, machine, finance, admin, and production forms. | 2 | implemented |

## Chunk plan

- **Chunk 1 (pilot):** Button, Card, Badge, Table, Input.
- **Chunk 2:** Label, SlideOver, Select. SlideOver uses the Button family from
  the pilot. User approved completion after previewing chunk 1.

## Source boundaries

`cn`, `formatINR`, and `formatDate` are exports from the same source module but
are utilities rather than visual component families. The formatters are
application-specific and are not copied into this visual library.
