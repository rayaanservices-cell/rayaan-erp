import { Label } from '../../components/ui/label';
import { Input } from '../../components/ui/input';
import { Stack } from '../parts';

export function LabelDemo() {
  return (
    <div className="space-y-6">
      <Stack label="Form label">
        <div className="max-w-sm space-y-2">
          <Label htmlFor="label-demo-name">Employee name</Label>
          <Input id="label-demo-name" placeholder="Enter a name" />
        </div>
      </Stack>
      <Stack label="Disabled form control">
        <div className="flex max-w-sm flex-col-reverse gap-2">
          <Input
            id="label-demo-disabled"
            className="peer"
            value="Not editable"
            disabled
            readOnly
          />
          <Label htmlFor="label-demo-disabled">Employee code</Label>
        </div>
      </Stack>
    </div>
  );
}
