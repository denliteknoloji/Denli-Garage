import { router } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { Icon } from "@/components/icons";
import { Button, Card, Empty, Screen, T, tap } from "@/components/ui";
import { confirm } from "@/lib/confirm";
import { formatTR, monthKey, monthLabel, todayISO } from "@/lib/dates";
import { formatTL } from "@/lib/format";
import { useStore } from "@/lib/store";
import { colors, fonts, radius, space } from "@/theme";

export default function Expenses() {
  const { state, removeExpense } = useStore();
  const { vehicles, expenses } = state;
  const vehicleLabel = (id: string) => {
    const v = vehicles.find((x) => x.id === id);
    return v ? v.plate || `${v.brand} ${v.model}` : "";
  };

  const current = monthKey(todayISO());
  const byMonth = new Map<string, number>();
  for (const e of expenses)
    byMonth.set(
      monthKey(e.date),
      (byMonth.get(monthKey(e.date)) ?? 0) + e.amount,
    );
  const monthTotal = byMonth.get(current) ?? 0;

  // Son 6 ay, eskiden yeniye
  const months: string[] = [];
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push(
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
    );
  }
  const max = Math.max(1, ...months.map((m) => byMonth.get(m) ?? 0));

  const byCategory = new Map<string, number>();
  for (const e of expenses.filter((x) => monthKey(x.date) === current))
    byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + e.amount);
  const cats = [...byCategory.entries()].sort((a, b) => b[1] - a[1]);

  const [query, setQuery] = useState("");
  const [cat, setCat] = useState<string | null>(null);
  const usedCats = [...new Set(expenses.map((e) => e.category))];
  const qn = query.trim().toLocaleLowerCase("tr-TR");
  const sorted = [...expenses]
    .filter(
      (e) =>
        (!cat || e.category === cat) &&
        (!qn ||
          `${e.category} ${e.note} ${vehicleLabel(e.vehicleId)}`
            .toLocaleLowerCase("tr-TR")
            .includes(qn)),
    )
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  const filteredTotal = sorted.reduce((s, e) => s + e.amount, 0);

  return (
    <Screen>
      <View style={styles.header}>
        <T variant="title" style={{ flex: 1 }}>
          Masraflar
        </T>
        {vehicles.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Masraf ekle"
            onPress={() => {
              tap();
              router.push("/masraf/yeni");
            }}
            style={styles.add}
          >
            <Icon name="plus" color={colors.night} />
          </Pressable>
        ) : null}
      </View>

      {vehicles.length === 0 ? (
        <Empty
          title="Önce bir araç ekle"
          text="Masraflar araca bağlı tutulur. Garaj sekmesinden ilk aracını ekle."
        />
      ) : (
        <>
          <Card style={{ gap: space.md }}>
            <T variant="label">{monthLabel(current)}</T>
            <T variant="title">{formatTL(monthTotal)}</T>
            <View style={styles.chart}>
              {months.map((m) => {
                const v = byMonth.get(m) ?? 0;
                return (
                  <View key={m} style={styles.barCol}>
                    <View style={styles.barTrack}>
                      <View
                        style={[
                          styles.bar,
                          {
                            height: `${Math.max(4, (v / max) * 100)}%`,
                            backgroundColor:
                              m === current ? colors.brass : colors.green3,
                          },
                        ]}
                      />
                    </View>
                    <T variant="small" style={{ fontSize: 11 }}>
                      {monthLabel(m).slice(0, 3)}
                    </T>
                  </View>
                );
              })}
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                tap();
                router.push("/istatistik");
              }}
              style={styles.statsLink}
            >
              <Icon name="chart" color={colors.green} size={18} />
              <T variant="h3" color={colors.green} style={{ flex: 1 }}>
                Detaylı istatistik
              </T>
              <Icon name="chevron" color={colors.green} size={18} />
            </Pressable>
            {cats.length > 0 ? (
              <View style={{ gap: 6 }}>
                {cats.map(([c, v]) => (
                  <View key={c} style={styles.catRow}>
                    <T>{c}</T>
                    <T variant="h3">{formatTL(v)}</T>
                  </View>
                ))}
              </View>
            ) : null}
          </Card>

          {expenses.length > 0 ? (
            <View style={{ gap: space.sm }}>
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Masraf ara (not, kategori, plaka)"
                placeholderTextColor="#9AA59F"
                style={styles.search}
                accessibilityLabel="Masraf ara"
                clearButtonMode="while-editing"
              />
              {usedCats.length > 1 ? (
                <View style={styles.filters}>
                  {[null, ...usedCats].map((c) => (
                    <Pressable
                      key={c ?? "hepsi"}
                      accessibilityRole="button"
                      accessibilityState={{ selected: cat === c }}
                      onPress={() => {
                        tap();
                        setCat(c);
                      }}
                      style={[styles.filter, cat === c && styles.filterOn]}
                    >
                      <Text maxFontSizeMultiplier={1.3}
                        style={[
                          styles.filterText,
                          cat === c && { color: colors.cream },
                        ]}
                      >
                        {c ?? "Hepsi"}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
              {qn || cat ? (
                <T variant="small">
                  {sorted.length} kayıt · {formatTL(filteredTotal)}
                </T>
              ) : null}
            </View>
          ) : null}

          {expenses.length > 0 && sorted.length === 0 ? (
            <T color={colors.muted} style={{ textAlign: "center" }}>
              Aramana uyan masraf yok.
            </T>
          ) : sorted.length === 0 ? (
            <Empty
              title="Henüz masraf yok"
              text="Yakıt, bakım, sigorta, vergi… Ne harcadıysan ekle, ay sonunda toplamı gör."
              action={
                <Button
                  title="Masraf ekle"
                  variant="brass"
                  onPress={() => router.push("/masraf/yeni")}
                />
              }
            />
          ) : (
            <Card style={{ paddingVertical: space.sm }}>
              {sorted.map((e, i) => (
                <View
                  key={e.id}
                  style={[styles.item, i > 0 && styles.itemBorder]}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${e.category} masrafını düzenle`}
                    onPress={() =>
                      router.push({
                        pathname: "/masraf/yeni",
                        params: { id: e.id },
                      })
                    }
                    style={styles.itemMain}
                  >
                    <View style={{ flex: 1 }}>
                      <T variant="h3">{e.category}</T>
                      <T variant="small" numberOfLines={1}>
                        {formatTR(e.date)}
                        {vehicles.length > 1
                          ? ` · ${vehicleLabel(e.vehicleId)}`
                          : ""}
                        {e.note ? ` · ${e.note}` : ""}
                      </T>
                    </View>
                    <T variant="h3" style={{ fontFamily: fonts.bold }}>
                      {formatTL(e.amount)}
                    </T>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Masrafı sil"
                    hitSlop={10}
                    onPress={async () => {
                      if (
                        await confirm(
                          "Masraf silinsin mi?",
                          `${e.category} · ${formatTL(e.amount)}`,
                        )
                      )
                        removeExpense(e.id);
                    }}
                  >
                    <Icon name="trash" color={colors.muted} size={19} />
                  </Pressable>
                </View>
              ))}
            </Card>
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    marginTop: space.sm,
  },
  add: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: colors.brass,
    alignItems: "center",
    justifyContent: "center",
  },
  chart: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: space.sm,
    height: 120,
  },
  barCol: { flex: 1, alignItems: "center", gap: 6, height: "100%" },
  barTrack: { flex: 1, width: "100%", justifyContent: "flex-end" },
  bar: { width: "100%", borderRadius: radius.sm },
  statsLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingVertical: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  catRow: { flexDirection: "row", justifyContent: "space-between" },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingVertical: 12,
  },
  itemMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
  },
  search: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.ink,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.md,
    paddingHorizontal: space.lg,
    minHeight: 46,
  },
  filters: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  filter: {
    paddingHorizontal: 12,
    minHeight: 34,
    justifyContent: "center",
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.white,
  },
  filterOn: { backgroundColor: colors.green, borderColor: colors.green },
  filterText: { fontFamily: fonts.semibold, fontSize: 13, color: colors.ink },
  itemBorder: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
});
