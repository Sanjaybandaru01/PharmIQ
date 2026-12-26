import React, { useState } from "react";
import { Alert, Image, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import { useRouter } from "expo-router";
import { useMobileAuth } from "@/context/AuthContext";
import { mobileFetch } from "@/lib/api";
import { Colors, Radius } from "@/theme/tokens";

interface PendingUpload {
  uri: string;
  name: string;
  type: string;
  isImage: boolean;
  fromCamera: boolean;
}

export default function MobileScanScreen() {
  const { user } = useMobileAuth();
  const router = useRouter();
  const [pendingUpload, setPendingUpload] = useState<PendingUpload | null>(null);
  const [rx, setRx] = useState<any>(null);
  const [items, setItems] = useState<any[]>([]);
  const [editing, setEditing] = useState(false);
  const [uploading, setUploading] = useState(false);

  const processUpload = async () => {
    if (!pendingUpload) return;
    if (!user) {
      router.push("/auth");
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", {
        uri: pendingUpload.uri,
        name: pendingUpload.name,
        type: pendingUpload.type,
      } as any);
      const created = await mobileFetch<any>("/prescriptions/upload", { method: "POST", body: fd });
      if (created.ai_job?.status === "FAILED") {
        Alert.alert("OCR failed", created.ai_job.error_message || "Could not extract medicines from file.");
        return;
      }
      setPendingUpload(null);
      setRx(created);
      setItems(created.items || []);
      setEditing(Boolean(created.ai_job?.requires_professional_review));
    } catch (e: any) {
      Alert.alert("Upload failed", e.message);
    } finally {
      setUploading(false);
    }
  };

  const captureCamera = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("Permission required", "Camera access is needed to photograph prescriptions.");
      return;
    }
    const res = await ImagePicker.launchCameraAsync({ quality: 0.85 });
    if (!res.canceled && res.assets[0]) {
      const a = res.assets[0];
      setRx(null);
      setItems([]);
      setPendingUpload({
        uri: a.uri,
        name: a.fileName || `camera_rx_${Date.now()}.jpg`,
        type: a.mimeType || "image/jpeg",
        isImage: true,
        fromCamera: true,
      });
    }
  };

  const pickDocument = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: ["image/*", "application/pdf"] });
    if (!res.canceled && res.assets[0]) {
      const a = res.assets[0];
      const mime = a.mimeType || (a.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "image/jpeg");
      setRx(null);
      setItems([]);
      setPendingUpload({
        uri: a.uri,
        name: a.name,
        type: mime,
        isImage: mime.startsWith("image/"),
        fromCamera: false,
      });
    }
  };

  const confirmDetails = async () => {
    if (!rx) return;
    try {
      const updated = await mobileFetch<any>(`/prescriptions/${rx.id}/items`, {
        method: "PATCH",
        body: JSON.stringify({
          confirm_prescription_review: true,
          items: items.map((it) => ({
            id: it.id,
            extracted_name: it.extracted_name,
            active_ingredient: it.active_ingredient,
            strength: it.strength,
            dosage_form: it.dosage_form,
            release_mechanism: it.release_mechanism,
            quantity: it.quantity || null,
            confirm_verified: true,
          })),
        }),
      });
      setRx(updated);
      setItems(updated.items || []);
      setEditing(false);
      const ids = (updated.items || []).map((i: any) => i.matched_medicine_id).filter(Boolean).join(",");
      router.push({ pathname: "/(tabs)/search", params: ids ? { medicine_ids: ids } : { q: items[0]?.extracted_name || "" } });
    } catch (e: any) {
      Alert.alert("Error", e.message);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.title}>Upload Prescription</Text>
        <Text style={styles.sub}>
          Take a photo or choose an existing JPG/PNG/PDF file, preview it, and verify extracted medicines.
        </Text>

        <View style={styles.btnRow}>
          <TouchableOpacity style={styles.primaryBtn} onPress={captureCamera} disabled={uploading}>
            <Text style={styles.primaryText}>Take Photo</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.secondaryBtn} onPress={pickDocument} disabled={uploading}>
            <Text style={styles.secondaryText}>Upload Existing File</Text>
          </TouchableOpacity>
        </View>

        {pendingUpload && (
          <View style={styles.card}>
            <Text style={styles.lineTag}>Preview: {pendingUpload.name}</Text>
            {pendingUpload.isImage ? (
              <Image source={{ uri: pendingUpload.uri }} style={styles.previewImg} resizeMode="contain" />
            ) : (
              <View style={styles.pdfBadge}>
                <Text style={styles.detail}>PDF Document ready for OCR processing</Text>
              </View>
            )}
            <View style={styles.btnRow}>
              <TouchableOpacity
                style={styles.secondaryBtn}
                disabled={uploading}
                onPress={pendingUpload.fromCamera ? captureCamera : pickDocument}
              >
                <Text style={styles.secondaryText}>
                  {pendingUpload.fromCamera ? "Retake Photo" : "Change File"}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.primaryBtn} onPress={processUpload} disabled={uploading}>
                <Text style={styles.primaryText}>{uploading ? "Extracting..." : "Confirm & Extract"}</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {rx && (
          <View style={styles.promptBox}>
            <Text style={styles.promptTitle}>
              Verify Your Medicines — Are these medicines extracted correctly?
            </Text>
          </View>
        )}

        {items.map((it, idx) => {
          const uncertain = it.ocr_confidence < 0.72 || !it.extracted_name;
          return (
            <View key={it.id} style={styles.card}>
              <Text style={styles.lineTag}>
                Medicine #{it.line_number} • Confidence: {Math.round(it.ocr_confidence * 100)}%
              </Text>
              {uncertain && (
                <Text style={styles.warning}>
                  Needs verification — Medicine name could not be identified confidently. Please check and correct it.
                </Text>
              )}
              {editing ? (
                <>
                  <TextInput
                    style={styles.input}
                    placeholder="Medicine name"
                    value={it.extracted_name}
                    onChangeText={(val) =>
                      setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, extracted_name: val } : x)))
                    }
                  />
                  <View style={styles.row2}>
                    <TextInput
                      style={[styles.input, { flex: 1 }]}
                      placeholder="Strength"
                      value={it.strength || ""}
                      onChangeText={(val) =>
                        setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, strength: val } : x)))
                      }
                    />
                    <TextInput
                      style={[styles.input, { flex: 1 }]}
                      placeholder="Form"
                      value={it.dosage_form || ""}
                      onChangeText={(val) =>
                        setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, dosage_form: val } : x)))
                      }
                    />
                  </View>
                </>
              ) : (
                <View style={{ gap: 2 }}>
                  <Text style={styles.detail}>Name: {it.extracted_name || "Information not available."}</Text>
                  <Text style={styles.detail}>Strength: {it.strength || "Information not available."}</Text>
                  <Text style={styles.detail}>Form: {it.dosage_form || "Information not available."}</Text>
                  <Text style={styles.detail}>Quantity: {it.quantity ?? "Not specified"}</Text>
                </View>
              )}
            </View>
          );
        })}

        {rx && (
          <View style={styles.btnRow}>
            <TouchableOpacity style={styles.secondaryBtn} onPress={() => setEditing(!editing)}>
              <Text style={styles.secondaryText}>{editing ? "Preview Details" : "Edit Details"}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.primaryBtn} onPress={confirmDetails}>
              <Text style={styles.primaryText}>Confirm Medicines</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.softBg },
  scroll: { padding: 16, gap: 12 },
  title: { fontSize: 22, fontWeight: "800", color: Colors.deepTeal },
  sub: { fontSize: 13, color: Colors.textSecondary },
  btnRow: { flexDirection: "row", gap: 10 },
  primaryBtn: {
    flex: 1,
    backgroundColor: Colors.primaryGreen,
    borderRadius: Radius.md,
    paddingVertical: 13,
    alignItems: "center",
  },
  primaryText: { color: Colors.white, fontWeight: "700", fontSize: 13 },
  secondaryBtn: {
    flex: 1,
    backgroundColor: Colors.mintBg,
    borderRadius: Radius.md,
    paddingVertical: 13,
    alignItems: "center",
  },
  secondaryText: { color: Colors.deepTeal, fontWeight: "700", fontSize: 13 },
  promptBox: { backgroundColor: Colors.mintBg, borderRadius: Radius.md, padding: 12 },
  promptTitle: { fontSize: 13, fontWeight: "700", color: Colors.deepTeal },
  card: {
    backgroundColor: Colors.white,
    borderRadius: Radius.card,
    padding: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 8,
  },
  previewImg: {
    width: "100%",
    height: 220,
    borderRadius: 10,
    backgroundColor: Colors.softBg,
  },
  pdfBadge: {
    backgroundColor: Colors.softBg,
    padding: 14,
    borderRadius: 10,
    alignItems: "center",
  },
  lineTag: { fontSize: 12, fontWeight: "700", color: Colors.deepTeal },
  warning: {
    fontSize: 12,
    color: "#B87A14",
    backgroundColor: "#FEF6E7",
    padding: 8,
    borderRadius: 8,
  },
  detail: { fontSize: 13, color: Colors.textPrimary },
  input: {
    backgroundColor: Colors.softBg,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
  },
  row2: { flexDirection: "row", gap: 8 },
});
