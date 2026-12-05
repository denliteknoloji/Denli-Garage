// Masraf istatistikleri: 12 aylık grafik, kategori dağılımı, km başına maliyet, yakıt tüketimi.
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Card, Empty, Screen, T, tap } from '@/components/ui';
import { vehicleName } from '@/components/vehicle-hero';
import { odometerUnit } from '@/lib/catalog';
import { monthKey, monthLabel, todayISO } from '@/lib/dates';
import { formatTL } from '@/lib/format';
import { categoryTotals, costPerKm, fuelConsumption, monthlyTotals } from '@/lib/insights';
import { useStore } from '@/lib/store';
import { colors, fonts, radius, space } from '@/theme';

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <View style={styles.tile}>
      <T variant="label">{label}</T>
      <Text maxFontSizeMultiplier={1.3} style={styles.tileValue} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      {hint ? <T variant="small">{hint}</T> : null}
    </View>
  );
}

export default function Stats() {
  const params = useLocalSearchParams<{ vehicleId?: string }>();
  const { state } = useStore();
  const [vehicleId, setVehicleId] = useState<string | null>(params.vehicleId ?? null);

  const vehicle = state.vehicles.find((v) => v.id === vehicleId) ?? null;
  const expenses = vehicle ? state.expenses.filter((e) => e.vehicleId === vehicle.id) : state.expenses;

  if (state.expenses.length === 0) {
    return (
      <Screen edges={[]}>
        <Empty title="Henüz veri yok" text="Masraf ekledikçe aylık grafik, kategori dağılımı ve km başına maliyet burada görünür." />
      </Screen>
    );
  }

  const months = monthlyTotals(expenses, 12);
  const max = Math.max(0, ...months.map((m) => m.total));
  const current = monthKey(todayISO());
  const total = expenses.reduce((s, e) => s + e.amount, 0);
  const active = months.filter((m) => m.total > 0);
  const avg = active.length ? active.reduce((s, m) => s + m.total, 0) / active.length : 0;
  const yearTotal = months.reduce((s, m) => s + m.total, 0);
  const cats = categoryTotals(expenses);
  const perKm = vehicle ? costPerKm(expenses, vehicle.odometer) : null;
  const l100 = vehicle ? fuelConsumption(expenses) : null;
  const unit = vehicle ? odometerUnit(vehicle.type) : 'km';

  return (
    <Screen edges={[]}>
      {state.vehicles.length > 1 ? (
        <View style={styles.filter}>
          {[null, ...state.vehicles.map((v) => v.id)].map((id) => {
            const on = id === vehicleId;
            const v = state.vehicles.find((x) => x.id === id);
            return (
              <Pressable
                key={id ?? 'all'}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => {
                  tap();
                  setVehicleId(id);
                }}
                style={[styles.chip, on && styles.chipOn]}>
                <Text maxFontSizeMultiplier={1.3} style={[styles.chipText, on && { color: colors.cream }]} numberOfLines={1}>
                  {v ? v.plate || vehicleName(v) : 'Tüm araçlar'}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      <View style={styles.tiles}>
        <Tile label="Son 12 ay" value={formatTL(yearTotal)} />
        <Tile label="Aylık ortalama" value={formatTL(Math.round(avg))} hint={active.length ? `${active.length} ayın ortalaması` : undefined} />
        {vehicle ? (
          <>
            <Tile
              label={`${unit} başına`}
              value={perKm != null ? formatTL(Math.round(perKm * 100) / 100) : '—'}
              hint={perKm == null ? 'Masraflara km yazdıkça hesaplanır' : undefined}
            />
            <Tile
              label="Ortalama tüketim"
              value={l100 != null ? `${l100.toFixed(1).replace('.', ',')} L` : '—'}
              hint={l100 != null ? '100 km başına' : 'Yakıt alırken km ve litre yaz'}
            />
          </>
        ) : (
          <Tile label="Tüm zamanlar" value={formatTL(total)} hint={`${expenses.length} kayıt`} />
        )}
      </View>

      <Card style={{ gap: space.md }}>
        <T variant="h2">Aylara göre</T>
        <View style={styles.chart}>
          {months.map((m, i) => (
            <View key={m.key} style={styles.barCol} accessible accessibilityLabel={`${monthLabel(m.key)}: ${formatTL(m.total)}`}>
              <View style={styles.barTrack}>
                <View
                  style={[
                    styles.bar,
                    {
                      height: `${m.total && max ? Math.max(4, (m.total / max) * 100) : 2}%`,
                      backgroundColor: m.key === current ? colors.brass : colors.green3,
                    },
                  ]}
                />
              </View>
              <View style={styles.barLabelBox}>
                <Text maxFontSizeMultiplier={1.1} style={styles.barLabel}>{(months.length - 1 - i) % 2 === 0 ? monthLabel(m.key).slice(0, 3) : ' '}</Text>
              </View>
            </View>
          ))}
        </View>
        <T variant="small">En yüksek ay: {formatTL(max)}</T>
      </Card>

      {cats.length > 0 ? (
        <Card style={{ gap: space.md }}>
          <T variant="h2">Nereye gidiyor?</T>
          {cats.map((c) => (
            <View key={c.category} style={{ gap: 6 }}>
              <View style={styles.catHead}>
                <T>{c.category}</T>
                <T variant="h3">
                  {formatTL(c.total)} <T variant="small">%{Math.round(c.share * 100)}</T>
                </T>
              </View>
              <View style={styles.shareTrack}>
                <View style={[styles.shareBar, { width: `${Math.max(2, c.share * 100)}%` }]} />
              </View>
            </View>
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  filter: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: {
    paddingHorizontal: 14,
    minHeight: 38,
    justifyContent: 'center',
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.white,
  },
  chipOn: { backgroundColor: colors.green, borderColor: colors.green },
  chipText: { fontFamily: fonts.semibold, fontSize: 14, color: colors.ink, maxWidth: 160 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tile: {
    flexGrow: 1,
    flexBasis: '45%',
    gap: 4,
    padding: space.lg,
    borderRadius: radius.md,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  tileValue: { fontFamily: fonts.bold, fontSize: 22, color: colors.ink, letterSpacing: -0.4 },
  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: 140 },
  barCol: { flex: 1, alignItems: 'center', gap: 6, height: '100%' },
  barTrack: { flex: 1, width: '100%', justifyContent: 'flex-end' },
  bar: { width: '100%', borderRadius: 6 },
  barLabelBox: { width: 30, alignItems: 'center' },
  barLabel: { fontFamily: fonts.medium, fontSize: 10, color: colors.muted },
  catHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  shareTrack: { height: 8, borderRadius: 4, backgroundColor: colors.cream, overflow: 'hidden' },
  shareBar: { height: '100%', borderRadius: 4, backgroundColor: colors.green3 },
});
