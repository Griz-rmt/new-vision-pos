export interface Product {
  id: string;
  classId: number | null;
  className: string;
  name: string;
  price: number;
  stock: number;
  category: string;
  updatedAt: string;
}

export interface PtClassEntry {
  id: number;
  name: string;
}

export interface PtModelInfo {
  fileName: string;
  fileSize: number;
  loadedAt: string;
  classes: PtClassEntry[];
  task?: string;
  imgsz?: number;
  epoch?: number;
  source: 'file' | 'api';
}

export interface DetectionResult {
  id: string;
  classId: number | null;
  className: string;
  confidence: number;
  /** Normalized bounding box [x1, y1, x2, y2] in 0..1 relative to frame dimensions */
  bbox: [number, number, number, number];
}

export interface CartItem {
  key: string;
  productId?: string;
  className: string;
  name: string;
  price: number;
  quantity: number;
  isUnmapped?: boolean;
}

export type PaymentMethod = 'Tunai' | 'QRIS' | 'Debit/Kartu';

export interface TransactionItem {
  productId?: string;
  className: string;
  name: string;
  price: number;
  quantity: number;
  subtotal: number;
}

export interface Transaction {
  id: string;
  invoiceNo: string;
  createdAt: string;
  items: TransactionItem[];
  subtotal: number;
  discount: number;
  total: number;
  paymentMethod: PaymentMethod;
  amountPaid: number;
  change: number;
  note?: string;
}

export interface ApiSettings {
  baseUrl: string;
  detectPath: string;
  classesPath: string;
  healthPath: string;
  payloadFormat: 'multipart' | 'base64';
  confidenceThreshold: number;
  intervalMs: number;
  autoAddToCart: boolean;
  autoAddCooldownMs: number;
}

export type ActiveTab = 'kasir' | 'riwayat' | 'produk';
