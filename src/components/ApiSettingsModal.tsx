import { Check, Copy, Download, RefreshCw, Server, X } from 'lucide-react';
import { useState } from 'react';
import type { ApiSettings } from '../types/pos';
import { DEFAULT_API_SETTINGS } from '../utils/storage';
import { checkYoloHealth, type HealthCheckResult, YOLO_API_PY_TEMPLATE } from '../utils/yoloClient';

interface ApiSettingsModalProps {
  isOpen: boolean;
  settings: ApiSettings;
  onSave: (next: ApiSettings) => void;
  onClose: () => void;
}

export function ApiSettingsModal({ isOpen, settings, onSave, onClose }: ApiSettingsModalProps) {
  const [draft, setDraft] = useState<ApiSettings>(settings);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<HealthCheckResult | null>(null);
  const [showPythonTemplate, setShowPythonTemplate] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const handleTest = async () => {
    setTesting(true);
    const res = await checkYoloHealth(draft);
    setTestResult(res);
    setTesting(false);
  };

  const handleCopyPython = async () => {
    await navigator.clipboard.writeText(YOLO_API_PY_TEMPLATE);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadPython = () => {
    const blob = new Blob([YOLO_API_PY_TEMPLATE], { type: 'text/x-python' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'yolo_api.py';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="api-settings-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-xl border border-slate-200 bg-white shadow-lg">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Server className="h-4 w-4 text-teal-700" />
            <h2 id="api-settings-title" className="text-base font-semibold text-slate-900">
              Pengaturan Server Deteksi Lokal (uvicorn)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan"
            className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
            <p className="font-medium text-slate-900">Perintah server lokal Anda:</p>
            <code className="mt-1.5 block rounded border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800">
              uvicorn yolo_api:app --host 0.0.0.0 --port 8001 --reload
            </code>
            <p className="mt-2 text-slate-600">
              Browser akan mengirim frame kamera langsung ke alamat lokal di bawah. Pastikan{' '}
              <span className="font-mono text-slate-800">CORSMiddleware</span> mengizinkan origin ini.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Base URL Server Lokal
              </label>
              <input
                type="url"
                value={draft.baseUrl}
                onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                placeholder="http://localhost:8001"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Endpoint Deteksi (POST)
              </label>
              <input
                type="text"
                value={draft.detectPath}
                onChange={(e) => setDraft({ ...draft, detectPath: e.target.value })}
                placeholder="/detect"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Endpoint Daftar Kelas (GET)
              </label>
              <input
                type="text"
                value={draft.classesPath}
                onChange={(e) => setDraft({ ...draft, classesPath: e.target.value })}
                placeholder="/classes"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Format Payload Frame
              </label>
              <select
                value={draft.payloadFormat}
                onChange={(e) =>
                  setDraft({ ...draft, payloadFormat: e.target.value as 'multipart' | 'base64' })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                <option value="multipart">Multipart Form (file: UploadFile)</option>
                <option value="base64">JSON Base64 (image: dataUrl)</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Interval Scan Kamera (ms)
              </label>
              <input
                type="number"
                min={150}
                max={3000}
                step={50}
                value={draft.intervalMs}
                onChange={(e) =>
                  setDraft({ ...draft, intervalMs: Math.max(150, Number(e.target.value) || 450) })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 flex items-center justify-between text-xs font-medium text-slate-700">
                <span>Confidence Threshold</span>
                <span className="font-mono tabular-nums">{Math.round(draft.confidenceThreshold * 100)}%</span>
              </label>
              <input
                type="range"
                min={0.1}
                max={0.95}
                step={0.05}
                value={draft.confidenceThreshold}
                onChange={(e) =>
                  setDraft({ ...draft, confidenceThreshold: Number.parseFloat(e.target.value) })
                }
                className="w-full accent-teal-700"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Cooldown Auto-Tambah Keranjang (ms)
              </label>
              <input
                type="number"
                min={500}
                max={10000}
                step={250}
                value={draft.autoAddCooldownMs}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    autoAddCooldownMs: Math.max(500, Number(e.target.value) || 2500),
                  })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-teal-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={handleTest}
              disabled={testing}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${testing ? 'animate-spin' : ''}`} />
              {testing ? 'Memeriksa...' : 'Uji Koneksi :8001'}
            </button>

            <button
              type="button"
              onClick={() => setShowPythonTemplate((v) => !v)}
              className="text-xs font-medium text-teal-700 underline-offset-4 hover:underline"
            >
              {showPythonTemplate ? 'Sembunyikan Template yolo_api.py' : 'Lihat Contoh Kode yolo_api.py'}
            </button>
          </div>

          {testResult && (
            <div
              className={`rounded-lg border px-4 py-3 text-xs ${
                testResult.online
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              <p className="font-semibold">
                {testResult.online ? 'Terhubung' : 'Koneksi Gagal'} — {testResult.message}
              </p>
              {testResult.online && (testResult.modelName || testResult.classesCount !== undefined) && (
                <p className="mt-1 font-mono text-[11px]">
                  {testResult.modelName ? `Model: ${testResult.modelName}` : ''}
                  {testResult.modelName && testResult.classesCount !== undefined ? ' · ' : ''}
                  {testResult.classesCount !== undefined ? `${testResult.classesCount} kelas terdeteksi` : ''}
                </p>
              )}
            </div>
          )}

          {showPythonTemplate && (
            <div className="rounded-lg border border-slate-200 bg-slate-900 text-slate-100">
              <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5">
                <span className="font-mono text-xs text-slate-300">yolo_api.py</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyPython}
                    className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-800"
                  >
                    {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                    {copied ? 'Tersalin' : 'Salin'}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadPython}
                    className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-800"
                  >
                    <Download className="h-3 w-3" />
                    Unduh .py
                  </button>
                </div>
              </div>
              <pre className="max-h-64 overflow-auto p-4 font-mono text-[11px] leading-relaxed text-slate-200">
                {YOLO_API_PY_TEMPLATE}
              </pre>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 px-6 py-4">
          <button
            type="button"
            onClick={() => setDraft(DEFAULT_API_SETTINGS)}
            className="text-xs font-medium text-slate-500 hover:text-slate-800"
          >
            Reset Default
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => {
                onSave(draft);
                onClose();
              }}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              Simpan Pengaturan
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
