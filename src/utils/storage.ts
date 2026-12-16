import type { ApiSettings, Product, PtModelInfo, Transaction } from '../types/pos';

const KEYS = {
  products: 'lensakasir_products_v1',
  model: 'lensakasir_pt_model_v1',
  transactions: 'lensakasir_transactions_v1',
  settings: 'lensakasir_api_settings_v1',
};

export const DEFAULT_API_SETTINGS: ApiSettings = {
  baseUrl: 'http://localhost:8001',
  detectPath: '/detect',
  classesPath: '/classes',
  healthPath: '/health',
  payloadFormat: 'multipart',
  confidenceThreshold: 0.45,
  intervalMs: 450,
  autoAddToCart: false,
  autoAddCooldownMs: 2500,
};

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors cleanly
  }
}

export function loadProducts(): Product[] {
  return safeRead<Product[]>(KEYS.products, []);
}

export function saveProducts(products: Product[]): void {
  safeWrite(KEYS.products, products);
}

export function loadModelInfo(): PtModelInfo | null {
  return safeRead<PtModelInfo | null>(KEYS.model, null);
}

export function saveModelInfo(info: PtModelInfo | null): void {
  if (!info) {
    localStorage.removeItem(KEYS.model);
    return;
  }
  safeWrite(KEYS.model, info);
}

export function loadTransactions(): Transaction[] {
  return safeRead<Transaction[]>(KEYS.transactions, []);
}

export function saveTransactions(transactions: Transaction[]): void {
  safeWrite(KEYS.transactions, transactions);
}

export function loadApiSettings(): ApiSettings {
  const stored = safeRead<Partial<ApiSettings>>(KEYS.settings, {});
  return { ...DEFAULT_API_SETTINGS, ...stored };
}

export function saveApiSettings(settings: ApiSettings): void {
  safeWrite(KEYS.settings, settings);
}
