import { Button } from '@daybook/ui';
import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <div className="w-full max-w-3xl">
      <h1 className="font-display text-4xl md:text-5xl">No page here</h1>
      <p className="mt-3 text-lg text-muted-foreground">
        This address does not match any part of Daybook. Check the link, or go back to the
        dashboard.
      </p>
      <Button asChild className="mt-6">
        <Link to="/">Go to the dashboard</Link>
      </Button>
    </div>
  );
}
