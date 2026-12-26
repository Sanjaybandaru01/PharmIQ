"use client";

import React, { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  Clock,
  Crosshair,
  Filter,
  Loader2,
  LogOut,
  Map as MapIcon,
  MapPin,
  Menu,
  Search,
  ShieldCheck,
  Store,
  X,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { useAuth } from "@/context/AuthContext";

const MapLocationPickerModal = dynamic(
  () => import("@/components/MapLocationPickerModal").then((m) => m.MapLocationPickerModal),
  { ssr: false }
);
import { apiFetch } from "@/lib/api";

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

interface GeocodeSuggestion {
  label: string;
  city: string;
  state?: string | null;
  postal_code?: string | null;
  lat: number;
  lng: number;
  source: string;
}

export function Navbar() {
  const {
    user,
    location,
    recentLocations = [],
    locationSelectorOpen,
    openLocationSelector,
    closeLocationSelector,
    detectingLocation,
    locationError,
    setLocation,
    detectCurrentLocation,
    pharmacyLocation,
    updatePharmacyBusinessLocation,
    adminAreaFilter = "",
    setAdminAreaFilter,
    logout,
  } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifs, setNotifs] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);

  const [localLocOpen, setLocalLocOpen] = useState(false);
  const [mapPickerOpen, setMapPickerOpen] = useState(false);
  const [locQuery, setLocQuery] = useState("");
  const [locResults, setLocResults] = useState<GeocodeSuggestion[]>([]);
  const [searchingLoc, setSearchingLoc] = useState(false);
  const [adminInput, setAdminInput] = useState(adminAreaFilter);

  const isAuthScreen = pathname === "/login" || pathname === "/register";
  const showPatientSelector = Boolean(user && user.role === "PATIENT" && !isAuthScreen);
  const showOwnerSelector = Boolean(
    user && user.role === "PHARMACY_OWNER" && !isAuthScreen && pathname !== "/pharmacy/register"
  );
  const showAdminAreaFilter = Boolean(
    user &&
      user.role === "ADMIN" &&
      !isAuthScreen &&
      (pathname.startsWith("/admin/verifications") ||
        pathname.startsWith("/admin/pharmacies") ||
        pathname.startsWith("/admin/approved") ||
        pathname.startsWith("/admin/rejected") ||
        pathname.startsWith("/admin/monitoring"))
  );

  // Sync open state cleanly whether controlled by AuthContext or local state (supports test mocks)
  const isDropdownOpen = typeof openLocationSelector === "function" ? Boolean(locationSelectorOpen) : localLocOpen;
  const setDropdownOpen = (next: boolean) => {
    setLocalLocOpen(next);
    if (next && openLocationSelector) openLocationSelector();
    if (!next && closeLocationSelector) closeLocationSelector();
  };

  useEffect(() => {
    setAdminInput(adminAreaFilter || "");
  }, [adminAreaFilter]);

  useEffect(() => {
    if (!user) {
      setNotifs([]);
      setUnread(0);
      setLocalLocOpen(false);
      setMapPickerOpen(false);
      return;
    }
    apiFetch<{ unread_count: number; items: NotificationItem[] }>("/notifications")
      .then((res) => {
        setNotifs(res.items.slice(0, 6));
        setUnread(res.unread_count);
      })
      .catch(() => {});
  }, [user?.id]);

  const handleGeocodeSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (locQuery.trim().length < 2) return;
    setSearchingLoc(true);
    try {
      const res = await apiFetch<{ items: GeocodeSuggestion[] }>(
        `/location/geocode?q=${encodeURIComponent(locQuery.trim())}`,
        { skipAuth: true }
      );
      setLocResults(res.items || []);
    } catch {
      setLocResults([]);
    } finally {
      setSearchingLoc(false);
    }
  };

  const handleDetectGps = async () => {
    const detected = await detectCurrentLocation();
    if (detected.lat !== null) {
      setDropdownOpen(false);
    }
  };

  const isAdmin = Boolean(user && user.role === "ADMIN" && !isAuthScreen);

  const adminNavLinks = [
    { href: "/admin/dashboard", label: "Overview" },
    { href: "/admin/users", label: "Users" },
    { href: "/admin/owners", label: "Pharmacy Owners" },
    { href: "/admin/pharmacies", label: "Pharmacies" },
    { href: "/admin/verifications", label: "Verifications" },
    { href: "/admin/approved", label: "Approved Pharmacies" },
    { href: "/admin/rejected", label: "Rejected Applications" },
    { href: "/admin/catalogue", label: "Medicines" },
    { href: "/admin/audit-logs", label: "Audit Logs" },
    { href: "/admin/monitoring", label: "Platform Monitoring" },
  ];

  const navLinks =
    user?.role === "PHARMACY_OWNER"
      ? [
          { href: "/pharmacy/dashboard", label: "Dashboard" },
          { href: "/pharmacy/billing", label: "Billing" },
          { href: "/pharmacy/inventory", label: "Inventory" },
          { href: "/pharmacy/sales", label: "Sales History" },
          { href: "/pharmacy/analytics", label: "Analytics" },
        ]
      : user?.role === "ADMIN"
      ? adminNavLinks
      : user?.role === "PATIENT"
      ? [
          { href: "/patient/dashboard", label: "Home" },
          { href: "/patient/prescriptions", label: "Upload Prescription" },
          { href: "/patient/medicines", label: "Search Medicines" },
          { href: "/patient/profile", label: "Profile" },
        ]
      : [
          { href: "/", label: "Home" },
          { href: "/patient/prescriptions", label: "Upload Prescription" },
          { href: "/patient/medicines", label: "Search Medicines" },
        ];

  const handleLogout = async () => {
    await logout();
    router.push("/");
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[#123D46]/8 bg-white/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
          <Link href={isAdmin ? "/admin/dashboard" : "/"} className="shrink-0">
            <BrandLogo size="md" />
          </Link>
          {isAdmin && (
            <span
              data-testid="admin-header-title"
              className="hidden sm:inline-flex items-center gap-1.5 rounded-xl bg-[#EAF7F2] px-3 py-1 text-xs font-extrabold text-[#123D46] shrink-0"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[#159B75]" />
              Admin Dashboard
            </span>
          )}

          {/* 1. PATIENT GLOBAL LOCATION SELECTOR */}
          {showPatientSelector && (
            <div className="relative" data-testid="global-location-selector">
              <button
                type="button"
                aria-label="Select location"
                onClick={() => setDropdownOpen(!isDropdownOpen)}
                className="flex items-center gap-1.5 rounded-xl border border-[#123D46]/12 bg-[#F6FAF9] px-3 py-1.5 text-xs font-medium text-[#172B2B] hover:border-[#159B75]/40 transition max-w-[260px]"
              >
                {detectingLocation ? (
                  <Loader2 className="w-3.5 h-3.5 text-[#159B75] animate-spin shrink-0" />
                ) : (
                  <MapPin className="w-3.5 h-3.5 text-[#159B75] shrink-0" />
                )}
                <span className="truncate font-semibold">{location.label || "Set Location"}</span>
                <span className="hidden sm:inline text-[11px] font-bold text-[#159B75] ml-1 shrink-0">
                  Change Location
                </span>
              </button>

              {isDropdownOpen && (
                <div className="absolute left-0 mt-2 w-80 sm:w-96 pharmiq-card p-4 shadow-xl z-50 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-heading text-xs font-bold text-[#123D46]">
                      Search Location
                    </span>
                    <button
                      type="button"
                      aria-label="Close location selector"
                      onClick={() => setDropdownOpen(false)}
                      className="text-[#70817E] hover:text-[#172B2B]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleDetectGps}
                      disabled={detectingLocation}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#EAF7F2] px-2.5 py-2 text-[11px] font-bold text-[#159B75] hover:bg-[#D7F0E6] disabled:opacity-60 transition"
                    >
                      {detectingLocation ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Crosshair className="w-3.5 h-3.5" />
                      )}
                      Use Current Location
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setDropdownOpen(false);
                        setMapPickerOpen(true);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#123D46]/15 bg-white px-2.5 py-2 text-[11px] font-bold text-[#123D46] hover:bg-[#F6FAF9]"
                    >
                      <MapIcon className="w-3.5 h-3.5 text-[#159B75]" />
                      Choose Location on Map
                    </button>
                  </div>

                  {locationError && (
                    <p className="text-[11px] font-medium text-[#B87A14] bg-[#FEF6E7] rounded-lg p-2">
                      {locationError}
                    </p>
                  )}

                  <form onSubmit={handleGeocodeSearch} className="flex gap-1.5">
                    <input
                      type="text"
                      value={locQuery}
                      onChange={(e) => setLocQuery(e.target.value)}
                      placeholder="Search city, area, or address..."
                      className="flex-1 rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-1.5 text-xs outline-none focus:border-[#159B75]"
                    />
                    <button
                      type="submit"
                      disabled={searchingLoc}
                      aria-label="Search location"
                      className="rounded-xl bg-[#123D46] px-2.5 py-1.5 text-xs font-semibold text-white"
                    >
                      <Search className="w-3.5 h-3.5" />
                    </button>
                  </form>

                  {locResults.length > 0 && (
                    <div className="max-h-44 overflow-y-auto space-y-1 pt-1 border-t border-[#123D46]/8">
                      {locResults.map((item, idx) => (
                        <button
                          key={`${item.lat}-${item.lng}-${idx}`}
                          type="button"
                          onClick={() => {
                            setLocation({
                              label: item.city || item.label,
                              city: item.city || item.label,
                              selected_address: item.label,
                              lat: item.lat,
                              lng: item.lng,
                              source: "search",
                            });
                            setDropdownOpen(false);
                          }}
                          className="w-full text-left rounded-lg px-2.5 py-2 text-xs hover:bg-[#EAF7F2] transition"
                        >
                          <p className="font-semibold text-[#172B2B] truncate">{item.city}</p>
                          <p className="text-[11px] text-[#70817E] truncate">{item.label}</p>
                        </button>
                      ))}
                    </div>
                  )}

                  {recentLocations.length > 0 && (
                    <div className="space-y-1 pt-2 border-t border-[#123D46]/8">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[#70817E] flex items-center gap-1">
                        <Clock className="w-3 h-3" /> Recently Selected Locations
                      </p>
                      <div className="space-y-1 max-h-32 overflow-y-auto">
                        {recentLocations.map((rec, idx) => (
                          <button
                            key={`${rec.lat}-${rec.lng}-${idx}`}
                            type="button"
                            onClick={() => {
                              setLocation(rec);
                              setDropdownOpen(false);
                            }}
                            className="w-full text-left rounded-lg px-2.5 py-1.5 text-xs bg-[#F6FAF9] hover:bg-[#EAF7F2] transition"
                          >
                            <p className="font-semibold text-[#123D46] truncate">{rec.label}</p>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {location.lat !== null && location.lng !== null && (
                    <div className="flex items-center justify-between border-t border-[#123D46]/8 pt-2 text-[11px] text-[#70817E]">
                      <span>
                        {location.lat.toFixed(4)}, {location.lng.toFixed(4)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setDropdownOpen(false)}
                        className="rounded-lg bg-[#159B75] px-3 py-1 font-bold text-white"
                      >
                        Confirm Location
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 2. PHARMACY OWNER REGISTERED BUSINESS LOCATION SELECTOR */}
          {showOwnerSelector && (
            <div className="relative" data-testid="global-owner-location-selector">
              <button
                type="button"
                aria-label="Business location"
                onClick={() => setDropdownOpen(!isDropdownOpen)}
                className="flex items-center gap-1.5 rounded-xl border border-[#123D46]/12 bg-[#F6FAF9] px-3 py-1.5 text-xs font-medium text-[#172B2B] hover:border-[#159B75]/40 transition max-w-[290px]"
              >
                <Store className="w-3.5 h-3.5 text-[#159B75] shrink-0" />
                <span className="truncate font-semibold">
                  {pharmacyLocation?.label || "Business Location"}
                </span>
                <span className="hidden sm:inline text-[11px] font-bold text-[#159B75] ml-1 shrink-0">
                  Change Business Location
                </span>
              </button>

              {isDropdownOpen && (
                <div className="absolute left-0 mt-2 w-80 pharmiq-card p-4 shadow-xl z-50 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-heading text-xs font-bold text-[#123D46]">
                      Registered Business Location
                    </span>
                    <button
                      type="button"
                      aria-label="Close business location menu"
                      onClick={() => setDropdownOpen(false)}
                      className="text-[#70817E] hover:text-[#172B2B]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {pharmacyLocation ? (
                    <div className="rounded-xl bg-[#F6FAF9] p-3 text-xs space-y-1 border border-[#123D46]/8">
                      <p className="font-bold text-[#123D46]">{pharmacyLocation.pharmacyName}</p>
                      <p className="text-[#172B2B]">{pharmacyLocation.address_line_1}</p>
                      <p className="text-[#70817E]">
                        {pharmacyLocation.city}, {pharmacyLocation.state} {pharmacyLocation.postal_code}
                      </p>
                      {pharmacyLocation.latitude !== null && pharmacyLocation.longitude !== null && (
                        <p className="font-mono text-[10px] text-[#70817E]">
                          {pharmacyLocation.latitude.toFixed(5)}, {pharmacyLocation.longitude.toFixed(5)}
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-[#70817E]">
                      Complete your pharmacy registration or settings to set business coordinates.
                    </p>
                  )}

                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => {
                        setDropdownOpen(false);
                        setMapPickerOpen(true);
                      }}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#159B75] px-3 py-2 text-xs font-bold text-white hover:bg-[#128363]"
                    >
                      <MapIcon className="w-3.5 h-3.5" /> Choose Business Location on Map
                    </button>
                    <Link
                      href="/pharmacy/settings"
                      onClick={() => setDropdownOpen(false)}
                      className="w-full inline-flex items-center justify-center rounded-xl border border-[#123D46]/15 bg-white px-3 py-2 text-xs font-semibold text-[#123D46] hover:bg-[#F6FAF9]"
                    >
                      Edit Full Address in Settings
                    </Link>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 3. ADMIN PHARMACY MANAGEMENT GLOBAL LOCATION FILTER (Only on Verifications / Monitoring) */}
          {showAdminAreaFilter && (
            <div className="relative" data-testid="global-admin-location-filter">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Filter pharmacies by location"
                  onClick={() => setDropdownOpen(!isDropdownOpen)}
                  className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition max-w-[240px] ${
                    adminAreaFilter
                      ? "border-[#159B75] bg-[#EAF7F2] text-[#123D46]"
                      : "border-[#123D46]/12 bg-[#F6FAF9] text-[#172B2B] hover:border-[#159B75]/40"
                  }`}
                >
                  <Filter className="w-3.5 h-3.5 text-[#159B75] shrink-0" />
                  <span className="truncate">
                    {adminAreaFilter ? `Area: ${adminAreaFilter}` : "All Areas"}
                  </span>
                </button>
                {adminAreaFilter && (
                  <button
                    type="button"
                    aria-label="Clear admin location filter"
                    onClick={() => setAdminAreaFilter?.("")}
                    className="rounded-lg p-1 text-[#70817E] hover:bg-[#FCECEC] hover:text-[#D9534F]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {isDropdownOpen && (
                <div className="absolute left-0 mt-2 w-72 pharmiq-card p-4 shadow-xl z-50 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-heading text-xs font-bold text-[#123D46]">
                      Filter Pharmacies by Area
                    </span>
                    <button
                      type="button"
                      aria-label="Close admin filter"
                      onClick={() => setDropdownOpen(false)}
                      className="text-[#70817E]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      setAdminAreaFilter?.(adminInput.trim());
                      setDropdownOpen(false);
                    }}
                    className="space-y-2"
                  >
                    <input
                      type="text"
                      value={adminInput}
                      onChange={(e) => setAdminInput(e.target.value)}
                      placeholder="City, state, or postal code..."
                      className="w-full rounded-xl border border-[#123D46]/15 bg-[#F6FAF9] px-3 py-2 text-xs outline-none focus:border-[#159B75]"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setAdminInput("");
                          setAdminAreaFilter?.("");
                          setDropdownOpen(false);
                        }}
                        className="rounded-xl border border-[#123D46]/15 px-3 py-1.5 text-xs font-semibold text-[#123D46]"
                      >
                        Clear
                      </button>
                      <button
                        type="submit"
                        className="rounded-xl bg-[#123D46] px-3.5 py-1.5 text-xs font-bold text-white"
                      >
                        Apply Filter
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          )}
        </div>

        {!isAdmin && (
          <nav className="hidden lg:flex items-center gap-1">
            {navLinks.map((lnk) => {
              const active =
                lnk.href === "/"
                  ? pathname === "/"
                  : pathname === lnk.href || pathname.startsWith(`${lnk.href}/`);
              return (
                <Link
                  key={lnk.href}
                  href={lnk.href}
                  className={`rounded-xl px-3.5 py-2 text-sm font-medium transition ${
                    active
                      ? "bg-[#EAF7F2] text-[#159B75] font-semibold"
                      : "text-[#172B2B]/80 hover:bg-[#F6FAF9] hover:text-[#123D46]"
                  }`}
                >
                  {lnk.label}
                </Link>
              );
            })}
          </nav>
        )}

        <div className="flex items-center gap-2.5">
          {user ? (
            <>
              {isAdmin && (
                <span
                  data-testid="admin-profile-badge"
                  className="hidden md:inline-flex items-center gap-1.5 rounded-xl border border-[#123D46]/12 bg-[#F6FAF9] px-3 py-1.5 text-xs font-semibold text-[#123D46]"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-[#159B75]" />
                  <span>{user.full_name}</span>
                </span>
              )}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen(!notifOpen)}
                  className="relative rounded-xl border border-[#123D46]/10 bg-[#F6FAF9] p-2 text-[#123D46] hover:bg-[#EAF7F2]"
                  aria-label="Notifications"
                >
                  <Bell className="w-4 h-4" />
                  {unread > 0 && (
                    <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#159B75] text-[10px] font-bold text-white">
                      {unread}
                    </span>
                  )}
                </button>
                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 pharmiq-card p-3 shadow-xl z-50">
                    <div className="flex items-center justify-between pb-2 border-b border-[#123D46]/8">
                      <span className="font-heading text-sm font-bold">Notifications</span>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch("/notifications/read-all", { method: "POST" });
                          setUnread(0);
                          setNotifs((prev) => prev.map((n) => ({ ...n, is_read: true })));
                        }}
                        className="text-xs text-[#159B75] hover:underline"
                      >
                        Mark all read
                      </button>
                    </div>
                    <div className="mt-2 max-h-64 overflow-y-auto space-y-2">
                      {notifs.length === 0 ? (
                        <p className="text-xs text-[#70817E] py-4 text-center">No notifications yet.</p>
                      ) : (
                        notifs.map((n) => (
                          <div
                            key={n.id}
                            className={`rounded-xl p-2.5 text-xs ${
                              n.is_read ? "bg-[#F6FAF9]" : "bg-[#EAF7F2]"
                            }`}
                          >
                            <p className="font-semibold text-[#172B2B]">{n.title}</p>
                            <p className="text-[#70817E] mt-0.5">{n.message}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#123D46]/15 px-3 py-1.5 text-xs font-semibold text-[#172B2B] hover:bg-[#FCECEC] hover:text-[#D9534F]"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Logout</span>
              </button>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                href="/login"
                className="rounded-xl px-3.5 py-2 text-sm font-semibold text-[#123D46] hover:bg-[#EAF7F2]"
              >
                Sign In
              </Link>
              <Link
                href="/register"
                className="pharmiq-gradient-primary rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-xs hover:opacity-95"
              >
                Get Started
              </Link>
            </div>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen(!mobileOpen)}
            className="lg:hidden rounded-xl p-2 text-[#123D46] hover:bg-[#F6FAF9]"
            aria-label="Toggle menu"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Admin Full-Width Top Navigation Strip (Desktop, replaces sidebar cleanly) */}
      {isAdmin && (
        <nav
          aria-label="Admin navigation"
          data-testid="admin-top-nav"
          className="hidden lg:block border-t border-[#123D46]/8 bg-[#F6FAF9]/90"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 py-2 flex flex-wrap items-center gap-1.5">
            {adminNavLinks.map((lnk) => {
              const active = pathname === lnk.href || pathname.startsWith(`${lnk.href}/`);
              return (
                <Link
                  key={lnk.href}
                  href={lnk.href}
                  className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap ${
                    active
                      ? "bg-[#159B75] text-white shadow-xs"
                      : "text-[#123D46] hover:bg-[#EAF7F2] hover:text-[#159B75]"
                  }`}
                >
                  {lnk.label}
                </Link>
              );
            })}
          </div>
        </nav>
      )}

      {mobileOpen && (
        <div className="lg:hidden border-t border-[#123D46]/10 bg-white px-4 py-3 space-y-1">
          {navLinks.map((lnk) => {
            const active =
              lnk.href === "/"
                ? pathname === "/"
                : pathname === lnk.href || pathname.startsWith(`${lnk.href}/`);
            return (
              <Link
                key={lnk.href}
                href={lnk.href}
                onClick={() => setMobileOpen(false)}
                className={`block rounded-xl px-3 py-2 text-sm transition ${
                  active
                    ? "bg-[#EAF7F2] text-[#159B75] font-bold"
                    : "font-medium text-[#172B2B] hover:bg-[#EAF7F2]"
                }`}
              >
                {lnk.label}
              </Link>
            );
          })}
        </div>
      )}

      {showPatientSelector && (
        <MapLocationPickerModal
          isOpen={mapPickerOpen}
          title="Choose Patient Search Location"
          confirmLabel="Confirm Location"
          initialLat={location.lat}
          initialLng={location.lng}
          initialAddress={location.selected_address || location.label}
          onClose={() => setMapPickerOpen(false)}
          onConfirm={(picked) => {
            setLocation({
              label: picked.city || picked.address,
              city: picked.city,
              selected_address: picked.address,
              lat: picked.lat,
              lng: picked.lng,
              source: picked.source,
            });
            setMapPickerOpen(false);
          }}
        />
      )}

      {showOwnerSelector && (
        <MapLocationPickerModal
          isOpen={mapPickerOpen}
          title="Choose Business Location on Map"
          confirmLabel="Confirm Business Location"
          initialLat={pharmacyLocation?.latitude ?? null}
          initialLng={pharmacyLocation?.longitude ?? null}
          initialAddress={pharmacyLocation?.address_line_1 ?? null}
          onClose={() => setMapPickerOpen(false)}
          onConfirm={async (picked) => {
            await updatePharmacyBusinessLocation?.({
              address_line_1: picked.address,
              city: picked.city || pharmacyLocation?.city || undefined,
              state: picked.state || pharmacyLocation?.state || undefined,
              postal_code: picked.postal_code || pharmacyLocation?.postal_code || undefined,
              latitude: picked.lat,
              longitude: picked.lng,
            });
            setMapPickerOpen(false);
          }}
        />
      )}
    </header>
  );
}
