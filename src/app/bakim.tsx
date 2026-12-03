// Periyodik bakım planı ekle / düzenle: "her X km veya Y ayda bir".
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';

import { DateField } from '@/components/date-field';
import { Button, Chips, Field, Screen, T } from '@/components/ui';
import { odometerUnit } from '@/lib/catalog';
import { confirm } from '@/lib/confirm';
import { todayISO } from '@/lib/dates';
import { parseIntSafe } from '@/lib/format';
import { useStore } from '@/lib/store';
import { PLAN_PRESETS } from '@/lib/types';
import { colors, space } from '@/theme';

export default function PlanEditor() {
  const { vehicleId, planId } = useLocalSearchParams<{ vehicleId: string; planId?: string }>();
  const { state, addPlan, updatePlan, removePlan } = useStore();
  const v = state.vehicles.find((x) => x.id === vehicleId);
  const plan = state.plans.find((p) => p.id === planId);

  const [title, setTitle] = useState(plan?.title ?? '');
  const [everyKm, setEveryKm] = useState(plan?.everyKm != null ? String(plan.everyKm) : '');
  const [everyMonths, setEveryMonths] = useState(plan?.everyMonths != null ? String(plan.everyMonths) : '');
  const [lastKm, setLastKm] = useState(plan?.lastKm != null ? String(plan.lastKm) : v?.odometer != null ? String(v.odometer) : '');
  const [lastDate, setLastDate] = useState<string | null>(plan?.lastDate ?? todayISO());
  const [tried, setTried] = useState(false);

  if (!v) {
    return (
      <Screen edges={[]}>
        <T>Araç bulunamadı.</T>
      </Screen>
    );
  }

  const unit = odometerUnit(v.type);
  const km = parseIntSafe(everyKm);
  const months = parseIntSafe(everyMonths);
  const errors = {
    title: !title.trim() ? 'Bakımın adını yaz' : null,
    rule: !km && !months ? `${unit} ya da ay aralığından en az birini yaz` : null,
    months: months != null && (months < 1 || months > 120) ? '1 ile 120 ay arası' : null,
  };
  const valid = !Object.values(errors).some(Boolean);

  const save = () => {
    setTried(true);
    if (!valid) return;
    const data = {
      vehicleId: v.id,
      title: title.trim(),
      everyKm: km || null,
      everyMonths: months || null,
      lastKm: parseIntSafe(lastKm),
      lastDate,
    };
    if (plan) updatePlan(plan.id, data);
    else addPlan(data);
    router.back();
  };

  const presetTitles = PLAN_PRESETS.map((p) => p.title);

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={[]}>
        {!plan ? (
          <Chips
            label="Hazır seçenekler"
            options={presetTitles}
            value={presetTitles.includes(title) ? title : null}
            onChange={(t) => {
              const p = PLAN_PRESETS.find((x) => x.title === t)!;
              setTitle(p.title);
              setEveryKm(p.everyKm && v.type !== 'traktor' ? String(p.everyKm) : '');
              setEveryMonths(p.everyMonths ? String(p.everyMonths) : '');
            }}
          />
        ) : null}
        <Field label="Bakım" value={title} onChangeText={setTitle} placeholder="Örn. Yağ ve filtre değişimi" error={tried ? errors.title : null} />
        <View style={{ flexDirection: 'row', gap: space.md }}>
          <View style={{ flex: 1 }}>
            <Field
              label={`Her kaç ${unit}`}
              value={everyKm}
              onChangeText={(t) => setEveryKm(t.replace(/\D/g, ''))}
              keyboardType="number-pad"
              placeholder={v.type === 'traktor' ? '250' : '10000'}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Field
              label="ya da kaç ayda bir"
              value={everyMonths}
              onChangeText={(t) => setEveryMonths(t.replace(/\D/g, ''))}
              keyboardType="number-pad"
              placeholder="12"
              error={errors.months}
            />
          </View>
        </View>
        {tried && errors.rule ? (
          <T variant="small" color={colors.danger}>
            {errors.rule}
          </T>
        ) : (
          <T variant="small">Hangisi önce gelirse onu hatırlatırız.</T>
        )}

        <T variant="h2">En son ne zaman yapıldı?</T>
        <Field
          label={`Yapıldığı ${unit}`}
          value={lastKm}
          onChangeText={(t) => setLastKm(t.replace(/\D/g, ''))}
          keyboardType="number-pad"
          hint="Bilmiyorsan güncel değeri bırak"
        />
        <DateField label="Yapıldığı tarih" value={lastDate} onChange={setLastDate} />

        <Button title={plan ? 'Kaydet' : 'Planı ekle'} onPress={save} />
        {plan ? (
          <Button
            title="Planı sil"
            variant="danger"
            onPress={async () => {
              if (await confirm('Plan silinsin mi?', plan.title)) {
                removePlan(plan.id);
                router.back();
              }
            }}
          />
        ) : null}
      </Screen>
    </KeyboardAvoidingView>
  );
}
