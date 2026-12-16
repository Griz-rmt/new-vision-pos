import { useCallback, useState } from 'react';
import { ApiSettingsModal } from './components/ApiSettingsModal';
import { CashierView } from './components/CashierView';
import { ProductManagementView } from './components/ProductManagementView';
import { ReceiptModal } from './components/ReceiptModal';
import { TopBar } from './components/TopBar';
import { TransactionHistoryView } from './components/TransactionHistoryView';
import type {
  ActiveTab,
  ApiSettings,
  Product,
  PtModelInfo,
  Transaction,
} from './types/pos';
import {
  loadApiSettings,
  loadModelInfo,
  loadProducts,
  loadTransactions,
  saveApiSettings,
  saveModelInfo,
  saveProducts,
  saveTransactions,
} from './utils/storage';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('kasir');
  const [products, setProducts] = useState<Product[]>(() => loadProducts());
  const [modelInfo, setModelInfo] = useState<PtModelInfo | null>(() => loadModelInfo());
  const [transactions, setTransactions] = useState<Transaction[]>(() => loadTransactions());
  const [settings, setSettings] = useState<ApiSettings>(() => loadApiSettings());

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [activeReceipt, setActiveReceipt] = useState<Transaction | null>(null);
  const [prefillClassName, setPrefillClassName] = useState<string | null>(null);

  const handleSaveProducts = useCallback((next: Product[]) => {
    setProducts(next);
    saveProducts(next);
  }, []);

  const handleSaveModelInfo = useCallback((info: PtModelInfo | null) => {
    setModelInfo(info);
    saveModelInfo(info);
  }, []);

  const handleUpdateSettings = useCallback((next: ApiSettings) => {
    setSettings(next);
    saveApiSettings(next);
  }, []);

  const handleCompleteTransaction = useCallback(
    (tx: Transaction) => {
      const nextTransactions = [tx, ...transactions];
      setTransactions(nextTransactions);
      saveTransactions(nextTransactions);

      // Deduct stock for mapped products
      const qtyByProductId = new Map<string, number>();
      for (const item of tx.items) {
        if (item.productId) {
          qtyByProductId.set(
            item.productId,
            (qtyByProductId.get(item.productId) ?? 0) + item.quantity
          );
        }
      }
      if (qtyByProductId.size > 0) {
        const nextProducts = products.map((p) => {
          const sold = qtyByProductId.get(p.id);
          if (!sold) return p;
          return {
            ...p,
            stock: Math.max(0, p.stock - sold),
            updatedAt: new Date().toISOString(),
          };
        });
        setProducts(nextProducts);
        saveProducts(nextProducts);
      }

      setActiveReceipt(tx);
    },
    [products, transactions]
  );

  const handleDeleteTransaction = useCallback(
    (id: string) => {
      const next = transactions.filter((t) => t.id !== id);
      setTransactions(next);
      saveTransactions(next);
    },
    [transactions]
  );

  const handleNavigateToProducts = useCallback((className?: string) => {
    if (className) setPrefillClassName(className);
    setActiveTab('produk');
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <TopBar
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        onOpenSettings={() => setIsSettingsOpen(true)}
      />

      <main>
        {activeTab === 'kasir' && (
          <CashierView
            products={products}
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            onCompleteTransaction={handleCompleteTransaction}
            onNavigateToProducts={handleNavigateToProducts}
            onOpenApiSettings={() => setIsSettingsOpen(true)}
          />
        )}

        {activeTab === 'riwayat' && (
          <TransactionHistoryView
            transactions={transactions}
            onViewReceipt={(tx) => setActiveReceipt(tx)}
            onDeleteTransaction={handleDeleteTransaction}
            onGoToCashier={() => setActiveTab('kasir')}
          />
        )}

        {activeTab === 'produk' && (
          <ProductManagementView
            products={products}
            modelInfo={modelInfo}
            settings={settings}
            prefillClassName={prefillClassName}
            onClearPrefill={() => setPrefillClassName(null)}
            onSaveProducts={handleSaveProducts}
            onSaveModelInfo={handleSaveModelInfo}
          />
        )}
      </main>

      <ApiSettingsModal
        isOpen={isSettingsOpen}
        settings={settings}
        onSave={handleUpdateSettings}
        onClose={() => setIsSettingsOpen(false)}
      />

      <ReceiptModal
        transaction={activeReceipt}
        onClose={() => setActiveReceipt(null)}
      />
    </div>
  );
}
