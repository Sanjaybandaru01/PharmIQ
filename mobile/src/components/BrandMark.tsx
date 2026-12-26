import React from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { Colors } from "@/theme/tokens";

export function BrandMark({ light = false }: { light?: boolean }) {
  return (
    <View style={styles.row}>
      <Svg width={32} height={32} viewBox="0 0 40 40">
        <Defs>
          <LinearGradient id="mGrad" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={Colors.deepTeal} />
            <Stop offset="0.6" stopColor={Colors.primaryGreen} />
            <Stop offset="1" stopColor={Colors.secondaryTeal} />
          </LinearGradient>
        </Defs>
        <Rect x={2} y={2} width={36} height={36} rx={11} fill="url(#mGrad)" />
        <Path
          d="M20 9.5V16.5M20 23.5V30.5M9.5 20H15L17.5 16L21.5 24L24.5 20H30.5"
          stroke="#FFFFFF"
          strokeWidth={2.4}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        <Circle cx={29.5} cy={11.5} r={2.2} fill="#EAF7F2" />
      </Svg>
      <Text style={[styles.word, { color: light ? Colors.white : Colors.deepTeal }]}>
        PHARM<Text style={{ color: light ? "#9CE8D7" : Colors.primaryGreen }}>IQ</Text>
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  word: { fontSize: 20, fontWeight: "800", letterSpacing: -0.5 },
});
