// Plus aboneliği: RevenueCat üzerinden App Store / Google Play satın alma.
// Satın alma sonucu sunucuya RevenueCat webhook'uyla gelir; uygulama sonra /me ile yeniler.
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import Purchases, { PURCHASES_ERROR_CODE, type PurchasesPackage } from 'react-native-purchases';

const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, string | undefined>;
const API_KEY = Platform.select({ ios: extra.revenuecatIosKey, android: extra.revenuecatAndroidKey }) || undefined;

export const purchasesAvailable = !!API_KEY;
export const ENTITLEMENT = 'plus';

let configuredFor: string | null = null;

export async function setupPurchases(userId: string) {
  if (!API_KEY) return;
  if (configuredFor === null) Purchases.configure({ apiKey: API_KEY, appUserID: userId });
  else if (configuredFor !== userId) await Purchases.logIn(userId);
  configuredFor = userId;
}

export async function getPackages(): Promise<PurchasesPackage[]> {
  const offerings = await Purchases.getOfferings();
  return offerings.current?.availablePackages ?? [];
}

/** true: satın alındı, false: kullanıcı vazgeçti */
export async function buy(pkg: PurchasesPackage): Promise<boolean> {
  try {
    const { customerInfo } = await Purchases.purchasePackage(pkg);
    return !!customerInfo.entitlements.active[ENTITLEMENT];
  } catch (e: any) {
    if (e?.userCancelled || e?.code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) return false;
    throw new Error('Satın alma tamamlanamadı. Kartından ücret alınmadıysa tekrar deneyebilirsin.');
  }
}

export async function restore(): Promise<boolean> {
  const info = await Purchases.restorePurchases();
  return !!info.entitlements.active[ENTITLEMENT];
}

export const manageSubscriptionsUrl =
  Platform.OS === 'ios' ? 'https://apps.apple.com/account/subscriptions' : 'https://play.google.com/store/account/subscriptions';
