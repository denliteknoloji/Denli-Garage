// Plus satın alma: App Store / Google Play hesapları ve RevenueCat kurulunca react-native-purchases ile bağlanacak.
// shortcut: şimdilik satın alma kapalı (Plus admin panelden verilir); mağaza hesapları açılınca SDK geri eklenir.
export type PurchasesPackage = {
  identifier: string;
  packageType: 'MONTHLY' | 'ANNUAL' | string;
  product: { title: string; priceString: string };
};

export const purchasesAvailable = false;
export const ENTITLEMENT = 'plus';

export async function setupPurchases(_userId: string) {}

export async function getPackages(): Promise<PurchasesPackage[]> {
  return [];
}

export async function buy(_pkg: PurchasesPackage): Promise<boolean> {
  return false;
}

export async function restore(): Promise<boolean> {
  return false;
}

export const manageSubscriptionsUrl = 'https://apps.apple.com/account/subscriptions';
