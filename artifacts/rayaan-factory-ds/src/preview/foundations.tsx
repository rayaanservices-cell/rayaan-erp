import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Input } from '../components/ui/input';

const CORE_SWATCHES = [
  { name: 'Primary violet', className: 'bg-primary' },
  { name: 'Secondary slate', className: 'bg-secondary' },
  { name: 'Accent slate', className: 'bg-accent' },
] as const;

const SUPPORTING_SWATCHES = [
  { name: 'Background', className: 'border bg-background' },
  { name: 'Foreground', className: 'bg-foreground' },
  { name: 'Card', className: 'border bg-card' },
  { name: 'Muted', className: 'bg-muted' },
  { name: 'Destructive', className: 'bg-destructive' },
  { name: 'Sidebar', className: 'bg-sidebar' },
] as const;

const TYPE_SCALE = [
  { label: 'Page title', className: 'text-3xl font-bold tracking-tight' },
  { label: 'Section', className: 'text-xl font-semibold' },
  { label: 'Body', className: 'text-base' },
  { label: 'Label', className: 'text-sm font-medium' },
  { label: 'Caption', className: 'text-xs text-muted-foreground' },
] as const;

const SPACING_SCALE = [
  { label: '4', className: 'w-4' },
  { label: '8', className: 'w-8' },
  { label: '12', className: 'w-12' },
  { label: '16', className: 'w-16' },
  { label: '24', className: 'w-24' },
] as const;

const CHART_SWATCHES = [
  { label: 'Series 1', className: 'bg-chart-1' },
  { label: 'Series 2', className: 'bg-chart-2' },
  { label: 'Series 3', className: 'bg-chart-3' },
  { label: 'Series 4', className: 'bg-chart-4' },
  { label: 'Series 5', className: 'bg-chart-5' },
] as const;

function Swatch({ name, className }: { name: string; className: string }) {
  return (
    <div className="space-y-2">
      <div className={`h-16 rounded-lg ${className}`} />
      <p className="text-sm font-medium">{name}</p>
    </div>
  );
}

export function OverviewPage() {
  return (
    <div className="space-y-6">
      <section className="rounded-xl border bg-card p-5 text-card-foreground">
        <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Core palette
        </h2>
        <div className="mt-4 grid grid-cols-3 gap-3">
          {CORE_SWATCHES.map((swatch) => (
            <Swatch key={swatch.name} {...swatch} />
          ))}
        </div>
        <p className="mt-4 text-xs text-muted-foreground">
          The ERP source defines a light theme; the dark theme is a derived
          companion.
        </p>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border bg-card p-5 text-card-foreground">
          <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Typography
          </h2>
          <div className="mt-4 space-y-3">
            {TYPE_SCALE.map((entry) => (
              <p key={entry.label} className={entry.className}>
                {entry.label}
              </p>
            ))}
            <p className="font-mono text-sm">₹ 1,28,450.00 · AVND200</p>
          </div>
        </section>

        <section className="space-y-4 rounded-xl border bg-card p-5 text-card-foreground">
          <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Components in use
          </h2>
          <Card>
            <CardHeader>
              <CardTitle>Pending procurement</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-2">
                <Badge variant="warning">Needs order</Badge>
                <span className="text-sm text-muted-foreground">MS Sheet 1mm</span>
              </div>
              <Input aria-label="Search parts" placeholder="Search parts…" />
              <div className="flex gap-2">
                <Button>Review parts</Button>
                <Button variant="outline">Export</Button>
              </div>
            </CardContent>
          </Card>
        </section>
      </div>
    </div>
  );
}

export function ColorsPage() {
  return (
    <div className="space-y-8 rounded-xl border bg-card p-6 text-card-foreground">
      <section className="space-y-4">
        <div>
          <h2 className="font-semibold">Core palette</h2>
          <p className="text-sm text-muted-foreground">
            These roles are mapped from the ERP theme; the official logo is
            displayed separately in Brand.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          {CORE_SWATCHES.map((swatch) => (
            <Swatch key={swatch.name} {...swatch} />
          ))}
        </div>
      </section>
      <section className="space-y-4">
        <div>
          <h2 className="font-semibold">Supporting surfaces</h2>
          <p className="text-sm text-muted-foreground">
            Light theme values come from the ERP. Dark values are derived for
            this system and can be reviewed with the theme control.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          {SUPPORTING_SWATCHES.map((swatch) => (
            <Swatch key={swatch.name} {...swatch} />
          ))}
        </div>
      </section>
      <section className="space-y-3">
        <h2 className="font-semibold">Chart colors</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {CHART_SWATCHES.map((swatch) => (
            <div key={swatch.label} className="space-y-2">
              <div className={`h-12 rounded-md ${swatch.className}`} />
              <span className="text-xs text-muted-foreground">{swatch.label}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export function FontsPage() {
  return (
    <div className="space-y-8 rounded-xl border bg-card p-6 text-card-foreground">
      <section>
        <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Plus Jakarta Sans · interface
        </h2>
        <p className="mt-4 text-4xl font-bold">Factory operations at a glance</p>
        <p className="mt-2 text-sm text-muted-foreground">
          The ERP uses Plus Jakarta Sans for navigation, headings, labels, and
          everyday interface text.
        </p>
      </section>
      <section className="space-y-4 border-t pt-6">
        <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Type scale
        </h2>
        {TYPE_SCALE.map((entry) => (
          <div key={entry.label} className="grid gap-2 sm:grid-cols-[100px_1fr]">
            <span className="pt-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {entry.label}
            </span>
            <p className={entry.className}>Build products people understand.</p>
          </div>
        ))}
      </section>
      <section className="space-y-2 border-t pt-6">
        <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Spline Sans Mono · dense data
        </h2>
        <p className="font-mono text-lg">₹ 1,28,450.00 · 26 pcs · AVND200</p>
      </section>
    </div>
  );
}

export function LayoutPage() {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="rounded-xl border bg-card p-6 text-card-foreground">
        <h2 className="font-semibold">Spacing</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Base step is 4px; the examples show common multiples used by the
          interface.
        </p>
        <div className="mt-6 space-y-4">
          {SPACING_SCALE.map((space) => (
            <div key={space.label} className="flex items-center gap-4">
              <span className="w-8 text-xs text-muted-foreground">{space.label}</span>
              <div className={`h-3 rounded-full bg-primary ${space.className}`} />
            </div>
          ))}
        </div>
      </section>
      <section className="rounded-xl border bg-card p-6 text-card-foreground">
        <h2 className="font-semibold">Radius</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Components use the 8px base radius and the existing larger card radius.
        </p>
        <div className="mt-6 grid grid-cols-2 gap-4">
          {[
            { label: 'Small', className: 'rounded-sm' },
            { label: 'Medium', className: 'rounded-md' },
            { label: 'Large', className: 'rounded-lg' },
            { label: 'Extra large', className: 'rounded-xl' },
          ].map((radius) => (
            <div
              key={radius.label}
              className={`flex h-24 items-end border bg-muted p-3 ${radius.className}`}
            >
              <span className="text-xs font-medium">{radius.label}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
