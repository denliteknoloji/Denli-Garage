import { router } from 'expo-router';
import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { confirmDeleteVehicle } from '@/lib/confirm';
import { FREE_VEHICLE_LIMIT, type Vehicle } from '@/lib/types';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Announcements } from '@/components/announcements';
import { Icon, type IconName } from '@/components/icons';
import { SeasonCard } from '@/components/season-card';
import { urgencyColor } from '@/components/reminder-row';
import { Button, T, tap } from '@/components/ui';
import { VehicleArt } from '@/components/vehicle-art';
import { VehicleHero, vehicleName } from '@/components/vehicle-hero';
import { formatTR, monthKey, relativeDays, todayISO } from '@/lib/dates';
import { odometerUnit } from '@/lib/catalog';
import { formatNumber, formatTL } from '@/lib/format';
import { planStatus } from '@/lib/insights';
import { remindersFor, useStore } from '@/lib/store';
import { colors, fonts, radius, space } from '@/theme';

function QuickAction({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.qa, pressed && { backgroundColor: '#E9E5D9' }]}>
      <Icon name={icon} color={colors.green} size={22} />
      <Text maxFontSizeMultiplier={1.3} style={styles.qaText}>{label}</Text>
    </Pressable>
  );
}

export default function Garage() {
  const { state, removeVehicle } = useStore();
  const { vehicles, expenses } = state;
  const { width } = useWindowDimensions();
  const cardW = Math.min(width, 640) - space.lg * 2;
  const { user } = useAuth();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const atLimit = vehicles.length >= FREE_VEHICLE_LIMIT && !user?.plus;

  if (vehicles.length === 0) {
    return (
      <SafeAreaView edges={['top']} style={styles.root}>
        <ScrollView contentContainerStyle={styles.content}>
          <T variant="title" style={{ marginTop: space.sm }}>
            Garaj
          </T>
          <View style={styles.emptyStage}>
            <View style={styles.emptyDoor}>
              {[0, 1, 2, 3, 4].map((i) => (
                <View key={i} style={styles.emptySlat} />
              ))}
            </View>
            <VehicleArt type="otomobil" width={200} body="rgba(244,241,232,.18)" glass="rgba(244,241,232,.08)" tire="rgba(244,241,232,.12)" />
          </View>
          <T variant="h2">Garajın şimdilik boş</T>
          <T color={colors.muted}>Aracını dört kısa adımda ekle. Muayene, sigorta ve masrafları sonra tek dokunuşla eklersin.</T>
          <Button title="İlk aracını ekle" variant="brass" onPress={() => router.push('/arac/yeni')} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  const current = vehicles.find((v) => v.id === selectedId) ?? vehicles[0];

  // Araç çipine uzun bas: aç / düzenle / sil
  const vehicleMenu = (v: Vehicle) => {
    tap();
    const del = async () => {
      if (await confirmDeleteVehicle(vehicleName(v))) {
        removeVehicle(v.id);
        setSelectedId(null);
      }
    };
    if (Platform.OS === 'web') return void del();
    Alert.alert(vehicleName(v), v.plate || undefined, [
      { text: 'Aracı aç', onPress: () => router.push({ pathname: '/arac/[id]', params: { id: v.id } }) },
      { text: 'Düzenle', onPress: () => router.push({ pathname: '/arac/duzenle', params: { id: v.id } }) },
      { text: 'Aracı sil', style: 'destructive', onPress: del },
      { text: 'Vazgeç', style: 'cancel' },
    ]);
  };
  const reminders = remindersFor(current, state.plans);
  const next = reminders[0];
  const rest = reminders.slice(1);
  const missing = !current.inspectionDate || !current.insuranceEnd;
  // Km'si yaklaşan ya da geçen bakım planları (tarih bazlı olanlar zaten hatırlatmalarda)
  const kmDue = state.plans
    .filter((p) => p.vehicleId === current.id)
    .map((p) => ({ p, st: planStatus(p, current.odometer, current.type === 'traktor') }))
    .filter(({ st }) => st.kmLeft != null && st.kmLeft <= (current.type === 'traktor' ? 50 : 1000));

  const thisMonth = monthKey(todayISO());
  const monthTotal = expenses
    .filter((e) => e.vehicleId === current.id && monthKey(e.date) === thisMonth)
    .reduce((s, e) => s + e.amount, 0);

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <T variant="title">Garaj</T>
          <T variant="label">{vehicles.length === 1 ? '1 araç' : `${vehicles.length} araç`}</T>
        </View>

        <Announcements />

        {/* Araç seçici: her araç bir çip; + yeni araç (sınırdaysa Plus) */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginHorizontal: -space.lg }}
          contentContainerStyle={styles.pickerRow}>
          {vehicles.map((v) => {
            const on = v.id === current.id;
            return (
              <Pressable
                key={v.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                onPress={() => {
                  tap();
                  setSelectedId(v.id);
                }}
                onLongPress={() => vehicleMenu(v)}
                delayLongPress={350}
                style={[styles.pick, on && styles.pickOn]}>
                <VehicleArt type={v.type} width={34} body={on ? colors.cream : colors.green} glass={on ? colors.green3 : '#CFE0D6'} tire={on ? colors.night : colors.ink} />
                <View>
                  <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={[styles.pickName, on && { color: colors.cream }]}>
                    {vehicleName(v)}
                  </Text>
                  {v.plate ? <Text maxFontSizeMultiplier={1.3} style={[styles.pickPlate, on && { color: colors.sage }]}>{v.plate}</Text> : null}
                </View>
              </Pressable>
            );
          })}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Araç ekle"
            onPress={() => {
              tap();
              router.push(atLimit ? '/plus' : '/arac/yeni');
            }}
            style={[styles.pick, styles.pickAdd]}>
            <Icon name="plus" color={colors.green} size={18} />
            <Text maxFontSizeMultiplier={1.3} style={styles.pickName}>Araç ekle</Text>
          </Pressable>
        </ScrollView>

        <VehicleHero key={current.id} v={current} width={cardW} />

        <View style={styles.qaRow}>
          <QuickAction icon="fuel" label="Yakıt" onPress={() => router.push({ pathname: '/masraf/yeni', params: { kategori: 'Yakıt', vehicleId: current.id } })} />
          <QuickAction icon="gauge" label="Km" onPress={() => router.push({ pathname: '/km', params: { vehicleId: current.id } })} />
          <QuickAction icon="wrench" label="Bakım" onPress={() => router.push({ pathname: '/masraf/yeni', params: { kategori: 'Bakım', vehicleId: current.id } })} />
          <QuickAction icon="doc" label="Belge" onPress={() => router.push('/belge/yeni')} />
        </View>

        <SeasonCard vehicle={current} />

        {kmDue.map(({ p, st }) => (
          <Pressable
            key={p.id}
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/arac/[id]', params: { id: current.id } })}
            style={[styles.kmDue, st.kmLeft! <= 0 && { borderColor: colors.danger }]}>
            <Icon name="wrench" color={st.kmLeft! <= 0 ? colors.danger : colors.warn} size={20} />
            <Text maxFontSizeMultiplier={1.3} style={styles.kmDueText} numberOfLines={2}>
              {p.title}: {st.kmLeft! > 0 ? `${formatNumber(st.kmLeft!)} ${odometerUnit(current.type)} kaldı` : 'zamanı geldi'}
            </Text>
            <Icon name="chevron" color={colors.muted} size={18} />
          </Pressable>
        ))}

        {next ? (
          <Pressable onPress={() => router.push({ pathname: '/arac/[id]', params: { id: current.id } })} style={styles.next}>
            <View style={[styles.nextBadge, { backgroundColor: urgencyColor(next.days) }]}>
              <Text maxFontSizeMultiplier={1.3} style={styles.nextDays}>{Math.abs(next.days)}</Text>
              <Text maxFontSizeMultiplier={1.3} style={styles.nextUnit}>{next.days < 0 ? 'gün geçti' : 'gün'}</Text>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <T variant="label">Sıradaki</T>
              <T variant="h2">{next.title}</T>
              <T variant="small">{formatTR(next.date)}</T>
            </View>
            <Icon name="chevron" color={colors.muted} size={20} />
          </Pressable>
        ) : null}

        {missing ? (
          <Pressable onPress={() => router.push({ pathname: '/arac/[id]', params: { id: current.id } })} style={styles.prompt}>
            <Icon name="bell" color={colors.brassDeep} size={20} />
            <T style={{ flex: 1 }}>
              {!current.inspectionDate && !current.insuranceEnd
                ? 'Muayene ve sigorta tarihlerini ekle, zamanı gelince hatırlatalım.'
                : !current.inspectionDate
                  ? 'Muayene tarihini ekle, zamanı gelince hatırlatalım.'
                  : 'Sigorta bitiş tarihini ekle, zamanı gelince hatırlatalım.'}
            </T>
            <Icon name="chevron" color={colors.muted} size={18} />
          </Pressable>
        ) : null}

        {rest.length > 0 ? (
          <View>
            <T variant="label" style={{ marginBottom: 4 }}>
              Ardından
            </T>
            {rest.map((r) => (
              <View key={r.key} style={styles.restRow}>
                <View style={[styles.restDot, { backgroundColor: urgencyColor(r.days) }]} />
                <T style={{ flex: 1 }}>{r.title}</T>
                <T variant="small">{formatTR(r.date)}</T>
                <Text maxFontSizeMultiplier={1.3} style={[styles.restDays, { color: urgencyColor(r.days) }]}>{relativeDays(r.days)}</Text>
              </View>
            ))}
          </View>
        ) : null}

        <Pressable onPress={() => router.push('/(tabs)/masraf')} style={styles.month}>
          <View style={{ flex: 1 }}>
            <T variant="label">Bu ay bu araca</T>
            <Text maxFontSizeMultiplier={1.3} style={styles.monthValue}>{formatTL(monthTotal)}</Text>
          </View>
          <Text maxFontSizeMultiplier={1.3} style={styles.link}>Masraflar</Text>
          <Icon name="chevron" color={colors.green} size={18} />
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  kmDue: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.warn,
    backgroundColor: colors.white,
  },
  kmDueText: { flex: 1, fontFamily: fonts.semibold, fontSize: 14, color: colors.ink },
  root: { flex: 1, backgroundColor: colors.paper },
  content: { padding: space.lg, paddingBottom: 130, gap: space.lg },
  header: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: space.sm },
  pickerRow: { gap: space.sm, paddingHorizontal: space.lg },
  pick: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 52,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    backgroundColor: '#EFECE3',
    maxWidth: 230,
  },
  pickOn: { backgroundColor: colors.green },
  pickAdd: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.sage, backgroundColor: 'transparent' },
  pickName: { fontFamily: fonts.semibold, fontSize: 14, color: colors.ink, maxWidth: 160 },
  pickPlate: { fontFamily: fonts.medium, fontSize: 11.5, color: colors.muted, letterSpacing: 0.5 },
  qaRow: { flexDirection: 'row', gap: space.sm },
  qa: {
    flex: 1,
    minHeight: 68,
    borderRadius: radius.md,
    backgroundColor: '#EFECE3',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  qaText: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.ink },
  next: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
  nextBadge: { width: 68, height: 68, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  nextDays: { fontFamily: fonts.bold, fontSize: 26, color: colors.white, letterSpacing: -0.5, lineHeight: 28 },
  nextUnit: { fontFamily: fonts.semibold, fontSize: 10.5, color: 'rgba(255,255,255,.9)' },
  prompt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: '#FBF1D3',
  },
  restRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 46,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  restDot: { width: 8, height: 8, borderRadius: 4 },
  restDays: { fontFamily: fonts.semibold, fontSize: 12.5, minWidth: 82, textAlign: 'right' },
  month: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: space.sm },
  monthValue: { fontFamily: fonts.bold, fontSize: 26, color: colors.ink, letterSpacing: -0.5 },
  link: { fontFamily: fonts.semibold, fontSize: 14, color: colors.green },
  emptyStage: {
    height: 190,
    borderRadius: radius.lg,
    backgroundColor: colors.night,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 18,
    overflow: 'hidden',
  },
  emptyDoor: { position: 'absolute', top: 18, left: 18, right: 18, gap: 10 },
  emptySlat: { height: 16, borderRadius: 4, backgroundColor: 'rgba(244,241,232,.06)' },
});
