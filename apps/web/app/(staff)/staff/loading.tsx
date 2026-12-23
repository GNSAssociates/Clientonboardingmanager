/** Shown the moment a staff page is pressed, while the server (about 0.2s away) answers. */
export default function Loading() {
  return (
    <div className="max-w-7xl mx-auto px-5 py-6 space-y-4" role="status">
      <span className="sr-only">Loading…</span>
      <div className="h-8 w-64 rounded-lg bg-gray-100 animate-pulse" />
      <div className="h-72 rounded-2xl bg-gray-100 animate-pulse" />
    </div>
  );
}
