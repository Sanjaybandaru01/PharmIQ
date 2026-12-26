import React, { useEffect, useState } from "react";
import { Modal, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { BrandMark } from "@/components/BrandMark";
import { useMobileAuth } from "@/context/AuthContext";
import { mobileFetch } from "@/lib/api";
import { Colors, Radius } from "@/theme/tokens";

export default function MobileHomeScreen() {
  const { user, location, setLocation } = useMobileAuth();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [nearby, setNearby] = useState<any[]>([]);
  const [locModalOpen, setLocModalOpen] = useState(false);
  const [locSearch, setLocSearch] = useState("");
  const [locResults, setLocResults] = useState<any[]>([]);
  const [locBusy, setLocBusy] = useState(false);

  useEffect(() => {
    const qs =
      location.lat !== null && location.lng !== null
        ? `?lat=${location.lat}&lng=${location.lng}`
        : "";
    mobileFetch<{ items: any[] }>(`/pharmacies/nearby${qs}`, { skipAuth: true })
      .then((res) => setNearby(res.items || []))
      .catch(() => {});
  }, [location]);

  const searchPlaces = async () => {
    if (locSearch.trim().length < 2) return;
    setLocBusy(true);
    try {
      const res = await mobileFetch<{ items: any[] }>(
        `/location/geocode?q=${encodeURIComponent(locSearch.trim())}`,
        { skipAuth: true }
      );
      setLocResults(res.items || []);
    } catch {
      setLocResults([]);
    } finally {
      setLocBusy(false);
    }
  };

  const detectCurrent = async () => {
    setLocBusy(true);
    try {
      const res = await mobileFetch<any>("/location/current", { skipAuth: true });
      if (res.detected && res.lat != null && res.lng != null) {
        await setLocation({
          city: res.city || res.label || "Detected Location",
          address: res.formatted_address || res.label || "",
          lat: res.lat,
          lng: res.lng,
        });
        setLocModalOpen(false);
      }
    } finally {
      setLocBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.header}>
          <BrandMark />
          {user && (
            <TouchableOpacity style={styles.locPill} onPress={() => setLocModalOpen(true)}>
              <Ionicons name="location-outline" size={14} color={Colors.primaryGreen} />
              <Text style={styles.locText}>{location.city}</Text>
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.heroCard}>
          <Text style={styles.heroTitle}>Your Prescription. Smarter Medicine Discovery.</Text>
          <Text style={styles.heroSub}>
            Upload a prescription or search medicines to compare verified pharmacy prices nearby.
          </Text>
          <TextInput
            style={styles.searchInput}
            placeholder="Search medicine name, brand or composition..."
            placeholderTextColor={Colors.textSecondary}
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => router.push({ pathname: "/(tabs)/search", params: { q: query } })}
          />
          <View style={styles.ctaRow}>
            <TouchableOpacity style={styles.ctaPrimary} onPress={() => router.push("/(tabs)/scan")}>
              <Text style={styles.ctaPrimaryText}>Upload Prescription</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.ctaSecondary}
              onPress={() => router.push({ pathname: "/(tabs)/search", params: { q: query } })}
            >
              <Text style={styles.ctaSecondaryText}>Search Medicines</Text>
            </TouchableOpacity>
          </View>
        </View>

        {!user && (
          <TouchableOpacity style={styles.authBanner} onPress={() => router.push("/auth")}>
            <Text style={styles.authTitle}>Sign in or register as a Patient →</Text>
            <Text style={styles.authSub}>Upload prescriptions, set your location, and compare verified stock</Text>
          </TouchableOpacity>
        )}

        <Text style={styles.sectionTitle}>Nearby Verified Pharmacies</Text>
        {nearby.length === 0 ? (
          <View style={styles.phCard}>
            <Text style={styles.phAddr}>No nearby pharmacy availability found.</Text>
          </View>
        ) : (
          nearby.map((ph) => (
            <View key={ph.id} style={styles.phCard}>
              <View style={styles.phRow}>
                <Text style={styles.phName}>{ph.name}</Text>
                <Text style={styles.phDist}>
                  {ph.distance_km != null ? `${ph.distance_km} km` : ph.city}
                </Text>
              </View>
              <Text style={styles.phAddr}>{ph.address}</Text>
              <Text style={styles.phFresh}>
                {ph.stock_freshness.replaceAll("_", " ")} • {ph.available_medicine_count} medicines in stock
              </Text>
            </View>
          ))
        )}
      </ScrollView>

      <Modal visible={locModalOpen} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.sectionTitle}>Choose Search Location</Text>
            <TouchableOpacity style={styles.ctaSecondary} onPress={detectCurrent} disabled={locBusy}>
              <Text style={styles.ctaSecondaryText}>
                {locBusy ? "Detecting..." : "Use Current Location"}
              </Text>
            </TouchableOpacity>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <TextInput
                style={[styles.searchInput, { flex: 1, borderWidth: 1, borderColor: Colors.border }]}
                placeholder="Search city, area, street, or PIN..."
                value={locSearch}
                onChangeText={setLocSearch}
              />
              <TouchableOpacity style={styles.locPill} onPress={searchPlaces}>
                <Text style={styles.locText}>Find</Text>
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 200 }}>
              {locResults.map((item, idx) => (
                <TouchableOpacity
                  key={`${item.lat}-${item.lng}-${idx}`}
                  style={styles.phCard}
                  onPress={async () => {
                    await setLocation({
                      city: item.city || item.label,
                      address: item.label,
                      lat: item.lat,
                      lng: item.lng,
                    });
                    setLocModalOpen(false);
                  }}
                >
                  <Text style={styles.phName}>{item.city}</Text>
                  <Text style={styles.phAddr}>{item.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <TouchableOpacity style={styles.locPill} onPress={() => setLocModalOpen(false)}>
              <Text style={styles.locText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.softBg },
  scroll: { padding: 16, gap: 14 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  locPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: Colors.white,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  locText: { fontSize: 12, fontWeight: "700", color: Colors.deepTeal },
  heroCard: {
    backgroundColor: Colors.deepTeal,
    borderRadius: Radius.card,
    padding: 20,
    gap: 10,
  },
  heroTitle: { color: Colors.white, fontSize: 22, fontWeight: "800", lineHeight: 28 },
  heroSub: { color: "#EAF7F2", fontSize: 13, lineHeight: 19 },
  searchInput: {
    backgroundColor: Colors.white,
    borderRadius: Radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: Colors.textPrimary,
  },
  ctaRow: { flexDirection: "row", gap: 10, marginTop: 4 },
  ctaPrimary: {
    flex: 1,
    backgroundColor: Colors.white,
    borderRadius: Radius.md,
    paddingVertical: 12,
    alignItems: "center",
  },
  ctaPrimaryText: { color: Colors.deepTeal, fontWeight: "800", fontSize: 13 },
  ctaSecondary: {
    flex: 1,
    backgroundColor: Colors.primaryGreen,
    borderRadius: Radius.md,
    paddingVertical: 12,
    alignItems: "center",
  },
  ctaSecondaryText: { color: Colors.white, fontWeight: "800", fontSize: 13 },
  authBanner: {
    backgroundColor: Colors.mintBg,
    borderRadius: Radius.card,
    padding: 14,
    borderWidth: 1,
    borderColor: "rgba(21,155,117,0.25)",
  },
  authTitle: { fontWeight: "800", color: Colors.deepTeal, fontSize: 14 },
  authSub: { color: Colors.textSecondary, fontSize: 12, marginTop: 2 },
  sectionTitle: { fontSize: 16, fontWeight: "800", color: Colors.deepTeal, marginTop: 6 },
  phCard: {
    backgroundColor: Colors.white,
    borderRadius: Radius.card,
    padding: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 4,
  },
  phRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  phName: { fontWeight: "700", fontSize: 14, color: Colors.deepTeal, flex: 1 },
  phDist: { fontWeight: "800", fontSize: 12, color: Colors.primaryGreen },
  phAddr: { fontSize: 12, color: Colors.textSecondary },
  phFresh: { fontSize: 11, fontWeight: "600", color: Colors.success, marginTop: 4 },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "center",
    padding: 16,
  },
  modalCard: {
    backgroundColor: Colors.white,
    borderRadius: Radius.card,
    padding: 16,
    gap: 12,
  },
});
