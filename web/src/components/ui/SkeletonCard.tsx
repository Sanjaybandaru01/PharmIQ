import React from "react";

export function SkeletonCard({ rows = 3 }: { rows?: number }) {
  return (
    <div className="pharmiq-card p-5 space-y-3">
      <div className="skeleton-pulse h-5 w-1/3" />
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skeleton-pulse h-4 w-full" />
      ))}
    </div>
  );
}
