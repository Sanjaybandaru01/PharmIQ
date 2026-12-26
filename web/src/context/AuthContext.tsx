"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { apiFetch, clearStoredTokens, setStoredTokens } from "@/lib/api";

export type UserRole = "PATIENT" | "PHARMACY_OWNER" | "ADMIN";

export interface AuthUser {
  id: string;
  full_name: string;
  email: string;
  mobile_number: string;
  role: UserRole;
  status: string;
  is_email_verified: boolean;
  is_mobile_verified: boolean;
}

export interface PatientLocation {
  patient_id: string | null;
  label: string;
  city: string;
  selected_address: string;
  lat: number | null;
  lng: number | null;
  source: "gps" | "map" | "search" | "unset";
}

export type RecentPatientLocation = Omit<PatientLocation, "patient_id">;

export interface PharmacyBusinessLocation {
  pharmacyId: string | null;
  pharmacyName: string;
  address_line_1: string;
  city: string;
  state: string;
  postal_code: string;
  latitude: number | null;
  longitude: number | null;
  label: string;
}

interface CurrentLocationApiResponse {
  detected: boolean;
  source: string;
  lat: number | null;
  lng: number | null;
  city: string | null;
  label: string;
  formatted_address?: string | null;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  location: PatientLocation;
  recentLocations: RecentPatientLocation[];
  locationSelectorOpen: boolean;
  openLocationSelector: () => void;
  closeLocationSelector: () => void;
  detectingLocation: boolean;
  locationError: string | null;
  clearLocationError: () => void;
  setLocation: (loc: Omit<PatientLocation, "patient_id">) => void;
  detectCurrentLocation: () => Promise<PatientLocation>;
  pharmacyLocation: PharmacyBusinessLocation | null;
  refreshPharmacyLocation: () => Promise<void>;
  updatePharmacyBusinessLocation: (payload: {
    address_line_1: string;
    city?: string;
    state?: string;
    postal_code?: string;
    latitude: number;
    longitude: number;
  }) => Promise<void>;
  adminAreaFilter: string;
  setAdminAreaFilter: (area: string) => void;
  login: (identifier: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  setSessionFromTokenResponse: (data: { access_token: string; refresh_token: string; user: AuthUser }) => void;
}

const UNSET_LOCATION: PatientLocation = {
  patient_id: null,
  label: "Set Location",
  city: "",
  selected_address: "",
  lat: null,
  lng: null,
  source: "unset",
};

const AuthContext = createContext<AuthContextValue | null>(null);

function patientLocationKey(patientId: string): string {
  return `pharmiq_patient_location_${patientId}`;
}

function patientRecentLocationsKey(patientId: string): string {
  return `pharmiq_patient_recent_loc_${patientId}`;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  // Role-isolated Patient search location state
  const [location, setLocationState] = useState<PatientLocation>(UNSET_LOCATION);
  const [recentLocations, setRecentLocations] = useState<RecentPatientLocation[]>([]);
  const [detectingLocation, setDetectingLocation] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [locationSelectorOpen, setLocationSelectorOpen] = useState(false);

  // Role-isolated Pharmacy Owner registered business location state
  const [pharmacyLocation, setPharmacyLocation] = useState<PharmacyBusinessLocation | null>(null);

  // Role-isolated Admin pharmacy-management area filter (never inherits user/pharmacy location)
  const [adminAreaFilter, setAdminAreaFilter] = useState("");

  const openLocationSelector = useCallback(() => setLocationSelectorOpen(true), []);
  const closeLocationSelector = useCallback(() => setLocationSelectorOpen(false), []);
  const clearLocationError = useCallback(() => setLocationError(null), []);

  const recordRecentPatientLocation = useCallback((patientId: string, loc: RecentPatientLocation) => {
    if (loc.lat === null || loc.lng === null) return;
    setRecentLocations((prev) => {
      const filtered = prev.filter(
        (item) =>
          !(
            item.lat !== null &&
            item.lng !== null &&
            Math.abs(item.lat - loc.lat!) < 0.001 &&
            Math.abs(item.lng - loc.lng!) < 0.001
          )
      );
      const next = [loc, ...filtered].slice(0, 5);
      try {
        localStorage.setItem(patientRecentLocationsKey(patientId), JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  }, []);

  // Load ONLY Patient-scoped location when an authenticated PATIENT is active
  const hydratePatientLocation = useCallback(async (patientId: string) => {
    try {
      const savedRecent = localStorage.getItem(patientRecentLocationsKey(patientId));
      if (savedRecent) {
        const parsedRecent = JSON.parse(savedRecent) as RecentPatientLocation[];
        if (Array.isArray(parsedRecent)) {
          setRecentLocations(parsedRecent.slice(0, 5));
        }
      } else {
        setRecentLocations([]);
      }
      const saved = localStorage.getItem(patientLocationKey(patientId));
      if (saved) {
        const parsed = JSON.parse(saved) as PatientLocation;
        if (parsed && parsed.patient_id === patientId && parsed.lat !== null && parsed.lng !== null) {
          setLocationState(parsed);
        }
      }
    } catch {
      // ignore localStorage parse error
    }

    try {
      const me = await apiFetch<{
        profile?: {
          patient_id?: string;
          default_city?: string | null;
          selected_latitude?: number | null;
          selected_longitude?: number | null;
          selected_address?: string | null;
        };
      }>("/patients/me");
      const prof = me?.profile;
      if (prof && prof.selected_latitude != null && prof.selected_longitude != null) {
        const addrLabel =
          prof.selected_address ||
          prof.default_city ||
          `${prof.selected_latitude.toFixed(4)}, ${prof.selected_longitude.toFixed(4)}`;
        const nextLoc: PatientLocation = {
          patient_id: patientId,
          label: addrLabel,
          city: prof.selected_address || prof.default_city || "",
          selected_address: prof.selected_address || prof.default_city || "",
          lat: prof.selected_latitude,
          lng: prof.selected_longitude,
          source: "map",
        };
        setLocationState(nextLoc);
        try {
          localStorage.setItem(patientLocationKey(patientId), JSON.stringify(nextLoc));
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore if endpoint unavailable during tests
    }
  }, []);

  // Load ONLY Pharmacy-scoped registered business location when a PHARMACY_OWNER is active
  const refreshPharmacyLocation = useCallback(async () => {
    try {
      const res = await apiFetch<any>("/pharmacy/settings");
      if (res?.location) {
        const loc = res.location;
        const labelParts = [loc.city, loc.state].filter(Boolean);
        setPharmacyLocation({
          pharmacyId: res.id || null,
          pharmacyName: res.name || "Pharmacy",
          address_line_1: loc.address_line_1 || "",
          city: loc.city || "",
          state: loc.state || "",
          postal_code: loc.postal_code || "",
          latitude: loc.latitude ?? null,
          longitude: loc.longitude ?? null,
          label: labelParts.length ? labelParts.join(", ") : loc.address_line_1 || "Set Business Location",
        });
      } else {
        setPharmacyLocation(null);
      }
    } catch {
      // Owner may not have registered a pharmacy yet
      setPharmacyLocation(null);
    }
  }, []);

  const updatePharmacyBusinessLocation = useCallback(
    async (payload: {
      address_line_1: string;
      city?: string;
      state?: string;
      postal_code?: string;
      latitude: number;
      longitude: number;
    }) => {
      if (!user || user.role !== "PHARMACY_OWNER") return;
      await apiFetch("/pharmacy/settings", {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      await refreshPharmacyLocation();
    },
    [user, refreshPharmacyLocation]
  );

  const setLocation = useCallback(
    (loc: Omit<PatientLocation, "patient_id">) => {
      if (!user || user.role !== "PATIENT") {
        // Pharmacy Owner & Admin never share patient search location state
        return;
      }
      setLocationError(null);
      const scopedLoc: PatientLocation = {
        ...loc,
        patient_id: user.id,
      };
      setLocationState(scopedLoc);
      recordRecentPatientLocation(user.id, loc);
      try {
        localStorage.setItem(patientLocationKey(user.id), JSON.stringify(scopedLoc));
      } catch {
        // ignore storage errors
      }
      if (scopedLoc.lat !== null && scopedLoc.lng !== null) {
        // Persist temporary search coordinates WITHOUT overwriting the patient's saved profile default_city
        apiFetch("/patients/me", {
          method: "PATCH",
          body: JSON.stringify({
            selected_latitude: scopedLoc.lat,
            selected_longitude: scopedLoc.lng,
            selected_address: scopedLoc.selected_address || scopedLoc.label,
          }),
        }).catch(() => {});
      }
    },
    [user, recordRecentPatientLocation]
  );

  // Explicit user-triggered GPS location detection for Patient (NEVER runs before login!)
  const detectCurrentLocation = useCallback(async (): Promise<PatientLocation> => {
    if (!user || user.role !== "PATIENT") {
      return UNSET_LOCATION;
    }
    setDetectingLocation(true);
    setLocationError(null);
    try {
      if (typeof navigator === "undefined" || !navigator.geolocation) {
        setLocationError("Device GPS geolocation is unavailable in this browser. Please choose a location on the map or search manually.");
        return UNSET_LOCATION;
      }
      const coords = await new Promise<GeolocationCoordinates>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => resolve(pos.coords),
          (err) => reject(err),
          { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
        );
      });

      const res = await apiFetch<CurrentLocationApiResponse>(
        `/location/current?lat=${encodeURIComponent(String(coords.latitude))}&lng=${encodeURIComponent(String(coords.longitude))}`,
        { skipAuth: true }
      );
      const addr = res.formatted_address || res.label || res.city || `${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)}`;
      const nextLoc: PatientLocation = {
        patient_id: user.id,
        label: res.label || res.city || addr,
        city: res.city || res.label || "",
        selected_address: addr,
        lat: res.lat ?? Number(coords.latitude.toFixed(6)),
        lng: res.lng ?? Number(coords.longitude.toFixed(6)),
        source: "gps",
      };
      setLocationState(nextLoc);
      recordRecentPatientLocation(user.id, {
        label: nextLoc.label,
        city: nextLoc.city,
        selected_address: nextLoc.selected_address,
        lat: nextLoc.lat,
        lng: nextLoc.lng,
        source: "gps",
      });
      try {
        localStorage.setItem(patientLocationKey(user.id), JSON.stringify(nextLoc));
      } catch {
        // ignore
      }
      apiFetch("/patients/me", {
        method: "PATCH",
        body: JSON.stringify({
          selected_latitude: nextLoc.lat,
          selected_longitude: nextLoc.lng,
          selected_address: nextLoc.selected_address,
        }),
      }).catch(() => {});
      return nextLoc;
    } catch (err: any) {
      const code = err?.code;
      const msg =
        code === 1
          ? "Location permission was denied. Please choose your location on the map or search manually."
          : "Unable to detect device GPS location. Please choose your location on the map or search manually.";
      setLocationError(msg);
      return UNSET_LOCATION;
    } finally {
      setDetectingLocation(false);
    }
  }, [user, recordRecentPatientLocation]);

  useEffect(() => {
    try {
      // Remove any legacy shared location key from older builds so roles never share location
      localStorage.removeItem("pharmiq_location");
      const raw = localStorage.getItem("pharmiq_user");
      const token = localStorage.getItem("pharmiq_access_token");
      if (raw && token) {
        const parsedUser = JSON.parse(raw) as AuthUser;
        setUser(parsedUser);
        if (parsedUser.role === "PATIENT") {
          setPharmacyLocation(null);
          hydratePatientLocation(parsedUser.id);
        } else if (parsedUser.role === "PHARMACY_OWNER") {
          setLocationState(UNSET_LOCATION);
          setRecentLocations([]);
          refreshPharmacyLocation();
        } else {
          setLocationState(UNSET_LOCATION);
          setRecentLocations([]);
          setPharmacyLocation(null);
        }
      }
    } catch {
      clearStoredTokens();
    } finally {
      setLoading(false);
    }
  }, [hydratePatientLocation, refreshPharmacyLocation]);

  const setSessionFromTokenResponse = useCallback(
    (data: { access_token: string; refresh_token: string; user: AuthUser }) => {
      setStoredTokens(data.access_token, data.refresh_token);
      localStorage.setItem("pharmiq_user", JSON.stringify(data.user));
      setUser(data.user);
      setLocationError(null);
      setAdminAreaFilter("");
      setLocationSelectorOpen(false);
      if (data.user.role === "PATIENT") {
        setPharmacyLocation(null);
        hydratePatientLocation(data.user.id);
      } else if (data.user.role === "PHARMACY_OWNER") {
        setLocationState(UNSET_LOCATION);
        setRecentLocations([]);
        refreshPharmacyLocation();
      } else {
        setLocationState(UNSET_LOCATION);
        setRecentLocations([]);
        setPharmacyLocation(null);
      }
    },
    [hydratePatientLocation, refreshPharmacyLocation]
  );

  const login = useCallback(
    async (identifier: string, password: string) => {
      const data = await apiFetch<{ access_token: string; refresh_token: string; user: AuthUser }>(
        "/auth/login",
        {
          method: "POST",
          skipAuth: true,
          body: JSON.stringify({ identifier, password }),
        }
      );
      setSessionFromTokenResponse(data);
      return data.user;
    },
    [setSessionFromTokenResponse]
  );

  const logout = useCallback(async () => {
    try {
      const refresh = localStorage.getItem("pharmiq_refresh_token");
      await apiFetch("/auth/logout", {
        method: "POST",
        body: JSON.stringify({ refresh_token: refresh }),
      });
    } catch {
      // clear locally regardless
    } finally {
      clearStoredTokens();
      setUser(null);
      setLocationState(UNSET_LOCATION);
      setRecentLocations([]);
      setLocationError(null);
      setLocationSelectorOpen(false);
      setPharmacyLocation(null);
      setAdminAreaFilter("");
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        location,
        recentLocations,
        locationSelectorOpen,
        openLocationSelector,
        closeLocationSelector,
        detectingLocation,
        locationError,
        clearLocationError,
        setLocation,
        detectCurrentLocation,
        pharmacyLocation,
        refreshPharmacyLocation,
        updatePharmacyBusinessLocation,
        adminAreaFilter,
        setAdminAreaFilter,
        login,
        logout,
        setSessionFromTokenResponse,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
