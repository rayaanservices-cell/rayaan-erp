export function BrandLogoPage() {
  return (
    <div className="space-y-6">
      <section className="rounded-xl border bg-card p-6 text-card-foreground">
        <h2 className="text-lg font-semibold">Official wordmark</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Supplied by Rayaan Trading &amp; Services and retained without
          alteration. The preview uses a raster copy for safe display.
        </p>
        <div className="mt-6 flex min-h-36 items-center justify-center rounded-lg border bg-white p-6">
          <img
            src={`${import.meta.env.BASE_URL}rayaan-logo.png`}
            alt="Rayaan Trading & Services — Empowering Hygiene & Dignity"
            className="h-auto max-h-28 w-full max-w-2xl object-contain"
          />
        </div>
      </section>
      <section className="rounded-xl border bg-card p-6 text-card-foreground">
        <h2 className="text-lg font-semibold">Logo colors</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          The supplied wordmark uses navy, cyan, blue, green, and silver. The
          existing ERP interface itself uses violet as its primary action color;
          both source signals are preserved rather than silently restyling the
          app.
        </p>
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {[
            ['Navy', '#0b2b5a'],
            ['Cyan', '#1599b8'],
            ['Blue', '#1670b6'],
            ['Green', '#078654'],
            ['Silver', '#b8bdc2'],
          ].map(([name, hex]) => (
            <div key={name} className="space-y-2">
              <div className="h-12 rounded-md border" style={{ backgroundColor: hex }} />
              <p className="text-xs font-medium">{name}</p>
              <p className="font-mono text-xs text-muted-foreground">{hex}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
