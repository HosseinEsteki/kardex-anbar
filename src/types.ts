export interface Vendor {
  id: string;
  name: string;
  shortName: string;
  city: string;
  division: string;
  code: string;
  itemCount: number;
  totalStockUnits: number;
}

export interface WasteItem {
  productCode: string;
  barcode: string;
  name: string;
  category: string;
  brand: string;
  unit: string;
  totalStock: number;
  vendorId: string;
  vendorName: string;
  shelfZone: string;
}

export interface WasteBasketResponse {
  vendor: Vendor;
  date: string;
  syncedAt: string;
  source: 'internal' | 'external';
  items: WasteItem[];
}

export interface ItemDraftEntry {
  damaged: string;
  undamaged: string;
  updatedAt: number;
}

export type DraftMap = Record<string, ItemDraftEntry>;

export interface DispatchLineItem {
  productCode: string;
  name: string;
  category: string;
  unit: string;
  totalStockBefore: number;
  damaged: number;
  undamaged: number;
  totalSent: number;
}

export interface DispatchRecord {
  id: string;
  trackingCode: string;
  vendorId: string;
  vendorName: string;
  submittedAt: string;
  driverName: string;
  vehiclePlate: string;
  operatorName: string;
  note: string;
  totalCatalogItems: number;
  filledItemCount: number;
  totalDamaged: number;
  totalUndamaged: number;
  totalSent: number;
  items: DispatchLineItem[];
  apiStatus: 'accepted';
}

export interface ApiSettings {
  mode: 'internal' | 'external';
  baseUrl: string;
  basketEndpoint: string;
  submitEndpoint: string;
  timeoutMs: number;
  defaultOperator: string;
}

export type UserRole = 'admin' | 'operator';

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  isEnvAdmin?: boolean;
}

export interface ManagedUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  createdAt: string;
}

export interface AuthStatusResponse {
  needsBootstrap: boolean;
  envAdminConfigured: boolean;
}

export type ActiveTab = 'quick' | 'list' | 'history' | 'users';

export type ListFilter = 'all' | 'filled' | 'empty' | 'error';

export type ListSort = 'category' | 'code' | 'name' | 'stock_desc' | 'recent';

export interface ParsedEntry {
  damaged: number;
  undamaged: number;
  damagedRaw: string;
  undamagedRaw: string;
  hasInput: boolean;
  total: number;
  remaining: number;
  isExceeded: boolean;
  isInvalidNumber: boolean;
  exceededBy: number;
}
