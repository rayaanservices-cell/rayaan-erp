import { Label } from '../../components/ui/label';
import { Select } from '../../components/ui/select';
import { Stack } from '../parts';

export function SelectDemo() {
  return (
    <div className="space-y-6">
      <Stack label="Native select">
        <div className="max-w-sm space-y-2">
          <Label htmlFor="select-demo-machine">Machine</Label>
          <Select id="select-demo-machine" defaultValue="avnd200">
            <option value="avnd200">AVND200</option>
            <option value="snd50">SND50</option>
            <option value="other">Other</option>
          </Select>
        </div>
      </Stack>
      <Stack label="Disabled">
        <div className="max-w-sm space-y-2">
          <Label htmlFor="select-demo-locked">Payment status</Label>
          <Select id="select-demo-locked" defaultValue="approved" disabled>
            <option value="approved">Approved</option>
            <option value="pending">Pending</option>
          </Select>
        </div>
      </Stack>
    </div>
  );
}
