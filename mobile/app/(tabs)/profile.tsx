import React from "react";
import { SafeAreaView, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useRouter } from "expo-router";
import { useMobileAuth } from "@/context/AuthContext";
import { Colors, Radius } from "@/theme/tokens";

export default function MobileProfileScreen() {
  const { user, location, logout } = useMobileAuth();
  const router = useRouter();

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.header}>
          <Text style={styles.title}>Patient Profile</Text>
          {user && (
            <TouchableOpacity onPress={logout}>
              <Text style={styles.logout}>Logout</Text>
            </TouchableOpacity>
          )}
        </View>

        {!user ? (
          <TouchableOpacity style={styles.loginBtn} onPress={() => router.push("/auth")}>
            <Text style={styles.loginText}>Sign In or Register</Text>
          </TouchableOpacity>
        ) : (
          <View style={styles.profileCard}>
            <Text style={styles.pName}>{user.full_name}</Text>
            <Text style={styles.pSub}>{user.email}</Text>
            <Text style={styles.pSub}>{user.mobile_number}</Text>
            <Text style={styles.pSub}>Location: {location.city}</Text>
          </View>
        )}

        <View style={styles.card}>
          <Text style={styles.cardTitle}>About PHARMIQ</Text>
          <Text style={styles.cardBody}>
            PHARMIQ helps patients discover nearby pharmacy availability and compare medicine prices accurately. Licensed pharmacists verify prescriptions in person.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.softBg },
  scroll: { padding: 16, gap: 12 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  title: { fontSize: 22, fontWeight: "800", color: Colors.deepTeal },
  logout: { color: Colors.error, fontWeight: "700", fontSize: 13 },
  loginBtn: {
    backgroundColor: Colors.primaryGreen,
    borderRadius: Radius.md,
    paddingVertical: 14,
    alignItems: "center",
  },
  loginText: { color: Colors.white, fontWeight: "700" },
  profileCard: {
    backgroundColor: Colors.mintBg,
    borderRadius: Radius.card,
    padding: 16,
    gap: 4,
  },
  pName: { fontWeight: "800", color: Colors.deepTeal, fontSize: 16 },
  pSub: { fontSize: 13, color: Colors.textSecondary },
  card: {
    backgroundColor: Colors.white,
    borderRadius: Radius.card,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 6,
  },
  cardTitle: { fontWeight: "800", fontSize: 14, color: Colors.deepTeal },
  cardBody: { fontSize: 12, color: Colors.textSecondary, lineHeight: 18 },
});
