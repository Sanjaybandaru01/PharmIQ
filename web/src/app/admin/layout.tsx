"use client";

import React from "react";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6" data-testid="admin-fullwidth-layout">
      {children}
    </div>
  );
}
