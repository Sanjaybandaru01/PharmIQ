"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Boxes,
  Building2,
  LayoutDashboard,
  Receipt,
  ReceiptText,
  Settings,
} from "lucide-react";

const OWNER_NAV = [
  { href: "/pharmacy/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/pharmacy/inventory", label: "Inventory", icon: Boxes },
  { href: "/pharmacy/billing", label: "Billing", icon: ReceiptText },
  { href: "/pharmacy/sales", label: "Sales History", icon: Receipt },
  { href: "/pharmacy/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/pharmacy/profile", label: "Pharmacy Profile", icon: Building2 },
  { href: "/pharmacy/settings", label: "Settings", icon: Settings },
];

export default function PharmacyOwnerLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  if (pathname === "/pharmacy/register") {
    return <>{children}</>;
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 flex flex-col lg:flex-row gap-6">
      {/* Pharmacy Owner Sidebar */}
      <aside className="lg:w-64 shrink-0">
        <div className="pharmiq-card p-3 space-y-1.5 sticky top-20">
          <p className="px-3 pt-1 pb-2 text-[11px] font-bold uppercase tracking-wider text-[#70817E]">
            Pharmacy Workspace
          </p>
          <div className="flex lg:flex-col gap-1.5 overflow-x-auto pb-1 lg:pb-0">
            {OWNER_NAV.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium transition shrink-0 ${
                    active
                      ? "bg-[#EAF7F2] text-[#159B75] font-bold"
                      : "text-[#172B2B] hover:bg-[#F6FAF9] hover:text-[#123D46]"
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? "text-[#159B75]" : "text-[#70817E]"}`} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
        </div>
      </aside>

      <div className="flex-1 min-w-0">{children}</div>
    </div>
  );
}
