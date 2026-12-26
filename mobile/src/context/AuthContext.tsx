import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { mobileFetch } from "@/lib/api";

export interface MobileUser {
  id: string;
  full_name: string;
  email: string;
  mobile_number: string;
  role: "PATIENT" | "PHARMACY_OWNER" | "ADMIN";
}

export interface MobileLocation {
  city: string;
  address: string;
  lat: number | null;
  lng: number | null;
}

interface AuthCtx {
  user: MobileUser | null;
  loading: boolean;
  location: MobileLocation;
  setLocation: (loc: MobileLocation) => Promise<void>;
  login: (identifier: string, password: string) => Promise<void>;
  setSession: (access: string, refresh: string, user: MobileUser) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthCtx | null>(null);

const UNSET_MOBILE_LOCATION: MobileLocation = {
  city: "Set Location",
  address: "",
  lat: null,
  lng: null,
};

function mobileLocationKey(patientId: string) {
  return `pharmiq_mobile_loc_${patientId}`;
}

export function MobileAuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<MobileUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [locationState, setLocationState] = useState<MobileLocation>(UNSET_MOBILE_LOCATION);

  const hydratePatientLocation = useCallback(async (patientId: string) => {
    try {
      const saved = await AsyncStorage.getItem(mobileLocationKey(patientId));
      if (saved) {
        setLocationState(JSON.parse(saved));
      }
      const me = await mobileFetch<any>("/patients/me");
      const prof = me?.profile;
      if (prof && prof.selected_latitude != null && prof.selected_longitude != null) {
        const next: MobileLocation = {
          city: prof.default_city || prof.selected_address || "Selected Location",
          address: prof.selected_address || prof.default_city || "",
          lat: prof.selected_latitude,
          lng: prof.selected_longitude,
        };
        setLocationState(next);
        await AsyncStorage.setItem(mobileLocationKey(patientId), JSON.stringify(next));
      }
    } catch {
      // ignore offline or unauthenticated error
    }
  }, []);

  useEffect(() => {
    AsyncStorage.getItem("pharmiq_mobile_user")
      .then(async (raw) => {
        if (raw) {
          const parsed = JSON.parse(raw) as MobileUser;
          setUser(parsed);
          if (parsed.role === "PATIENT") {
            await hydratePatientLocation(parsed.id);
          }
        }
      })
      .finally(() => setLoading(false));
  }, [hydratePatientLocation]);

  const setLocation = async (loc: MobileLocation) => {
    setLocationState(loc);
    if (!user || user.role !== "PATIENT") return;
    try {
      await AsyncStorage.setItem(mobileLocationKey(user.id), JSON.stringify(loc));
      if (loc.lat !== null && loc.lng !== null) {
        await mobileFetch("/patients/me", {
          method: "PATCH",
          body: JSON.stringify({
            default_city: loc.city,
            selected_latitude: loc.lat,
            selected_longitude: loc.lng,
            selected_address: loc.address || loc.city,
          }),
        });
      }
    } catch {
      // keep local state even if backend sync fails temporarily
    }
  };

  const setSession = async (access: string, refresh: string, usr: MobileUser) => {
    await AsyncStorage.setItem("pharmiq_mobile_access", access);
    await AsyncStorage.setItem("pharmiq_mobile_refresh", refresh);
    await AsyncStorage.setItem("pharmiq_mobile_user", JSON.stringify(usr));
    setUser(usr);
    if (usr.role === "PATIENT") {
      await hydratePatientLocation(usr.id);
    }
  };

  const login = async (identifier: string, password: string) => {
    const res = await mobileFetch<{
      access_token: string;
      refresh_token: string;
      user: MobileUser;
    }>("/auth/login", {
      method: "POST",
      skipAuth: true,
      body: JSON.stringify({ identifier, password }),
    });
    if (res.user.role !== "PATIENT") {
      throw new Error("Mobile app is exclusively for PATIENT accounts. Use the web dashboard for Owner/Admin.");
    }
    await setSession(res.access_token, res.refresh_token, res.user);
  };

  const logout = async () => {
    await AsyncStorage.multiRemove([
      "pharmiq_mobile_access",
      "pharmiq_mobile_refresh",
      "pharmiq_mobile_user",
    ]);
    setUser(null);
    setLocationState(UNSET_MOBILE_LOCATION);
  };

  return (
    <AuthContext.Provider value={{ user, loading, location: locationState, setLocation, login, setSession, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useMobileAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useMobileAuth must be used inside MobileAuthProvider");
  return ctx;
}
