import { Button } from '../../components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '../../components/ui/card';

export function CardDemo() {
  return (
    <Card className="max-w-md">
      <CardHeader>
        <CardTitle>Weekly report</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-lg bg-muted p-4">
            <p className="text-2xl font-semibold">24</p>
            <p className="text-sm text-muted-foreground">Projects</p>
          </div>
          <div className="rounded-lg bg-muted p-4">
            <p className="text-2xl font-semibold">89%</p>
            <p className="text-sm text-muted-foreground">On track</p>
          </div>
        </div>
      </CardContent>
      <CardContent className="pt-0">
        <Button variant="outline">View report</Button>
      </CardContent>
    </Card>
  );
}
