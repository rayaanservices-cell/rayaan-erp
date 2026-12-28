# Consuming Rayaan Factory ERP Design System in web apps

Read `artifacts/rayaan-factory-ds/docs/AGENTS.md` first. This guide covers
React/Vite and other shadcn/Tailwind web consumers. If the app already contains
a local theme or component library, also read
`artifacts/rayaan-factory-ds/docs/migrating-web.md` before writing UI.

## Theme

Import this package's theme once from the app's main CSS:

```css
@import "@workspace/rayaan-factory-ds/styles.css";
```

`styles.css` already imports Tailwind, its plugins, and this package's token
theme. It also registers this package's component sources. Do not add a separate
Tailwind import or a `node_modules` source path in a Tailwind v4 consumer.
Tailwind v3 consumers keep their existing `@tailwind` directives and add
`node_modules/@workspace/rayaan-factory-ds/src/components` to `content`.

## Components and helpers

Import provided primitives and `cn` directly from this package:

```tsx
import { Badge } from "@workspace/rayaan-factory-ds/components/ui/badge";
import { Button } from "@workspace/rayaan-factory-ds/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@workspace/rayaan-factory-ds/components/ui/card";
import { Input } from "@workspace/rayaan-factory-ds/components/ui/input";
import { Label } from "@workspace/rayaan-factory-ds/components/ui/label";
import { Select } from "@workspace/rayaan-factory-ds/components/ui/select";
import { SlideOver } from "@workspace/rayaan-factory-ds/components/ui/slideover";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/rayaan-factory-ds/components/ui/table";
import { cn } from "@workspace/rayaan-factory-ds/lib/utils";
```

Use the package component whenever it provides the required family. Keep
product-specific compositions in the app, but compose them from package
primitives rather than recreating those primitives locally.

The component families provided are Button, Card, Badge, Table, Input, Label,
Select, and SlideOver. See `docs/references/component-inventory.md` for source
scope and `src/preview/demos/` for live examples.

## Verify

After wiring the workspace dependency, import and render
`@workspace/rayaan-factory-ds/components/ui/button`. Run the app's typecheck
and dev server. The import must resolve and the Button must use this package's
theme before broader UI work begins.

## Ongoing rules

- Keep one source of theme variables.
- Import package-provided primitives and helpers from the package path.
- Add reusable product-agnostic components to this package first.
- For a non-shadcn app, use the tokens as the source of truth and adapt existing
  components to the token CSS variables without copying token values.
