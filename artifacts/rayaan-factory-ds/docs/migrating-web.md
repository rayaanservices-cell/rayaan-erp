# Migrating web UI to Rayaan Factory ERP Design System

Read `artifacts/rayaan-factory-ds/docs/AGENTS.md` and
`artifacts/rayaan-factory-ds/docs/consuming-web.md` first. Use this guide
when a web app, including a fresh scaffold, already has local theme or component
copies.

## Replace the local theme

Replace the app's Tailwind/theme setup with the package import from the web
consumption guide.

- Remove the app's own `@import "tailwindcss"`, plugin imports, and generated
  `:root` / `.dark` token definitions.
- Keep app-specific CSS that is not a theme or package-provided primitive.
- Keep Tailwind v3 directives and configure its package component source as
  described in the web consumption guide.

## Rewrite imports

Rewrite every local import for a module this package provides:

- `@/components/ui/<name>` →
  `@workspace/rayaan-factory-ds/components/ui/<name>`
- `@/lib/utils` (`cn`) → `@workspace/rayaan-factory-ds/lib/utils`

This ERP's existing shared module groups Button, Input, Select, Label, Card,
Badge, and Table in one `components/ui.tsx` file. Split its named imports by
family into the package paths above. Move `SlideOver` imports to
`@workspace/rayaan-factory-ds/components/ui/slideover`. Keep app-specific
formatters such as `formatINR` and `formatDate` in the ERP; they are not part of
the visual system.

Judge component ownership by the imported module, not by the file doing the
import. App-specific components may remain local, but they must import shared
primitives from this package.

## Delete superseded files

- Delete package-provided files from the app's `src/components/ui/`; remove the
  directory if it becomes empty.
- Delete local `src/lib/utils.ts` when it only provided `cn`.
- Keep any local helper or component that the package does not provide.
- Remove dependencies used only by the deleted local component library when the
  design-system package already supplies them transitively.

## Verify migration

Grep for imports from the old aggregate UI module and local `cn` helper. Every
remaining match must refer to an app-specific helper or a component not provided
by this package. Run typecheck and the dev server after deleting local copies.

Migration is complete when no package-provided component, `cn`, or theme token
block remains duplicated locally.
