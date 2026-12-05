import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Alert, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { DateField } from '@/components/date-field';
import { Icon } from '@/components/icons';
import { ReminderRow } from '@/components/reminder-row';
import { Button, Row, Screen, T, tap } from '@/components/ui';
import { vehicleName, VehicleHero } from '@/components/vehicle-hero';
import { odometerUnit, TYPE_LABEL } from '@/lib/catalog';
import { useAuth } from '@/lib/auth';
import { confirm, confirmDeleteVehicle } from '@/lib/confirm';
import { formatTR, relativeDays, todayISO } from '@/lib/dates';
import { IS_DEMO } from '@/lib/demo';
import { formatNumber, formatTL } from '@/lib/format';
import { flipSummary, planStatus, type PlanStatus } from '@/lib/insights';
import { shareReport } from '@/lib/report';
import { remindersFor, useStore } from '@/lib/store';
import { colors, fonts, radius, space } from '@/theme';

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.sectionHead}>
        <T variant="h2">{title}</T>
        {action}
      </View>
      {children}
    </View>
  );
}

const LEVEL_COLOR: Record<PlanStatus['level'], string> = { ok: colors.ok, soon: colors.warn, due: colors.danger, unknown: colors.line };

function planText(st: PlanStatus, unit: string): string {
  const parts: string[] = [];
  if (st.kmLeft != null) parts.push(st.kmLeft > 0 ? `${formatNumber(st.kmLeft)} ${unit} kaldı` : `${formatNumber(-st.kmLeft)} ${unit} geçti`);
  if (st.daysLeft != null) parts.push(relativeDays(st.daysLeft));
  return parts.join(' · ') || 'Son yapıldığı km/tarih girilmedi';
}

