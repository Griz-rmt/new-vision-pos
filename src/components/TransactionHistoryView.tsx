import { Download, Eye, Receipt, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { PaymentMethod, Transaction } from '../types/pos';
import { formatDateTime, formatRupiah } from '../utils/format';

interface TransactionHistoryViewProps {
  transactions: Transaction[];
  onViewReceipt: (tx: Transaction) => void;
  onDeleteTransaction: (id: string) => void;
  onGoToCashier: () => void;
}

export function TransactionHistoryView({
  transactions,
  onViewReceipt,
  onDeleteTransaction,
  onGoToCashier,
}: TransactionHistoryViewProps) {
  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState<'all' | PaymentMethod>('all');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (methodFilter !== 'all' && tx.paymentMethod !== methodFilter) return false;
      if (!q) return true;
      return (
        tx.invoiceNo.toLowerCase().includes(q) ||
        tx.items.some(
          (i) =>
            i.name.toLowerCase().includes(q) ||
            i.className.toLowerCase().includes(q)
        )
      );
    });
  }, [methodFilter, search, transactions]);

  const metrics = useMemo(() => {
    const totalRevenue = filtered.reduce((sum, tx) => sum + tx.total, 0);
    const count = filtered.length;
    const totalItems = filtered.reduce(
      (sum, tx) => sum + tx.items.reduce((s, i) => s + i.quantity, 0),
      0
    );
    const avg = count > 0 ? totalRevenue / count : 0;
    return { totalRevenue, count, totalItems, avg };
  }, [filtered]);

  const handleExportCsv = () => {
    if (filtered.length === 0) return;
    const headers = [
      'No Struk',
      'Waktu',
      'Metode Pembayaran',
      'Jumlah Item',
      'Subtotal',
      'Diskon',
      'Total',
      'Bayar',
      'Kembalian',
      'Rincian Produk',
    ];
    const rows = filtered.map((tx) => {
      const itemCount = tx.items.reduce((s, i) => s + i.quantity, 0);
      const summary = tx.items.map((i) => `${i.name} (${i.quantity}x)`).join('; ');
      return [
        tx.invoiceNo,
        tx.createdAt,
        tx.paymentMethod,
        String(itemCount),
        String(tx.subtotal),
        String(tx.discount),
        String(tx.total),
        String(tx.amountPaid),
        String(tx.change),
        `"${summary.replace(/"/g, '""')}"`,
      ].join(',');
    });
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `riwayat-transaksi-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 px-4 py-6 sm:px-6">
      {/* 4-Column Summary Strip */}
      <section className="grid grid-cols-2 divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Total Pendapatan</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatRupiah(metrics.totalRevenue)}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Jumlah Transaksi</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {metrics.count}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Barang Terjual</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {metrics.totalItems}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Rata-rata Transaksi</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatRupiah(metrics.avg)}
          </p>
        </div>
      </section>

      {/* Transactions Table */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-200 px-6 py-4 md:flex-row md:items-center">
          <div>
            <h1 className="text-base font-semibold text-slate-900">Riwayat Transaksi</h1>
            <p className="mt-0.5 text-xs text-slate-500">
              Catatan penjualan tersimpan lokal di perangkat Anda.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari no. struk atau produk..."
                className="w-56 rounded-lg border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(['all', 'Tunai', 'QRIS', 'Debit/Kartu'] as const).map((method) => (
                <button
                  key={method}
                  type="button"
                  onClick={() => setMethodFilter(method)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    methodFilter === method
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {method === 'all' ? 'Semua' : method}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filtered.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Ekspor CSV
            </button>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-400">
              <Receipt className="h-5 w-5" />
            </div>
            <p className="text-sm font-medium text-slate-900">
              {transactions.length === 0
                ? 'Belum ada riwayat transaksi'
                : 'Tidak ada transaksi yang cocok'}
            </p>
            <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-500">
              {transactions.length === 0
                ? 'Selesaikan pembayaran di halaman Kasir untuk melihat daftar struk dan ringkasan pendapatan di sini.'
                : 'Coba ubah filter metode pembayaran atau kata kunci pencarian.'}
            </p>
            {transactions.length === 0 && (
              <button
                type="button"
                onClick={onGoToCashier}
                className="mt-4 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                Buka Halaman Kasir
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-6 py-3 font-semibold">No. Struk</th>
                  <th className="px-4 py-3 font-semibold">Waktu</th>
                  <th className="px-4 py-3 font-semibold">Rincian Item</th>
                  <th className="px-4 py-3 font-semibold">Metode</th>
                  <th className="px-4 py-3 text-right font-semibold">Total</th>
                  <th className="px-6 py-3 text-right font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((tx) => {
                  const totalQty = tx.items.reduce((s, i) => s + i.quantity, 0);
                  const previewItems = tx.items
                    .slice(0, 2)
                    .map((i) => `${i.name} (${i.quantity}x)`)
                    .join(', ');
                  const extraCount = tx.items.length > 2 ? ` +${tx.items.length - 2} lainnya` : '';

                  return (
                    <tr key={tx.id} className="hover:bg-slate-50/80">
                      <td className="px-6 py-3 font-mono font-semibold text-slate-900 tabular-nums">
                        {tx.invoiceNo}
                      </td>
                      <td className="px-4 py-3 text-slate-600 tabular-nums whitespace-nowrap">
                        {formatDateTime(tx.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-slate-800">
                        <span>{previewItems}</span>
                        {extraCount && <span className="text-slate-500">{extraCount}</span>}
                        <span className="ml-2 text-slate-400 tabular-nums">
                          · {totalQty} item
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-700">{tx.paymentMethod}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        {formatRupiah(tx.total)}
                      </td>
                      <td className="px-6 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onViewReceipt(tx)}
                            className="inline-flex items-center gap-1 rounded px-2.5 py-1 font-medium text-teal-700 hover:bg-teal-50"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Struk
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteTransaction(tx.id)}
                            aria-label={`Hapus transaksi ${tx.invoiceNo}`}
                            className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
