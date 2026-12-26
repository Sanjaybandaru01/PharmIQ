import React, { useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useRouter } from "expo-router";
import { BrandMark } from "@/components/BrandMark";
import { useMobileAuth } from "@/context/AuthContext";
import { mobileFetch } from "@/lib/api";
import { Colors, Radius } from "@/theme/tokens";

export default function MobileAuthScreen() {
  const { login, setSession } = useMobileAuth();
  const router = useRouter();

  const [mode, setMode] = useState<"login" | "register" | "otp">("login");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [demoOtpHint, setDemoOtpHint] = useState<string | null>(null);
  const [consent, setConsent] = useState(true);
  const [busy, setBusy] = useState(false);

  const handleLogin = async () => {
    setBusy(true);
    try {
      await login(email.trim(), password);
      router.replace("/(tabs)");
    } catch (e: any) {
      Alert.alert("Sign in failed", e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDemoLogin = async () => {
    setBusy(true);
    try {
      await login("patient@pharmiq.demo", "Patient@123");
      router.replace("/(tabs)");
    } catch (e: any) {
      Alert.alert("Demo login failed", e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async () => {
    if (!consent) {
      Alert.alert("Consent required", "Please accept terms and privacy consent.");
      return;
    }
    setBusy(true);
    try {
      const res = await mobileFetch("/auth/register", {
        method: "POST",
        skipAuth: true,
        body: JSON.stringify({
          full_name: fullName,
          email,
          mobile_number: mobile,
          password,
          role: "PATIENT",
          consent_accepted: true,
        }),
      });
      await setSession(res.access_token, res.refresh_token, res.user);
      setDemoOtpHint(res.demo_otp_hint || null);
      setMode("otp");
    } catch (e: any) {
      Alert.alert("Registration failed", e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async () => {
    setBusy(true);
    try {
      await mobileFetch("/auth/verify-otp", {
        method: "POST",
        skipAuth: true,
        body: JSON.stringify({ target: mobile, otp_code: otp, purpose: "REGISTER" }),
      });
      router.replace("/(tabs)");
    } catch (e: any) {
      Alert.alert("OTP error", e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.card}>
        <BrandMark />
        <Text style={styles.title}>
          {mode === "login"
            ? "Patient Sign In"
            : mode === "register"
            ? "Create Patient Account"
            : "Verify Mobile OTP"}
        </Text>

        {mode === "login" && (
          <>
            <TextInput
              style={styles.input}
              placeholder="Email or mobile number"
              autoCapitalize="none"
              value={email}
              onChangeText={setEmail}
            />
            <TextInput
              style={styles.input}
              placeholder="Password"
              secureTextEntry
              value={password}
              onChangeText={setPassword}
            />
            <TouchableOpacity style={styles.primaryBtn} onPress={handleLogin} disabled={busy}>
              <Text style={styles.primaryText}>{busy ? "Signing in..." : "Sign In"}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.demoBtn} onPress={handleDemoLogin} disabled={busy}>
              <Text style={styles.demoText}>Quick Demo Login (patient@pharmiq.demo)</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setMode("register")}>
              <Text style={styles.link}>New to PHARMIQ? Create Patient Account</Text>
            </TouchableOpacity>
          </>
        )}

        {mode === "register" && (
          <>
            <TextInput style={styles.input} placeholder="Full Name" value={fullName} onChangeText={setFullName} />
            <TextInput
              style={styles.input}
              placeholder="Mobile (+91...)"
              value={mobile}
              onChangeText={setMobile}
            />
            <TextInput
              style={styles.input}
              placeholder="Email"
              autoCapitalize="none"
              value={email}
              onChangeText={setEmail}
            />
            <TextInput
              style={styles.input}
              placeholder="Password (min 8 chars)"
              secureTextEntry
              value={password}
              onChangeText={setPassword}
            />
            <TouchableOpacity onPress={() => setConsent(!consent)}>
              <Text style={styles.consent}>
                {consent ? "[✓]" : "[ ]"} I accept Terms, Privacy Policy & DPDP consent
              </Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.primaryBtn} onPress={handleRegister} disabled={busy}>
              <Text style={styles.primaryText}>{busy ? "Creating..." : "Register & Send OTP"}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setMode("login")}>
              <Text style={styles.link}>Already have an account? Sign In</Text>
            </TouchableOpacity>
          </>
        )}

        {mode === "otp" && (
          <>
            {demoOtpHint && <Text style={styles.hint}>Demo OTP: {demoOtpHint}</Text>}
            <TextInput
              style={styles.input}
              placeholder="6-digit OTP"
              keyboardType="number-pad"
              value={otp}
              onChangeText={setOtp}
            />
            <TouchableOpacity style={styles.primaryBtn} onPress={handleVerifyOtp} disabled={busy}>
              <Text style={styles.primaryText}>Verify & Continue</Text>
            </TouchableOpacity>
          </>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, backgroundColor: Colors.softBg, padding: 20, justifyContent: "center" },
  card: {
    backgroundColor: Colors.white,
    borderRadius: Radius.card,
    padding: 24,
    gap: 12,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  title: { fontSize: 22, fontWeight: "800", color: Colors.deepTeal, marginTop: 8 },
  input: {
    backgroundColor: Colors.softBg,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
  },
  primaryBtn: {
    backgroundColor: Colors.primaryGreen,
    borderRadius: Radius.md,
    paddingVertical: 14,
    alignItems: "center",
  },
  primaryText: { color: Colors.white, fontWeight: "700", fontSize: 15 },
  demoBtn: {
    backgroundColor: Colors.mintBg,
    borderRadius: Radius.md,
    paddingVertical: 12,
    alignItems: "center",
  },
  demoText: { color: Colors.deepTeal, fontWeight: "700", fontSize: 13 },
  link: { textAlign: "center", color: Colors.primaryGreen, fontWeight: "600", marginTop: 6 },
  consent: { fontSize: 12, color: Colors.textSecondary },
  hint: { fontSize: 13, color: Colors.success, fontWeight: "700" },
});
