// Al-sat: alış ve satış fiyatı, tarihler; kâr canlı hesaplanır.
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Switch, View } from 'react-native';

import { DateField } from '@/components/date-field';
import { Button, Card, Field, Row, Screen, T } from '@/components/ui';
import { todayISO } from '@/lib/dates';
import { formatTL, parseAmount } from '@/lib/format';
import { flipSummary } from '@/lib/insights';
import { useStore } from '@/lib/store';
import { colors, space } from '@/theme';

const money = (n: number | null | undefined) => (n != null ? String(n).replace('.', ',') : '');

export default function Flip() {
  const { vehicleId } = useLocalSearchParams<{ vehicleId: string }>();
  const { state, updateVehicle } = useStore();
  const v = state.vehicles.find((x) => x.id === vehicleId);

  const [purchase, setPurchase] = useState(money(v?.purchasePrice));
  const [purchaseDate, setPurchaseDate] = useState<string | null>(v?.purchaseDate ?? null);
  const [sale, setSale] = useState(money(v?.salePrice));
  const [sold, setSold] = useState(Boolean(v?.soldDate));
  const [soldDate, setSoldDate] = useState<string | null>(v?.soldDate ?? todayISO());

  if (!v) {
    return (
      <Screen edges={[]}>
        <T>Araç bulunamadı.</T>
      </Screen>
    );
  }

  const draft = {
    ...v,
    purchasePrice: parseAmount(purchase),
    purchaseDate,
    salePrice: parseAmount(sale),
    soldDate: sold ? soldDate : null,
  };
  const s = flipSummary(draft, state.expenses);

  const save = () => {
    updateVehicle(v.id, {
      purchasePrice: draft.purchasePrice,
      purchaseDate: draft.purchasePrice != null ? purchaseDate : null,
      salePrice: draft.salePrice,
      soldDate: draft.soldDate,
    });
    router.back();
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={[]}>
        <T variant="small">Aracı ne kadara aldın, ne kadara satıyorsun? Aradaki masrafları biz düşeriz. Bu bilgiler yalnız sende görünür, raporda yer almaz.</T>
        <Field label="Alış fiyatı (₺)" value={purchase} onChangeText={(t) => setPurchase(t.replace(/[^\d.,]/g, ''))} keyboardType="decimal-pad" placeholder="0" />
        <DateField label="Alış tarihi" value={purchaseDate} onChange={setPurchaseDate} hint="Bu tarihten sonraki masraflar kâr hesabına girer" />
        <Field
          label={sold ? 'Satış fiyatı (₺)' : 'Hedef satış fiyatı (₺)'}
          value={sale}
          onChangeText={(t) => setSale(t.replace(/[^\d.,]/g, ''))}
          keyboardType="decimal-pad"
          placeholder="0"
        />
        <View style={styles.switchRow}>
          <T variant="h3" style={{ flex: 1 }}>
            Araç satıldı
          </T>
          <Switch value={sold} onValueChange={setSold} trackColor={{ true: colors.green3, false: colors.line }} />
        </View>
        {sold ? <DateField label="Satış tarihi" value={soldDate} onChange={setSoldDate} /> : null}

        {s ? (
          <Card style={{ gap: 2 }}>
            <Row label="Alış" value={formatTL(s.purchase)} />
            <Row label="Masraflar" value={formatTL(s.costs)} />
            <Row label={s.sold ? 'Satış' : 'Hedef satış'} value={s.sale != null ? formatTL(s.sale) : '—'} />
            <View style={styles.profit}>
              <T variant="h3">{s.sold ? 'Net kâr' : 'Tahmini kâr'}</T>
              <T variant="h2" color={s.profit == null ? colors.muted : s.profit >= 0 ? colors.ok : colors.danger}>
                {s.profit != null ? formatTL(s.profit) : '—'}
              </T>
            </View>
            {s.days != null ? <T variant="small">{s.days} gündür elinde{s.sold ? ' kaldı' : ''}.</T> : null}
          </Card>
        ) : null}

        <Button title="Kaydet" onPress={save} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.xs },
  profit: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: space.md },
});
