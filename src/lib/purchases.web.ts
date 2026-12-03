// Web deneme sürümünde satın alma yok.
export const purchasesAvailable = false;
export const ENTITLEMENT = 'plus';
export async function setupPurchases(_userId: string) {}
export async function getPackages(): Promise<any[]> {
  return [];
}
export async function buy(_pkg: unknown): Promise<boolean> {
  return false;
}
export async function restore(): Promise<boolean> {
  return false;
}
export const manageSubscriptionsUrl = '';
