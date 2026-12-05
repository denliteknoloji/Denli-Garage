// Masraf ekle: önce tutar, sonra kategori. Tarih varsayılan olarak bugün.
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DateField } from '@/components/date-field';
import { Icon, type IconName } from '@/components/icons';
import { Button, Chips, T, tap } from '@/components/ui';
import { vehicleName } from '@/components/vehicle-hero';
import { ApiError, uploadImage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { pickPhoto } from '@/lib/camera';
import { formatTR, toISO, todayISO } from '@/lib/dates';
import { IS_DEMO } from '@/lib/demo';
import { parseAmount, parseIntSafe } from '@/lib/format';
import { useStore } from '@/lib/store';
import { EXPENSE_CATEGORIES, type ExpenseCategory } from '@/lib/types';
import { colors, fonts, radius, space } from '@/theme';

const CAT_ICON: Record<ExpenseCategory, IconName> = {
  Yakıt: 'fuel',
  Bakım: 'wrench',
  Sigorta: 'shield',
  Vergi: 'doc',
  Muayene: 'check',
  Lastik: 'gauge',
  Yıkama: 'star',
  'Otopark ve yol': 'home',
  Ceza: 'bell',
  Diğer: 'wallet',
};

function yesterdayISO(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return toISO(d);
}

export default function NewExpense() {
  const params = useLocalSearchParams<{ vehicleId?: string; kategori?: string; okut?: string; id?: string }>();
  const { user } = useAuth();
  const { state, addExpense, updateExpense, updateVehicle } = useStore();
  const { vehicles } = state;
  const editing = state.expenses.find((e) => e.id === params.id) ?? null; // düzenleme modu
  const num = (n: number | null | undefined) => (n != null ? String(n).replace('.', ',') : '');

  const initialCat = editing?.category ?? EXPENSE_CATEGORIES.find((c) => c === params.kategori) ?? null;
  const [vehicleId, setVehicleId] = useState(editing?.vehicleId ?? params.vehicleId ?? vehicles[0]?.id ?? '');
  const [category, setCategory] = useState<ExpenseCategory | null>(initialCat);
  const [amount, setAmount] = useState(num(editing?.amount));
  const [dateMode, setDateMode] = useState<'bugun' | 'dun' | 'diger'>(editing ? 'diger' : 'bugun');
  const [otherDate, setOtherDate] = useState<string | null>(editing?.date ?? null);
  const [odo, setOdo] = useState(editing?.odometer != null ? String(editing.odometer) : '');
  const [note, setNote] = useState(editing?.note ?? '');
  const [liters, setLiters] = useState(num(editing?.liters));
  const [more, setMore] = useState(Boolean(editing && (editing.note || editing.odometer != null || editing.liters)));
  const [tried, setTried] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanned, setScanned] = useState<string | null>(null);

  // Fiş okut (Plus): fotoğraf sunucuda okunur, tutar/tarih/kategori/not doldurulur; kullanıcı kontrol edip kaydeder.
  const scan = async () => {
    tap();
    if (!user?.plus) return router.push('/plus');
    const picked = await pickPhoto('Fişi okut');
    if (!picked) return;
    setScanning(true);
    try {
      const r = await uploadImage<{ amount: number | null; date: string | null; liters: number | null; category: string; merchant: string | null }>(
        '/receipts/scan',
        picked.uri,
        picked.mime,
      );
      if (r.amount) setAmount(String(r.amount).replace('.', ','));
      const cat = EXPENSE_CATEGORIES.find((c) => c === r.category);
      if (cat && cat !== 'Diğer') setCategory(cat);
      if (r.date && r.date !== todayISO()) {
        setDateMode('diger');
        setOtherDate(r.date);
      }
      if (r.liters) setLiters(String(r.liters).replace('.', ','));
      const noteText = r.merchant ?? '';
      if (noteText) {
        setNote(noteText);
        setMore(true);
      }
      setScanned(
        [r.amount ? `₺${String(r.amount).replace('.', ',')}` : null, r.date ? formatTR(r.date) : null, cat && cat !== 'Diğer' ? cat : null]
          .filter(Boolean)
          .join(' · ') || 'Fiş okundu',
      );
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : 'Fiş okunamadı.';
      Alert.alert('Fiş okunamadı', msg);
    } finally {
      setScanning(false);
    }
  };

  const autoScan = useRef(params.okut === '1');
  useEffect(() => {
    if (autoScan.current) {
      autoScan.current = false;
      scan();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (vehicles.length === 0) {
    return (
      <SafeAreaView style={styles.root}>
        <T>Masraf eklemek için önce bir araç ekle.</T>
      </SafeAreaView>
    );
  }

  const amountNum = parseAmount(amount);
  const date = dateMode === 'bugun' ? todayISO() : dateMode === 'dun' ? yesterdayISO() : otherDate;
  const valid = Boolean(vehicleId && category && amountNum && amountNum > 0 && date);
  const labels = vehicles.map((v) => v.plate || vehicleName(v));

  const save = () => {
    setTried(true);
    if (!valid || !category || !amountNum || !date) return;
    const odometer = parseIntSafe(odo);
    const lt = category === 'Yakıt' ? parseAmount(liters) : null;
    const data = { vehicleId, category, amount: amountNum, date, odometer, note: note.trim(), liters: lt || null };
    if (editing) updateExpense(editing.id, data);
    else addExpense(data);
    // Girilen km araçtakinden yüksekse aracın kilometresini de güncelle
    const v = vehicles.find((x) => x.id === vehicleId);
    if (v && odometer != null && (v.odometer == null || odometer > v.odometer)) updateVehicle(v.id, { odometer });
    router.back();
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <SafeAreaView edges={['bottom']} style={styles.root}>
        <Stack.Screen options={{ title: editing ? 'Masrafı düzenle' : 'Masraf ekle' }} />
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {!IS_DEMO && !editing ? (
            <Pressable accessibilityRole="button" onPress={scan} disabled={scanning} style={[styles.scan, scanned && styles.scanDone]}>
              {scanning ? <ActivityIndicator color={colors.brass} /> : <Icon name={scanned ? 'check' : 'receipt'} color={colors.brass} size={22} />}
              <View style={{ flex: 1 }}>
                <Text maxFontSizeMultiplier={1.3} style={styles.scanTitle}>{scanning ? 'Fiş okunuyor…' : scanned ? 'Fiş okundu, kontrol et' : 'Fişi okut'}</Text>
                <Text maxFontSizeMultiplier={1.3} style={styles.scanText}>{scanned ?? 'Fotoğrafını çek, tutar ve tarih kendiliğinden dolsun'}</Text>
              </View>
              {!user?.plus ? <Text maxFontSizeMultiplier={1.3} style={styles.plusBadge}>PLUS</Text> : null}
            </Pressable>
          ) : null}

          <View style={styles.amountBox}>
            <Text maxFontSizeMultiplier={1.3} style={styles.currency}>₺</Text>
            <TextInput
              value={amount}
              onChangeText={(t) => setAmount(t.replace(/[^\d.,]/g, ''))}
              keyboardType="decimal-pad"
              placeholder="0"
              placeholderTextColor="#B9C2BC"
              autoFocus={params.okut !== '1' && !editing}
              style={styles.amount}
              accessibilityLabel="Tutar"
            />
          </View>
          {tried && !amountNum ? (
            <T variant="small" color={colors.danger} style={{ textAlign: 'center' }}>
              Tutarı yaz
            </T>
          ) : null}

          {vehicles.length > 1 ? (
            <Chips
              label="Araç"
              options={labels}
              value={labels[vehicles.findIndex((v) => v.id === vehicleId)] ?? null}
              onChange={(l) => setVehicleId(vehicles[labels.indexOf(l)]?.id ?? vehicleId)}
            />
          ) : null}

          <View style={{ gap: 8 }}>
            <T variant="label">Ne için?</T>
            <View style={styles.cats}>
              {EXPENSE_CATEGORIES.map((c) => {
                const on = c === category;
                return (
                  <Pressable
                    key={c}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    onPress={() => {
                      tap();
                      setCategory(c);
                      if (c === 'Yakıt') setMore(true);
                    }}
                    style={[styles.cat, on && styles.catOn]}>
                    <Icon name={CAT_ICON[c]} color={on ? colors.brass : colors.green} size={22} />
                    <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={[styles.catText, on && { color: colors.cream }]}>
                      {c}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {tried && !category ? (
              <T variant="small" color={colors.danger}>
                Bir kategori seç
              </T>
            ) : null}
          </View>

          <View style={{ gap: 8 }}>
            <T variant="label">Ne zaman?</T>
            <View style={styles.dateRow}>
              {(
                [
                  ['bugun', 'Bugün'],
                  ['dun', 'Dün'],
                  ['diger', 'Başka gün'],
                ] as const
              ).map(([k, l]) => (
                <Pressable
                  key={k}
                  accessibilityRole="button"
                  onPress={() => {
                    tap();
                    setDateMode(k);
                  }}
                  style={[styles.dateChip, dateMode === k && styles.catOn]}>
                  <Text maxFontSizeMultiplier={1.3} style={[styles.dateText, dateMode === k && { color: colors.cream }]}>{l}</Text>
                </Pressable>
              ))}
            </View>
            {dateMode === 'diger' ? <DateField label="Tarih" value={otherDate} onChange={setOtherDate} /> : null}
          </View>

          {more ? (
            <View style={{ gap: space.md }}>
              <TextInput
                value={note}
                onChangeText={setNote}
                placeholder="Not (örn. Opet, depo full)"
                placeholderTextColor="#9AA59F"
                style={styles.input}
              />
              <TextInput
                value={odo}
                onChangeText={(t) => setOdo(t.replace(/\D/g, ''))}
                keyboardType="number-pad"
                placeholder={category === 'Yakıt' ? 'Kilometre (tüketim hesabı için)' : 'Kilometre (isteğe bağlı)'}
                placeholderTextColor="#9AA59F"
                style={styles.input}
              />
              {category === 'Yakıt' ? (
                <>
                  <TextInput
                    value={liters}
                    onChangeText={(t) => setLiters(t.replace(/[^\d.,]/g, ''))}
                    keyboardType="decimal-pad"
                    placeholder="Litre (örn. 38,5)"
                    placeholderTextColor="#9AA59F"
                    style={styles.input}
                    accessibilityLabel="Litre"
                  />
                  <T variant="small">Depoyu her doldurduğunda km ve litreyi yaz; ortalama tüketimini (L/100 km) hesaplayalım.</T>
                </>
              ) : null}
            </View>
          ) : (
            <Pressable onPress={() => setMore(true)} style={styles.more}>
              <Icon name="plus" color={colors.green} size={18} />
              <Text maxFontSizeMultiplier={1.3} style={styles.moreText}>Not veya kilometre ekle</Text>
            </Pressable>
          )}
        </ScrollView>
        <View style={styles.footer}>
          <Button title="Kaydet" onPress={save} />
        </View>
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.paper },
  body: { padding: space.lg, gap: space.lg, paddingBottom: space.xxl },
  amountBox: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: space.md },
  currency: { fontFamily: fonts.bold, fontSize: 34, color: colors.muted },
  amount: { minWidth: 120, maxWidth: '85%', fontFamily: fonts.bold, fontSize: 52, color: colors.ink, letterSpacing: -1, textAlign: 'center', outlineWidth: 0 },
  cats: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  cat: {
    width: '31.5%',
    minHeight: 74,
    borderRadius: radius.md,
    backgroundColor: '#EFECE3',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 4,
  },
  catOn: { backgroundColor: colors.green },
  catText: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.ink },
  dateRow: { flexDirection: 'row', gap: space.sm },
  dateChip: {
    flex: 1,
    minHeight: 46,
    borderRadius: radius.pill,
    backgroundColor: '#EFECE3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateText: { fontFamily: fonts.semibold, fontSize: 14, color: colors.ink },
  input: {
    minHeight: 52,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.white,
    paddingHorizontal: space.lg,
    fontFamily: fonts.medium,
    fontSize: 16,
    color: colors.ink,
  },
  more: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  moreText: { fontFamily: fonts.semibold, fontSize: 14.5, color: colors.green },
  scan: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.green,
  },
  scanDone: { backgroundColor: colors.green2 },
  scanTitle: { fontFamily: fonts.semibold, fontSize: 15.5, color: colors.cream },
  scanText: { fontFamily: fonts.regular, fontSize: 13, color: colors.sage },
  plusBadge: {
    fontFamily: fonts.bold,
    fontSize: 11,
    color: colors.night,
    backgroundColor: colors.brass,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 99,
    overflow: 'hidden',
  },
  footer: { padding: space.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
});
