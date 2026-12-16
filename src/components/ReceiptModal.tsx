import { Printer, X } from 'lucide-react';
import type { Transaction } from '../types/pos';
import { formatDateTime, formatRupiah } from '../utils/format';

interface ReceiptModalProps {
  transaction: Transaction | null;
  onClose: () => void;
}

export function ReceiptModal({ transaction, onClose }: ReceiptModalProps) {
  if (!transaction) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-lg">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 id="receipt-modal-title" className="text-base font-semibold text-slate-900">
            Struk Transaksi
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup struk"
            className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div id="printable-receipt" className="px-6 py-5 font-mono text-xs text-slate-800">
          <div className="border-b border-dashed border-slate-300 pb-3 text-center">
            <p className="font-sans text-base font-bold text-slate-900">VisionPos</p>
            <p className="mt-0.5 text-[11px] text-slate-500">Kasir Deteksi Kamera YOLO</p>
          </div>

          <div className="space-y-1 border-b border-dashed border-slate-300 py-3">
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">No. Struk</span>
              <span className="font-semibold text-slate-900 tabular-nums">{transaction.invoiceNo}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Waktu</span>
              <span className="tabular-nums">{formatDateTime(transaction.createdAt)}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Pembayaran</span>
              <span>{transaction.paymentMethod}</span>
            </div>
          </div>

          <div className="space-y-2 border-b border-dashed border-slate-300 py-3">
            {transaction.items.map((item, index) => (
              <div key={`${item.className}-${index}`} className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-sans text-xs font-medium text-slate-900">{item.name}</p>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    {item.quantity} x {formatRupiah(item.price)}
                  </p>
                </div>
                <span className="font-medium text-slate-900 tabular-nums">
                  {formatRupiah(item.subtotal)}
                </span>
              </div>
            ))}
          </div>

          <div className="space-y-1.5 pt-3 tabular-nums">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span>{formatRupiah(transaction.subtotal)}</span>
            </div>
            {transaction.discount > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>Diskon</span>
                <span>-{formatRupiah(transaction.discount)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-slate-200 pt-1.5 text-sm font-bold text-slate-900">
              <span>Total</span>
              <span>{formatRupiah(transaction.total)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Bayar</span>
              <span>{formatRupiah(transaction.amountPaid)}</span>
            </div>
            <div className="flex justify-between font-medium text-slate-900">
              <span>Kembalian</span>
              <span>{formatRupiah(transaction.change)}</span>
            </div>
          </div>

          {transaction.note && (
            <p className="mt-3 border-t border-dashed border-slate-300 pt-2 text-[11px] text-slate-500">
              Catatan: {transaction.note}
            </p>
          )}

          <p className="mt-4 text-center text-[11px] text-slate-500">
            Terima kasih telah berbelanja
          </p>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            Tutup
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-800"
          >
            <Printer className="h-3.5 w-3.5" />
            Cetak Struk
          </button>
        </div>
      </div>
    </div>
  );
}
