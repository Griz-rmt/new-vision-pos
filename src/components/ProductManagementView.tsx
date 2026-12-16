import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Edit3,
  FileUp,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ApiSettings, Product, PtModelInfo } from '../types/pos';
import { formatClassLabel, formatFileSize, formatRupiah } from '../utils/format';
import { parsePtModelFile } from '../utils/ptParser';
import { fetchClassesFromApi } from '../utils/yoloClient';

interface ProductManagementViewProps {
  products: Product[];
  modelInfo: PtModelInfo | null;
  settings: ApiSettings;
  prefillClassName: string | null;
  onClearPrefill: () => void;
  onSaveProducts: (next: Product[]) => void;
  onSaveModelInfo: (info: PtModelInfo | null) => void;
}

interface ProductFormState {
  id: string | null;
  classId: string;
  className: string;
  name: string;
  category: string;
  price: string;
  stock: string;
}

const EMPTY_FORM: ProductFormState = {
  id: null,
  classId: '',
  className: '',
  name: '',
  category: 'Umum',
  price: '',
  stock: '100',
};

export function ProductManagementView({
  products,
  modelInfo,
  settings,
  prefillClassName,
  onClearPrefill,
  onSaveProducts,
  onSaveModelInfo,
}: ProductManagementViewProps) {
  const [parsingPt, setParsingPt] = useState(false);
  const [fetchingApiClasses, setFetchingApiClasses] = useState(false);
  const [ptError, setPtError] = useState<string | null>(null);
  const [ptSuccess, setPtSuccess] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'ready' | 'unpriced'>('all');

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);

  // If navigated here from Cashier "Isi Harga", open form prefilled for that class
  useEffect(() => {
    if (!prefillClassName) return;
    const existing = products.find(
      (p) => p.className.toLowerCase() === prefillClassName.toLowerCase()
    );
    if (existing) {
      setForm({
        id: existing.id,
        classId: existing.classId !== null ? String(existing.classId) : '',
        className: existing.className,
        name: existing.name,
        category: existing.category,
        price: existing.price > 0 ? String(existing.price) : '',
        stock: String(existing.stock),
      });
    } else {
      setForm({
        ...EMPTY_FORM,
        className: prefillClassName,
        name: formatClassLabel(prefillClassName),
      });
    }
    setIsFormOpen(true);
    onClearPrefill();
  }, [onClearPrefill, prefillClassName, products]);

  const syncClassesToCatalog = (info: PtModelInfo) => {
    const existingMap = new Map(
      products.map((p) => [p.className.toLowerCase().trim(), p])
    );
    let addedCount = 0;
    const updatedProducts = [...products];

    for (const cls of info.classes) {
      const key = cls.name.toLowerCase().trim();
      const foundIdx = updatedProducts.findIndex(
        (p) => p.className.toLowerCase().trim() === key
      );
      if (foundIdx === -1) {
        updatedProducts.push({
          id: crypto.randomUUID(),
          classId: cls.id,
          className: cls.name,
          name: formatClassLabel(cls.name),
          price: 0,
          stock: 100,
          category: 'Umum',
          updatedAt: new Date().toISOString(),
        });
        addedCount++;
      } else if (existingMap.get(key)?.classId === null) {
        updatedProducts[foundIdx] = {
          ...updatedProducts[foundIdx],
          classId: cls.id,
        };
      }
    }

    onSaveProducts(updatedProducts);
    setPtSuccess(
      addedCount > 0
        ? `${info.classes.length} kelas dimuat dari ${info.fileName}. ${addedCount} produk baru ditambahkan ke katalog — silakan lengkapi harga jualnya.`
        : `${info.classes.length} kelas dimuat dari ${info.fileName}. Semua kelas sudah tersedia di katalog.`
    );
  };

  const handlePtFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setPtError(null);
    setPtSuccess(null);
    setParsingPt(true);

    try {
      const info = await parsePtModelFile(file);
      onSaveModelInfo(info);
      syncClassesToCatalog(info);
    } catch (err) {
      setPtError(err instanceof Error ? err.message : 'Gagal membaca file .pt.');
    } finally {
      setParsingPt(false);
    }
  };

  const handleFetchFromLocalApi = async () => {
    setPtError(null);
    setPtSuccess(null);
    setFetchingApiClasses(true);

    try {
      const info = await fetchClassesFromApi(settings);
      onSaveModelInfo(info);
      syncClassesToCatalog(info);
    } catch (err) {
      setPtError(
        err instanceof Error
          ? `${err.message}. Pastikan uvicorn berjalan di ${settings.baseUrl}.`
          : 'Gagal mengambil kelas dari server lokal.'
      );
    } finally {
      setFetchingApiClasses(false);
    }
  };

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => {
        if (statusFilter === 'ready' && p.price <= 0) return false;
        if (statusFilter === 'unpriced' && p.price > 0) return false;
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          p.className.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.classId !== null && b.classId !== null) return a.classId - b.classId;
        return a.name.localeCompare(b.name);
      });
  }, [products, search, statusFilter]);

  const openCreateForm = () => {
    setForm(EMPTY_FORM);
    setFormError(null);
    setIsFormOpen(true);
  };

  const openEditForm = (p: Product) => {
    setForm({
      id: p.id,
      classId: p.classId !== null ? String(p.classId) : '',
      className: p.className,
      name: p.name,
      category: p.category,
      price: p.price > 0 ? String(p.price) : '',
      stock: String(p.stock),
    });
    setFormError(null);
    setIsFormOpen(true);
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cleanClass = form.className.trim();
    const cleanName = form.name.trim();
    if (!cleanClass) {
      setFormError('Nama kelas model (.pt) wajib diisi.');
      return;
    }
    if (!cleanName) {
      setFormError('Nama produk wajib diisi.');
      return;
    }

    const parsedPrice = Math.max(0, Number.parseInt(form.price.replace(/\D/g, ''), 10) || 0);
    const parsedStock = Math.max(0, Number.parseInt(form.stock, 10) || 0);
    const parsedClassId =
      form.classId.trim() !== '' && /^\d+$/.test(form.classId.trim())
        ? Number.parseInt(form.classId.trim(), 10)
        : null;

    const duplicate = products.find(
      (p) =>
        p.className.toLowerCase().trim() === cleanClass.toLowerCase() &&
        p.id !== form.id
    );
    if (duplicate) {
      setFormError(`Kelas "${cleanClass}" sudah terdaftar pada produk "${duplicate.name}".`);
      return;
    }

    if (form.id) {
      onSaveProducts(
        products.map((p) =>
          p.id === form.id
            ? {
                ...p,
                classId: parsedClassId,
                className: cleanClass,
                name: cleanName,
                category: form.category.trim() || 'Umum',
                price: parsedPrice,
                stock: parsedStock,
                updatedAt: new Date().toISOString(),
              }
            : p
        )
      );
    } else {
      onSaveProducts([
        ...products,
        {
          id: crypto.randomUUID(),
          classId: parsedClassId,
          className: cleanClass,
          name: cleanName,
          category: form.category.trim() || 'Umum',
          price: parsedPrice,
          stock: parsedStock,
          updatedAt: new Date().toISOString(),
        },
      ]);
    }

    setIsFormOpen(false);
    setForm(EMPTY_FORM);
  };

  const handleInlinePriceChange = (productId: string, rawVal: string) => {
    const val = Math.max(0, Number.parseInt(rawVal.replace(/\D/g, ''), 10) || 0);
    onSaveProducts(
      products.map((p) =>
        p.id === productId ? { ...p, price: val, updatedAt: new Date().toISOString() } : p
      )
    );
  };

  const handleDeleteProduct = (id: string) => {
    onSaveProducts(products.filter((p) => p.id !== id));
  };

  const pricedCount = products.filter((p) => p.price > 0).length;
  const unpricedCount = products.length - pricedCount;

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 px-4 py-6 sm:px-6">
      {/* Section 1: Ekstraksi Kelas dari File .pt atau Server Lokal */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <h1 className="text-lg font-semibold text-slate-900">
              Impor Kelas Model (.pt)
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Ekstrak daftar kelas langsung dari file bobot PyTorch/YOLO{' '}
              <span className="font-mono text-slate-800">.pt</span> di browser atau tarik
              otomatis dari server lokal <span className="font-mono text-slate-800">{settings.baseUrl}</span>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-800 whitespace-nowrap shrink-0">
              <FileUp className="h-4 w-4" />
              {parsingPt ? 'Membaca File .pt...' : 'Pilih File .pt'}
              <input
                type="file"
                accept=".pt,.pth"
                disabled={parsingPt}
                onChange={handlePtFileUpload}
                className="sr-only"
              />
            </label>

            <button
              type="button"
              onClick={handleFetchFromLocalApi}
              disabled={fetchingApiClasses}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${fetchingApiClasses ? 'animate-spin' : ''}`} />
              {fetchingApiClasses ? 'Mengambil Kelas...' : 'Ambil Kelas dari :8001'}
            </button>
          </div>
        </div>

        {ptError && (
          <div className="mt-4 flex items-center gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
            <span>{ptError}</span>
          </div>
        )}

        {ptSuccess && (
          <div className="mt-4 flex items-center gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{ptSuccess}</span>
          </div>
        )}

        {modelInfo && (
          <div className="mt-5 border-t border-slate-200 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-600">
                <Cpu className="h-4 w-4 text-teal-700" />
                <span className="font-mono font-semibold text-slate-900">{modelInfo.fileName}</span>
                {modelInfo.fileSize > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatFileSize(modelInfo.fileSize)}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="font-medium text-slate-800 tabular-nums">
                  {modelInfo.classes.length} kelas
                </span>
                {modelInfo.task && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">task: {modelInfo.task}</span>
                  </>
                )}
                {modelInfo.imgsz && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">imgsz: {modelInfo.imgsz}</span>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={() => syncClassesToCatalog(modelInfo)}
                className="text-xs font-semibold text-teal-700 underline-offset-4 hover:underline"
              >
                Sinkronkan Ulang ke Katalog
              </button>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1.5 text-xs sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {modelInfo.classes.map((cls) => (
                <div
                  key={`${cls.id}-${cls.name}`}
                  className="flex items-center gap-2 truncate border-b border-slate-100 py-1 font-mono text-slate-700"
                >
                  <span className="text-slate-400 tabular-nums">#{cls.id}</span>
                  <span className="truncate font-medium text-slate-900">{cls.name}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Section 2: Katalog Produk & Pemetaan Kelas */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-200 px-6 py-4 md:flex-row md:items-center">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Katalog Produk</h2>
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
              {products.length} total produk · {pricedCount} siap digunakan kasir ·{' '}
              {unpricedCount} belum diisi harga
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari kelas atau produk..."
                className="w-52 rounded-lg border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              {[
                { id: 'all', label: 'Semua' },
                { id: 'ready', label: 'Siap Kasir' },
                { id: 'unpriced', label: 'Perlu Harga' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id as 'all' | 'ready' | 'unpriced')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    statusFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Produk
            </button>
          </div>
        </div>

        {/* Add / Edit Product Inline Panel */}
        {isFormOpen && (
          <form
            onSubmit={handleSubmitForm}
            className="border-b border-slate-200 bg-slate-50 px-6 py-5"
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                {form.id ? 'Edit Produk' : 'Tambah Produk & Pemetaan Kelas'}
              </h3>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  ID Kelas (.pt)
                </label>
                <input
                  type="number"
                  min={0}
                  value={form.classId}
                  onChange={(e) => setForm({ ...form, classId: e.target.value })}
                  placeholder="0"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 tabular-nums focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div className="lg:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Nama Kelas Model (.pt) *
                </label>
                <input
                  type="text"
                  required
                  value={form.className}
                  onChange={(e) => setForm({ ...form, className: e.target.value })}
                  placeholder="contoh: botol_mineral_600ml"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div className="lg:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Nama Produk di Struk *
                </label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="contoh: Air Mineral 600ml"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Kategori
                </label>
                <input
                  type="text"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  placeholder="Minuman"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Harga Jual (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value })}
                  placeholder="5000"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 tabular-nums focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Stok
                </label>
                <input
                  type="number"
                  min={0}
                  value={form.stock}
                  onChange={(e) => setForm({ ...form, stock: e.target.value })}
                  placeholder="100"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 tabular-nums focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>

            {formError && (
              <p className="mt-3 text-xs font-medium text-rose-700">{formError}</p>
            )}

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                {form.id ? 'Simpan Perubahan' : 'Simpan Produk'}
              </button>
            </div>
          </form>
        )}

        {/* Products Table */}
        {filteredProducts.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-slate-900">
              {products.length === 0
                ? 'Katalog produk masih kosong'
                : 'Tidak ada produk yang cocok dengan pencarian'}
            </p>
            <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-500">
              {products.length === 0
                ? 'Pilih file .pt Anda di atas atau klik "Ambil Kelas dari :8001" untuk mengisi daftar kelas secara otomatis, lalu lengkapi harga jualnya.'
                : 'Ubah kata kunci pencarian atau filter status di atas.'}
            </p>
            {products.length === 0 && (
              <button
                type="button"
                onClick={openCreateForm}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Produk Secara Manual
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-6 py-3 font-semibold">Kelas Model (.pt)</th>
                  <th className="px-4 py-3 font-semibold">Nama Produk</th>
                  <th className="px-4 py-3 font-semibold">Kategori</th>
                  <th className="px-4 py-3 text-right font-semibold">Harga Jual (Rp)</th>
                  <th className="px-4 py-3 text-right font-semibold">Stok</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-6 py-3 text-right font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProducts.map((product) => {
                  const isPriced = product.price > 0;
                  return (
                    <tr key={product.id} className="hover:bg-slate-50/80">
                      <td className="px-6 py-2.5 font-mono text-slate-900">
                        {product.classId !== null && (
                          <span className="mr-2 text-slate-400 tabular-nums">
                            #{product.classId}
                          </span>
                        )}
                        <span className="font-medium">{product.className}</span>
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-900">
                        {product.name}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{product.category}</td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <input
                            type="number"
                            min={0}
                            aria-label={`Harga ${product.name}`}
                            value={product.price || ''}
                            placeholder="0"
                            onChange={(e) =>
                              handleInlinePriceChange(product.id, e.target.value)
                            }
                            className="w-28 rounded border border-slate-200 bg-white px-2.5 py-1 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums focus:border-teal-700 focus:outline-none"
                          />
                          <span className="hidden font-mono text-[11px] text-slate-400 tabular-nums xl:inline">
                            {formatRupiah(product.price)}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-700 tabular-nums">
                        {product.stock}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`text-xs font-medium ${
                            isPriced ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {isPriced ? 'Siap Kasir' : 'Perlu Harga'}
                        </span>
                      </td>
                      <td className="px-6 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditForm(product)}
                            aria-label={`Edit ${product.name}`}
                            className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteProduct(product.id)}
                            aria-label={`Hapus ${product.name}`}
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
