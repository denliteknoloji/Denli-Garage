export type VehicleType = 'otomobil' | 'motosiklet' | 'traktor';
export type Fuel = 'Benzin' | 'Dizel' | 'LPG' | 'Hibrit' | 'Elektrik';
export type Gear = 'Manuel' | 'Otomatik';

export interface Vehicle {
  id: string;
  type: VehicleType;
  brand: string;
  model: string;
  year: number | null;
  fuel: Fuel | null;
  gear: Gear | null;
  plate: string; // "26 ADG 26" biçiminde, traktörde boş olabilir
  odometer: number | null; // km; traktörde motor saati
  color: string;
  nickname: string;
  // Tarihler ISO "YYYY-AA-GG"
  inspectionDate: string | null; // sonraki muayene
  insuranceEnd: string | null; // trafik sigortası bitişi
  cascoEnd: string | null; // kasko bitişi
  createdAt: string;
  // Al-sat (isteğe bağlı)
  purchasePrice?: number | null; // alış fiyatı, TL
  purchaseDate?: string | null; // ISO
  salePrice?: number | null; // satış fiyatı (satıldıysa) ya da hedef fiyat
  soldDate?: string | null; // ISO; doluysa araç satılmış sayılır
}

export const EXPENSE_CATEGORIES = [
  'Yakıt',
  'Bakım',
  'Sigorta',
  'Vergi',
  'Muayene',
  'Lastik',
  'Yıkama',
  'Otopark ve yol',
  'Ceza',
  'Diğer',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export interface Expense {
  id: string;
  vehicleId: string;
  category: ExpenseCategory;
  amount: number; // TL
  date: string; // ISO
  odometer: number | null;
  note: string;
  liters?: number | null; // yakıt masrafında alınan litre (tüketim hesabı için)
}

export const DOC_TYPES = ['Ruhsat', 'Trafik sigortası', 'Kasko', 'Muayene raporu', 'Ehliyet', 'Diğer'] as const;
export type DocType = (typeof DOC_TYPES)[number];

export interface VehicleDoc {
  id: string;
  vehicleId: string;
  type: DocType;
  number: string; // poliçe / belge no (isteğe bağlı)
  endDate: string | null; // ISO
  note: string;
  photoId?: string | null; // sunucudaki belge fotoğrafı
}

/** Km ya da süre bazlı periyodik bakım kuralı: "her 10.000 km veya 12 ayda bir yağ değişimi" */
export interface MaintenancePlan {
  id: string;
  vehicleId: string;
  title: string;
  everyKm: number | null; // traktörde motor saati
  everyMonths: number | null;
  lastKm: number | null; // son yapıldığı km
  lastDate: string | null; // son yapıldığı tarih, ISO
}

export const PLAN_PRESETS: { title: string; everyKm: number | null; everyMonths: number | null }[] = [
  { title: 'Yağ ve filtre değişimi', everyKm: 10000, everyMonths: 12 },
  { title: 'Hava filtresi', everyKm: 20000, everyMonths: 24 },
  { title: 'Polen filtresi', everyKm: 15000, everyMonths: 12 },
  { title: 'Fren balatası kontrolü', everyKm: 20000, everyMonths: null },
  { title: 'Triger seti', everyKm: 90000, everyMonths: 60 },
  { title: 'Lastik rotasyonu', everyKm: 10000, everyMonths: null },
  { title: 'Akü kontrolü', everyKm: null, everyMonths: 12 },
];

export interface AppState {
  version: 1;
  onboarded: boolean;
  vehicles: Vehicle[];
  expenses: Expense[];
  docs: VehicleDoc[];
  plans: MaintenancePlan[];
}

export const FREE_VEHICLE_LIMIT = 1;
