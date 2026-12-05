export default function Loading() {
  return (
    <div role="status" aria-label="Loading" className="animate-pulse">
      <div className="mb-8 h-9 w-64 rounded-full bg-fill" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-28 rounded-card bg-card" />
        ))}
      </div>
      <div className="mt-3 h-96 rounded-card bg-card" />
    </div>
  );
}