export default function VehicleDetail() {
  const { id, yeni } = useLocalSearchParams<{ id: string; yeni?: string }>();
  const { state, updateVehicle, updatePlan, removeVehicle } = useStore();
  const { user } = useAuth();
  const { width } = useWindowDimensions();
  const v = state.vehicles.find((x) => x.id === id);

  if (!v) {
    return (
      <Screen edges={[]}>
        <T>Araç bulunamadı.</T>
        <Button title="Garaja dön" onPress={() => router.replace('/(tabs)')} />
      </Screen>
    );
  }

  const reminders = remindersFor(v, state.plans);
  const plans = state.plans.filter((p) => p.vehicleId === v.id).map((p) => ({ p, st: planStatus(p, v.odometer, v.type === 'traktor') }));
  const flip = flipSummary(v, state.expenses);

  const report = () => {
    if (!IS_DEMO && !user?.plus) {
      router.push('/plus');
      return;
    }
    const run = (withPrices: boolean) =>
      shareReport(v, state, withPrices).catch(() => Alert.alert('Rapor oluşturulamadı', 'Biraz sonra tekrar dene.'));
    if (Platform.OS === 'web') return void run(false);
    Alert.alert('Araç geçmişi raporu', 'Alıcıya göstereceksen tutarları gizlemeni öneririz.', [
      { text: 'Tutarlar gizli', onPress: () => run(false) },
      { text: 'Tüm masraflarla', onPress: () => run(true) },
      { text: 'Vazgeç', style: 'cancel' },
    ]);
  };
  const expenses = state.expenses.filter((e) => e.vehicleId === v.id).sort((a, b) => (a.date < b.date ? 1 : -1));
  const total = expenses.reduce((s, e) => s + e.amount, 0);
  const unit = odometerUnit(v.type);
  const missingDates = [
    !v.inspectionDate && { key: 'inspectionDate' as const, label: 'Sonraki muayene tarihi' },
    !v.insuranceEnd && { key: 'insuranceEnd' as const, label: 'Trafik sigortası bitişi' },
    !v.cascoEnd && { key: 'cascoEnd' as const, label: 'Kasko bitişi (varsa)' },
  ].filter(Boolean) as { key: 'inspectionDate' | 'insuranceEnd' | 'cascoEnd'; label: string }[];

  return (
    <Screen edges={[]}>
      <Stack.Screen
        options={{
          title: '',
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Aracı düzenle"
              hitSlop={10}
              onPress={() => {
                tap();
                router.push({ pathname: '/arac/duzenle', params: { id: v.id } });
              }}
              style={styles.headerBtn}>
              <Icon name="edit" color={colors.green} size={20} />
              <Text maxFontSizeMultiplier={1.3} style={styles.headerBtnText}>Düzenle</Text>
            </Pressable>
          ),
        }}
      />

      {yeni ? (
        <View style={styles.added}>
          <Icon name="check" color={colors.ok} size={20} />
          <T style={{ flex: 1 }}>{vehicleName(v)} garaja eklendi.</T>
        </View>
      ) : null}

      <VehicleHero v={v} width={Math.min(width, 640) - space.lg * 2} pressable={false} />

      <View style={styles.qaRow}>
        <Button
          title="Km"
          variant="ghost"
          style={{ flex: 1 }}
          icon={<Icon name="gauge" color={colors.green} size={18} />}
          onPress={() => router.push({ pathname: '/km', params: { vehicleId: v.id } })}
        />
        <Button
          title="Masraf"
          variant="ghost"
          style={{ flex: 1 }}
          icon={<Icon name="plus" color={colors.green} size={18} />}
          onPress={() => router.push({ pathname: '/masraf/yeni', params: { vehicleId: v.id } })}
        />
      </View>
      <View style={styles.qaRow}>
        <Button
          title="Analiz"
          variant="ghost"
          style={{ flex: 1 }}
          icon={<Icon name="chart" color={colors.green} size={18} />}
          onPress={() => router.push({ pathname: '/istatistik', params: { vehicleId: v.id } })}
        />
        <Button
          title="Rapor"
          variant="ghost"
          style={{ flex: 1 }}
          icon={<Icon name="share" color={colors.green} size={18} />}
          onPress={report}
        />
      </View>

      {missingDates.length > 0 ? (
        <View style={styles.complete}>
          <View style={{ gap: 2 }}>
            <T variant="h2">Tamamla</T>
            <T variant="small">Tarihi seç; zamanı yaklaşınca Garaj ekranında uyaralım.</T>
          </View>
          {missingDates.map((m) => (
            <DateField key={m.key} label={m.label} value={null} onChange={(d) => updateVehicle(v.id, { [m.key]: d })} />
          ))}
        </View>
      ) : null}

      {reminders.length > 0 ? (
        <Section title="Hatırlatmalar">
          {reminders.map((r) => (
            <ReminderRow key={r.key} title={r.title} date={r.date} days={r.days} />
          ))}
          <T variant="small">{"MTV her yıl Ocak ve Temmuz ayı sonuna kadar iki taksitte ödenir. Tarihleri Düzenle'den değiştirebilirsin."}</T>
        </Section>
      ) : null}

      <Section
        title="Bakım planı"
        action={
          <Pressable
            accessibilityRole="button"
            hitSlop={10}
            onPress={() => router.push({ pathname: '/bakim', params: { vehicleId: v.id } })}
            style={styles.headerBtn}>
            <Icon name="plus" color={colors.green} size={18} />
            <Text maxFontSizeMultiplier={1.3} style={styles.headerBtnText}>Ekle</Text>
          </Pressable>
        }>
        {plans.length === 0 ? (
          <T color={colors.muted}>Yağ, filtre, triger… Her X {unit} ya da Y ayda bir yapılacakları ekle, zamanı gelince hatırlatalım.</T>
        ) : (
          plans.map(({ p, st }) => (
            <View key={p.id} style={styles.plan}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${p.title} planını düzenle`}
                onPress={() => router.push({ pathname: '/bakim', params: { vehicleId: v.id, planId: p.id } })}
                style={styles.planMain}>
                <View style={[styles.planDot, { backgroundColor: LEVEL_COLOR[st.level] }]} />
                <View style={{ flex: 1, gap: 2 }}>
                  <T variant="h3">{p.title}</T>
                  <T variant="small">{planText(st, unit)}</T>
                </View>
              </Pressable>
              {st.level === 'due' || st.level === 'soon' ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${p.title} yapıldı`}
                  hitSlop={8}
                  onPress={async () => {
                    if (await confirm('Bakım yapıldı mı?', `${p.title} bugün ve ${v.odometer != null ? `${formatNumber(v.odometer)} ${unit}` : 'güncel km'} ile kaydedilecek.`)) {
                      updatePlan(p.id, { lastKm: v.odometer, lastDate: todayISO() });
                    }
                  }}
                  style={styles.doneBtn}>
                  <Text maxFontSizeMultiplier={1.3} style={styles.doneText}>Yapıldı</Text>
                </Pressable>
              ) : (
                <Icon name="chevron" color={colors.muted} size={18} />
              )}
            </View>
          ))
        )}
      </Section>

      <Section
        title="Al-sat"
        action={
          <Pressable
            accessibilityRole="button"
            hitSlop={10}
            onPress={() => router.push({ pathname: '/alsat', params: { vehicleId: v.id } })}
            style={styles.headerBtn}>
            <Icon name={flip ? 'edit' : 'plus'} color={colors.green} size={18} />
            <Text maxFontSizeMultiplier={1.3} style={styles.headerBtnText}>{flip ? 'Düzenle' : 'Ekle'}</Text>
          </Pressable>
        }>
        {flip ? (
          <View style={styles.flip}>
            <View style={{ flex: 1, gap: 2 }}>
              <T variant="label">{flip.sold ? 'Net kâr' : flip.sale != null ? 'Tahmini kâr' : 'Toplam maliyet'}</T>
              <T variant="h2" color={flip.profit == null ? colors.ink : flip.profit >= 0 ? colors.ok : colors.danger}>
                {formatTL(flip.profit ?? flip.purchase + flip.costs)}
              </T>
              <T variant="small">
                Alış {formatTL(flip.purchase)} · Masraf {formatTL(flip.costs)}
                {flip.days != null ? ` · ${flip.days} gün` : ''}
              </T>
            </View>
            {flip.sold ? <Text maxFontSizeMultiplier={1.3} style={styles.soldBadge}>SATILDI</Text> : null}
          </View>
        ) : (
          <T color={colors.muted}>Alış ve satış fiyatını gir; masrafları düşüp kârını hesaplayalım.</T>
        )}
      </Section>

      <Section
        title="Masraflar"
        action={<Text maxFontSizeMultiplier={1.3} style={styles.total}>{formatTL(total)}</Text>}>
        {expenses.length === 0 ? (
          <T color={colors.muted}>Henüz masraf yok. Yakıt ve bakımı ekledikçe burada görünür.</T>
        ) : (
          expenses.slice(0, 5).map((e) => (
            <Row key={e.id} label={`${e.category} · ${formatTR(e.date)}`} value={formatTL(e.amount)} />
          ))
        )}
      </Section>

      <Section title="Bilgiler">
        <View>
          <Row label="Tür" value={TYPE_LABEL[v.type]} />
          <Row label="Marka ve model" value={`${v.brand} ${v.model}`} />
          {v.year ? <Row label="Model yılı" value={String(v.year)} /> : null}
          {v.fuel ? <Row label="Yakıt" value={v.fuel} /> : null}
          {v.gear ? <Row label="Vites" value={v.gear} /> : null}
          {v.plate ? <Row label="Plaka" value={v.plate} /> : null}
          <Row label={v.type === 'traktor' ? 'Motor saati' : 'Kilometre'} value={v.odometer != null ? `${formatNumber(v.odometer)} ${unit}` : 'Girilmedi'} />
        </View>
      </Section>

      <Pressable
        accessibilityRole="button"
        hitSlop={8}
        onPress={async () => {
          if (await confirmDeleteVehicle(vehicleName(v))) {
            removeVehicle(v.id);
            router.replace('/(tabs)');
          }
        }}
        style={styles.deleteLink}>
        <Icon name="trash" color={colors.muted} size={16} />
        <Text maxFontSizeMultiplier={1.3} style={styles.deleteText}>Aracı garajdan sil</Text>
      </Pressable>
    </Screen>
  );
}

const styles = StyleSheet.create({
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 6, minHeight: 40 },
  headerBtnText: { fontFamily: fonts.semibold, fontSize: 15, color: colors.green },
  added: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: '#E3F1E8',
  },
  qaRow: { flexDirection: 'row', gap: space.sm },
  complete: { gap: space.md, padding: space.lg, borderRadius: radius.lg, backgroundColor: '#FBF1D3' },
  total: { fontFamily: fonts.bold, fontSize: 17, color: colors.ink },
  deleteLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: space.md },
  deleteText: { fontFamily: fonts.medium, fontSize: 14, color: colors.muted, textDecorationLine: 'underline' },
  plan: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  planMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md },
  planDot: { width: 10, height: 10, borderRadius: 5 },
  doneBtn: { paddingHorizontal: 12, minHeight: 34, justifyContent: 'center', borderRadius: radius.pill, backgroundColor: colors.green },
  doneText: { fontFamily: fonts.semibold, fontSize: 13, color: colors.cream },
  flip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.md,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  soldBadge: { fontFamily: fonts.bold, fontSize: 11, letterSpacing: 0.6, color: colors.night, backgroundColor: colors.brass, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, overflow: 'hidden' },
});
