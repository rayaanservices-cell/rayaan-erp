import { useState } from 'react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { SlideOver } from '../../components/ui/slideover';

export function SlideOverDemo() {
  const [open, setOpen] = useState(false);
  const [wide, setWide] = useState(false);

  return (
    <div className="space-y-5">
      <p className="max-w-xl text-sm text-muted-foreground">
        Open either panel size. The panel closes from its close button, backdrop,
        or Escape key; Tab stays inside while it is open.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button
          onClick={() => {
            setWide(false);
            setOpen(true);
          }}
        >
          Open standard panel
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            setWide(true);
            setOpen(true);
          }}
        >
          Open wide panel
        </Button>
      </div>
      <SlideOver
        open={open}
        onClose={() => setOpen(false)}
        title={wide ? 'Wide panel preview' : 'Panel preview'}
        wide={wide}
      >
        <div className="space-y-5">
          <p className="text-sm text-muted-foreground">
            A full-height surface for create and edit forms. This preview does
            not save data.
          </p>
          <div className="space-y-2">
            <Label htmlFor="slideover-demo-part">Part name</Label>
            <Input id="slideover-demo-part" defaultValue="MS Sheet 1mm" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="slideover-demo-quantity">Quantity</Label>
            <Input id="slideover-demo-quantity" type="number" defaultValue="17" />
          </div>
          <div className="flex justify-end gap-2 border-t pt-5">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Close preview
            </Button>
          </div>
        </div>
      </SlideOver>
    </div>
  );
}
