/** Shown while a page's code loads. Kept quiet: most loads finish before it paints. */
export function RouteFallback() {
  return (
    <div role="status" className="w-full max-w-3xl animate-pulse">
      <span className="sr-only">Loading page</span>
      <div className="h-12 w-2/3 rounded-md bg-muted" />
      <div className="mt-4 h-5 w-1/2 rounded-md bg-muted" />
    </div>
  );
}
