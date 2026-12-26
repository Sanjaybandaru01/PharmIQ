import React, { useEffect, useState } from "react";
import { SafeAreaView, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useMobileAuth } from "@/context/AuthContext";
import { mobileFetch } from "@/lib/api";
import { Colors, Radius } from "@/theme/tokens";

export default function MobileSearchScreen() {
  const { location } = useMobileAuth();
  const params = useLocalSearchParams<{ q?: string; medicine_ids?: string }>();
  const [q, setQ] = useState(params.q || "");
  const [sortBy, setSortBy] = useState<"distance_asc" | "price_asc" | "price_desc">("distance_asc");
  const [availability, setAvailability] = useState<"all" | "in_stock">("all");
  const [offers, setOffers] = useState<any[]>([]);

  const load = () => {
    const qs = new URLSearchParams({
      sort_by: sortBy,
      availability,
    });
    if (location.lat !== null && location.lng !== null) {
      qs.set("lat", String(location.lat));
      qs.set("lng", String(location.lng));
    }
    if (params.medicine_ids && !q.trim()) {
      qs.set("medicine_ids", params.medicine_ids);
    } else if (q.trim()) {
      qs.set("q", q.trim());
    }
    mobileFetch<{ items: any[] }>(`/medicines/search?${qs.toString()}`, { skipAuth: true })
      .then((res) => setOffers(res.items || []))
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, [location, sortBy, availability]);

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.title}>Nearby Medicine Availability</Text>
        <View style={styles.searchRow}>
          <TextInput
            style={styles.input}
            placeholder="Search medicine name, brand or composition..."
            value={q}
            onChangeText={setQ}
          />
          <TouchableOpacity style={styles.searchBtn} onPress={load}>
            <Text style={styles.searchBtnText}>Search</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.filterRow}>
          {[
            { id: "distance_asc", label: "Nearest" },
            { id: "price_asc", label: "Price: Low-High" },
            { id: "price_desc", label: "Price: High-Low" },
          ].map((f) => (
            <TouchableOpacity
              key={f.id}
              style={[styles.pill, sortBy === f.id && styles.pillActive]}
              onPress={() => setSortBy(f.id as any)}
            >
              <Text style={[styles.pillText, sortBy === f.id && { color: Colors.white }]}>{f.label}</Text>
            </TouchableOpacity>
          ))}
          <TouchableOpacity
            style={[styles.pill, availability === "in_stock" && styles.pillActive]}
            onPress={() => setAvailability(availability === "in_stock" ? "all" : "in_stock")}
          >
            <Text style={[styles.pillText, availability === "in_stock" && { color: Colors.white }]}>
              In Stock
            </Text>
          </TouchableOpacity>
        </View>

        {offers.length === 0 ? (
          <View style={styles.card}>
            <Text style={styles.med}>No matching medicines found.</Text>
          </View>
        ) : (
          offers.map((o) => (
            <View key={o.inventory_item_id} style={styles.card}>
              <View style={styles.topRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.brand}>{o.brand_name}</Text>
                  <Text style={styles.med}>{o.medicine_name}</Text>
                  <Text style={styles.med}>
                    {o.dosage_form} • {o.strength}
                  </Text>
                </View>
                <Text style={styles.price}>₹{o.price.toFixed(2)}</Text>
              </View>
              <Text style={styles.meta}>
                {o.pharmacy_name} • {o.distance_km} km • {o.stock_freshness.replaceAll("_", " ")}
              </Text>
              {o.availability_message && (
                <Text style={styles.unavail}>{o.availability_message}</Text>
              )}
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.softBg },
  scroll: { padding: 16, gap: 12 },
  title: { fontSize: 22, fontWeight: "800", color: Colors.deepTeal },
  searchRow: { flexDirection: "row", gap: 8 },
  input: {
    flex: 1,
    backgroundColor: Colors.white,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  searchBtn: {
    backgroundColor: Colors.primaryGreen,
    borderRadius: Radius.md,
    paddingHorizontal: 16,
    justifyContent: "center",
  },
  searchBtnText: { color: Colors.white, fontWeight: "700" },
  filterRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  pill: {
    backgroundColor: Colors.white,
    borderRadius: Radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  pillActive: { backgroundColor: Colors.deepTeal },
  pillText: { fontSize: 11, fontWeight: "700", color: Colors.deepTeal },
  card: {
    backgroundColor: Colors.white,
    borderRadius: Radius.card,
    padding: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 4,
  },
  topRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
  brand: { fontWeight: "800", fontSize: 15, color: Colors.deepTeal },
  med: { fontSize: 12, color: Colors.textSecondary },
  price: { fontSize: 17, fontWeight: "800", color: Colors.primaryGreen },
  meta: { fontSize: 12, color: Colors.textSecondary, marginTop: 4 },
  unavail: { fontSize: 12, fontWeight: "700", color: Colors.error, marginTop: 2 },
});
