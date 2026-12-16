import {
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
  ImageUp,
  Minus,
  Plus,
  ScanLine,
  ShoppingBag,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ApiSettings,
  CartItem,
  DetectionResult,
  PaymentMethod,
  Product,
  Transaction,
} from '../types/pos';
import {
  formatClassLabel,
  formatRupiah,
  generateInvoiceNo,
  getClassColor,
} from '../utils/format';
import { checkYoloHealth, detectFrameWithApi } from '../utils/yoloClient';

interface CashierViewProps {
  products: Product[];
  settings: ApiSettings;
  onUpdateSettings: (next: ApiSettings) => void;
  onCompleteTransaction: (tx: Transaction) => void;
  onNavigateToProducts: (prefillClassName?: string) => void;
  onOpenApiSettings: () => void;
}

export function CashierView({
  products,
  settings,
  onUpdateSettings,
  onCompleteTransaction,
  onNavigateToProducts,
  onOpenApiSettings,
}: CashierViewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const testImageRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const inFlightRef = useRef(false);
  const lastAutoAddRef = useRef<Record<string, number>>({});

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [testImageUrl, setTestImageUrl] = useState<string | null>(null);

  const [liveDetect, setLiveDetect] = useState(true);
  const [isScanning, setIsScanning] = useState(false);
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null);
  const [detections, setDetections] = useState<DetectionResult[]>([]);

  const [cart, setCart] = useState<CartItem[]>([]);
  const [manualProductId, setManualProductId] = useState<string>('');
  const [discount, setDiscount] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Tunai');
  const [amountPaidInput, setAmountPaidInput] = useState<string>('');
  const [note, setNote] = useState<string>('');

  const productByClass = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) {
      map.set(p.className.toLowerCase().trim(), p);
    }
    return map;
  }, [products]);

  const findMatchedProduct = useCallback(
    (className: string): Product | undefined => {
      return productByClass.get(className.toLowerCase().trim());
    },
    [productByClass]
  );

  // Check local FastAPI server status on mount / settings change
  useEffect(() => {
    let active = true;
    checkYoloHealth(settings).then((res) => {
      if (!active) return;
      setApiOnline(res.online);
      setApiError(res.online ? null : res.message);
    });
    return () => {
      active = false;
    };
  }, [settings]);

  // Enumerate video input devices
  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const cams = all.filter((d) => d.kind === 'videoinput');
      setDevices(cams);
      if (cams.length > 0 && !selectedDeviceId) {
        setSelectedDeviceId(cams[0].deviceId);
      }
    } catch {
      // Ignore permission errors prior to camera start
    }
  }, [selectedDeviceId]);

  useEffect(() => {
    refreshDevices();
  }, [refreshDevices]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  const startCamera = useCallback(
    async (deviceId?: string) => {
      setCameraError(null);
      setTestImageUrl(null);
      stopCamera();

      try {
        const constraints: MediaStreamConstraints = {
          video: deviceId
            ? { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        };
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraActive(true);
        await refreshDevices();
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Gagal mengakses kamera. Periksa izin kamera pada browser.';
        setCameraError(msg);
        setCameraActive(false);
      }
    },
    [refreshDevices, stopCamera]
  );

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const addProductToCart = useCallback((product: Product) => {
    const key = product.id;
    setCart((prev) => {
      const existing = prev.find((item) => item.key === key);
      if (existing) {
        return prev.map((item) =>
          item.key === key ? { ...item, quantity: item.quantity + 1 } : item
        );
      }
      return [
        ...prev,
        {
          key,
          productId: product.id,
          className: product.className,
          name: product.name,
          price: product.price,
          quantity: 1,
        },
      ];
    });
  }, []);

  const addDetectionToCart = useCallback(
    (det: DetectionResult) => {
      const matched = findMatchedProduct(det.className);
      if (matched) {
        addProductToCart(matched);
        return;
      }
      const key = `unmapped:${det.className.toLowerCase()}`;
      setCart((prev) => {
        const existing = prev.find((item) => item.key === key);
        if (existing) {
          return prev.map((item) =>
            item.key === key ? { ...item, quantity: item.quantity + 1 } : item
          );
        }
        return [
          ...prev,
          {
            key,
            className: det.className,
            name: formatClassLabel(det.className),
            price: 0,
            quantity: 1,
            isUnmapped: true,
          },
        ];
      });
    },
    [addProductToCart, findMatchedProduct]
  );

  // Capture current video or test image frame and POST to local FastAPI server
  const runDetection = useCallback(async () => {
    if (inFlightRef.current) return;

    let sourceEl: HTMLVideoElement | HTMLImageElement | null = null;
    let srcW = 0;
    let srcH = 0;

    if (cameraActive && videoRef.current && videoRef.current.readyState >= 2) {
      sourceEl = videoRef.current;
      srcW = videoRef.current.videoWidth;
      srcH = videoRef.current.videoHeight;
    } else if (testImageUrl && testImageRef.current && testImageRef.current.complete) {
      sourceEl = testImageRef.current;
      srcW = testImageRef.current.naturalWidth;
      srcH = testImageRef.current.naturalHeight;
    }

    if (!sourceEl || srcW === 0 || srcH === 0) return;

    inFlightRef.current = true;
    setIsScanning(true);

    try {
      const offscreen = document.createElement('canvas');
      offscreen.width = srcW;
      offscreen.height = srcH;
      const ctx = offscreen.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(sourceEl, 0, 0, srcW, srcH);

      const dataUrl = offscreen.toDataURL('image/jpeg', 0.85);
      const blob = await new Promise<Blob | null>((resolve) =>
        offscreen.toBlob((b) => resolve(b), 'image/jpeg', 0.85)
      );
      if (!blob) return;

      const t0 = performance.now();
      const results = await detectFrameWithApi(blob, dataUrl, srcW, srcH, settings);
      const elapsed = Math.round(performance.now() - t0);

      setDetections(results);
      setLastLatencyMs(elapsed);
      setApiOnline(true);
      setApiError(null);

      if (settings.autoAddToCart && results.length > 0) {
        const now = Date.now();
        for (const det of results) {
          const matched = findMatchedProduct(det.className);
          if (!matched || matched.price <= 0) continue;
          const prevTs = lastAutoAddRef.current[matched.className] ?? 0;
          if (now - prevTs >= settings.autoAddCooldownMs) {
            lastAutoAddRef.current[matched.className] = now;
            addProductToCart(matched);
          }
        }
      }
    } catch (err) {
      setApiOnline(false);
      setApiError(
        err instanceof Error
          ? err.message
          : `Gagal menghubungi ${settings.baseUrl}${settings.detectPath}`
      );
    } finally {
      inFlightRef.current = false;
      setIsScanning(false);
    }
  }, [
    addProductToCart,
    cameraActive,
    findMatchedProduct,
    settings,
    testImageUrl,
  ]);

  // Continuous live detection interval
  useEffect(() => {
    if (!cameraActive || !liveDetect) return;
    const timer = window.setInterval(() => {
      runDetection();
    }, settings.intervalMs);
    return () => window.clearInterval(timer);
  }, [cameraActive, liveDetect, runDetection, settings.intervalMs]);

  // Draw bounding boxes aligned accurately with object-contain media dimensions
  const drawOverlay = useCallback(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;

    const stageW = stage.clientWidth;
    const stageH = stage.clientHeight;
    const dpr = window.devicePixelRatio || 1;

    canvas.width = Math.max(1, Math.floor(stageW * dpr));
    canvas.height = Math.max(1, Math.floor(stageH * dpr));

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, stageW, stageH);

    let mediaW = 0;
    let mediaH = 0;
    if (cameraActive && videoRef.current && videoRef.current.videoWidth > 0) {
      mediaW = videoRef.current.videoWidth;
      mediaH = videoRef.current.videoHeight;
    } else if (testImageUrl && testImageRef.current && testImageRef.current.naturalWidth > 0) {
      mediaW = testImageRef.current.naturalWidth;
      mediaH = testImageRef.current.naturalHeight;
    }

    if (mediaW === 0 || mediaH === 0 || detections.length === 0) return;

    const scale = Math.min(stageW / mediaW, stageH / mediaH);
    const renderW = mediaW * scale;
    const renderH = mediaH * scale;
    const offsetX = (stageW - renderW) / 2;
    const offsetY = (stageH - renderH) / 2;

    for (const det of detections) {
      const [x1, y1, x2, y2] = det.bbox;
      const px1 = offsetX + x1 * renderW;
      const py1 = offsetY + y1 * renderH;
      const pw = Math.max(2, (x2 - x1) * renderW);
      const ph = Math.max(2, (y2 - y1) * renderH);

      const matched = findMatchedProduct(det.className);
      const color = getClassColor(det.className, det.classId);

      ctx.lineWidth = 2;
      ctx.strokeStyle = color;
      ctx.strokeRect(px1, py1, pw, ph);

      ctx.fillStyle = `${color}22`;
      ctx.fillRect(px1, py1, pw, ph);

      const labelTitle = matched ? matched.name : det.className;
      const priceSuffix = matched && matched.price > 0 ? ` · ${formatRupiah(matched.price)}` : '';
      const label = `${labelTitle} (${Math.round(det.confidence * 100)}%)${priceSuffix}`;

      ctx.font = '600 12px "Plus Jakarta Sans", sans-serif';
      const textWidth = ctx.measureText(label).width;
      const boxPadX = 6;
      const labelH = 22;
      const labelY = py1 - labelH >= 0 ? py1 - labelH : py1;

      ctx.fillStyle = color;
      ctx.fillRect(px1, labelY, textWidth + boxPadX * 2, labelH);

      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, px1 + boxPadX, labelY + labelH / 2);
    }
  }, [cameraActive, detections, findMatchedProduct, testImageUrl]);

  useEffect(() => {
    drawOverlay();
  }, [drawOverlay]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const observer = new ResizeObserver(() => drawOverlay());
    observer.observe(stage);
    return () => observer.disconnect();
  }, [drawOverlay]);

  const handleUploadTestPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopCamera();
    const url = URL.createObjectURL(file);
    setDetections([]);
    setTestImageUrl(url);
    e.target.value = '';
  };

  // Group detections by className for clean side panel listing
  const groupedDetections = useMemo(() => {
    const map = new Map<
      string,
      {
        className: string;
        classId: number | null;
        count: number;
        maxConfidence: number;
        sample: DetectionResult;
        product?: Product;
      }
    >();

    for (const det of detections) {
      const key = det.className.toLowerCase();
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
        existing.maxConfidence = Math.max(existing.maxConfidence, det.confidence);
      } else {
        map.set(key, {
          className: det.className,
          classId: det.classId,
          count: 1,
          maxConfidence: det.confidence,
          sample: det,
          product: findMatchedProduct(det.className),
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => b.maxConfidence - a.maxConfidence);
  }, [detections, findMatchedProduct]);

  const subtotal = useMemo(
    () => cart.reduce((sum, item) => sum + item.price * item.quantity, 0),
    [cart]
  );
  const safeDiscount = Math.max(0, Math.min(subtotal, discount));
  const total = Math.max(0, subtotal - safeDiscount);
  const parsedAmountPaid =
    paymentMethod === 'Tunai'
      ? Number.parseInt(amountPaidInput.replace(/\D/g, ''), 10) || 0
      : total;
  const change = Math.max(0, parsedAmountPaid - total);
  const canCheckout =
    cart.length > 0 &&
    !cart.some((c) => c.price <= 0) &&
    (paymentMethod !== 'Tunai' || parsedAmountPaid >= total);

  const updateCartQty = (key: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.key === key ? { ...item, quantity: item.quantity + delta } : item
        )
        .filter((item) => item.quantity > 0)
    );
  };

  const handleCheckout = () => {
    if (!canCheckout) return;
    const tx: Transaction = {
      id: crypto.randomUUID(),
      invoiceNo: generateInvoiceNo(),
      createdAt: new Date().toISOString(),
      items: cart.map((item) => ({
        productId: item.productId,
        className: item.className,
        name: item.name,
        price: item.price,
        quantity: item.quantity,
        subtotal: item.price * item.quantity,
      })),
      subtotal,
      discount: safeDiscount,
      total,
      paymentMethod,
      amountPaid: parsedAmountPaid,
      change,
      note: note.trim() || undefined,
    };

    onCompleteTransaction(tx);
    setCart([]);
    setDiscount(0);
    setAmountPaidInput('');
    setNote('');
  };

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
      <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
        {/* Left Column: Camera Viewport & Controls */}
        <section className="flex flex-col rounded-xl border border-slate-200 bg-white lg:col-span-7 xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
            <div className="flex items-center gap-3">
              <h1 className="text-base font-semibold text-slate-900">Layar Kamera Kasir</h1>
              <span className="text-xs text-slate-400" aria-hidden="true">
                ·
              </span>
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                  apiOnline === true
                    ? 'text-emerald-700'
                    : apiOnline === false
                      ? 'text-rose-700'
                      : 'text-slate-500'
                }`}
              >
                {apiOnline === true ? (
                  <Wifi className="h-3.5 w-3.5" />
                ) : (
                  <WifiOff className="h-3.5 w-3.5" />
                )}
                {apiOnline === true
                  ? `API Lokal Aktif${lastLatencyMs !== null ? ` (${lastLatencyMs} ms)` : ''}`
                  : apiOnline === false
                    ? 'API Lokal Tidak Terhubung'
                    : 'Memeriksa API...'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {devices.length > 1 && (
                <select
                  aria-label="Pilih kamera"
                  value={selectedDeviceId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSelectedDeviceId(id);
                    if (cameraActive) startCamera(id);
                  }}
                  className="max-w-[180px] rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-teal-700 focus:outline-none"
                >
                  {devices.map((cam, idx) => (
                    <option key={cam.deviceId || idx} value={cam.deviceId}>
                      {cam.label || `Kamera ${idx + 1}`}
                    </option>
                  ))}
                </select>
              )}

              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0">
                <ImageUp className="h-3.5 w-3.5" />
                Uji Foto
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleUploadTestPhoto}
                  className="sr-only"
                />
              </label>

              {cameraActive ? (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-1.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 whitespace-nowrap shrink-0"
                >
                  <CameraOff className="h-3.5 w-3.5" />
                  Matikan Kamera
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => startCamera(selectedDeviceId || undefined)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-teal-800 whitespace-nowrap shrink-0"
                >
                  <Camera className="h-3.5 w-3.5" />
                  Nyalakan Kamera
                </button>
              )}
            </div>
          </div>

          {/* Camera Feed + Bounding Box Overlay */}
          <div
            ref={stageRef}
            className="relative flex min-h-[360px] flex-1 items-center justify-center overflow-hidden bg-slate-950 lg:min-h-[480px]"
          >
            <video
              ref={videoRef}
              playsInline
              muted
              className={`h-full w-full object-contain ${cameraActive ? 'block' : 'hidden'}`}
            />

            {testImageUrl && !cameraActive && (
              <img
                ref={testImageRef}
                src={testImageUrl}
                alt="Pratinjau foto uji deteksi"
                referrerPolicy="no-referrer"
                onLoad={() => {
                  drawOverlay();
                  runDetection();
                }}
                className="h-full w-full object-contain"
              />
            )}

            <canvas
              ref={canvasRef}
              className="pointer-events-none absolute inset-0 h-full w-full"
            />

            {!cameraActive && !testImageUrl && (
              <div className="max-w-md px-6 text-center">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-300">
                  <Camera className="h-6 w-6" />
                </div>
                <p className="text-sm font-semibold text-white">
                  Kamera Belum Aktif
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                  Klik <span className="font-medium text-slate-200">Nyalakan Kamera</span> untuk
                  memulai deteksi barang real-time menggunakan model <span className="font-mono text-slate-300">.pt</span> di{' '}
                  <span className="font-mono text-slate-300">{settings.baseUrl}</span>, atau unggah foto uji.
                </p>
                {cameraError && (
                  <p className="mt-3 rounded-lg border border-rose-800/70 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
                    {cameraError}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Bottom Camera Detection Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 px-5 py-3">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={liveDetect}
                  onChange={(e) => setLiveDetect(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 accent-teal-700"
                />
                Deteksi Otomatis ({settings.intervalMs} ms)
              </label>

              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={settings.autoAddToCart}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, autoAddToCart: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-slate-300 accent-teal-700"
                />
                Auto-Tambah ke Keranjang
              </label>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={runDetection}
                disabled={(!cameraActive && !testImageUrl) || isScanning}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <ScanLine className="h-3.5 w-3.5" />
                {isScanning ? 'Memindai...' : 'Scan Sekali'}
              </button>
            </div>
          </div>

          {apiError && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-amber-200 bg-amber-50 px-5 py-2.5 text-xs text-amber-900">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  {apiError} Jalankan:{' '}
                  <code className="font-mono font-medium">
                    uvicorn yolo_api:app --host 0.0.0.0 --port 8001 --reload
                  </code>
                </span>
              </div>
              <button
                type="button"
                onClick={onOpenApiSettings}
                className="font-semibold text-amber-900 underline underline-offset-4 hover:text-amber-700 whitespace-nowrap shrink-0"
              >
                Buka Panduan API
              </button>
            </div>
          )}
        </section>

        {/* Right Column: Detected Products + Cart & Checkout */}
        <aside className="flex flex-col rounded-xl border border-slate-200 bg-white lg:col-span-5 xl:col-span-4">
          {/* Top Half: Detected Products in Camera */}
          <div className="border-b border-slate-200 p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Produk Terdeteksi</h2>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {detections.length} objek · min {Math.round(settings.confidenceThreshold * 100)}%
              </span>
            </div>

            {groupedDetections.length === 0 ? (
              <p className="mt-3 text-xs leading-relaxed text-slate-500">
                Belum ada barang terdeteksi pada frame saat ini. Arahkan barang ke kamera atau tekan{' '}
                <span className="font-medium text-slate-700">Scan Sekali</span>.
              </p>
            ) : (
              <ul className="mt-3 max-h-56 divide-y divide-slate-100 overflow-y-auto">
                {groupedDetections.map((entry) => {
                  const mapped = entry.product;
                  const hasPrice = Boolean(mapped && mapped.price > 0);
                  const accent = getClassColor(entry.className, entry.classId);

                  return (
                    <li
                      key={entry.className}
                      className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-xs"
                            style={{ backgroundColor: accent }}
                            aria-hidden="true"
                          />
                          <p className="truncate text-sm font-medium text-slate-900">
                            {mapped ? mapped.name : formatClassLabel(entry.className)}
                          </p>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 tabular-nums">
                          <span className="font-mono">{entry.className}</span>
                          <span aria-hidden="true">·</span>
                          <span>{Math.round(entry.maxConfidence * 100)}%</span>
                          {entry.count > 1 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{entry.count}x di layar</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          {hasPrice && mapped ? (
                            <span className="font-mono font-medium text-slate-800">
                              {formatRupiah(mapped.price)}
                            </span>
                          ) : (
                            <span className="font-medium text-amber-700">Harga belum diisi</span>
                          )}
                        </div>
                      </div>

                      {hasPrice ? (
                        <button
                          type="button"
                          onClick={() => addDetectionToCart(entry.sample)}
                          className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-teal-800 whitespace-nowrap shrink-0"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Tambah
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onNavigateToProducts(entry.className)}
                          className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800 transition-colors hover:bg-amber-100 whitespace-nowrap shrink-0"
                        >
                          Isi Harga
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Bottom Half: Cart & Checkout */}
          <div className="flex flex-1 flex-col p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShoppingBag className="h-4 w-4 text-slate-700" />
                <h2 className="text-sm font-semibold text-slate-900">Keranjang Kasir</h2>
              </div>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCart([])}
                  className="text-xs font-medium text-rose-600 hover:text-rose-700"
                >
                  Kosongkan
                </button>
              )}
            </div>

            {/* Quick Manual Add from Product Catalog */}
            {products.length > 0 && (
              <div className="mt-3 flex gap-2">
                <select
                  aria-label="Tambah produk manual"
                  value={manualProductId}
                  onChange={(e) => setManualProductId(e.target.value)}
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 focus:border-teal-700 focus:outline-none"
                >
                  <option value="">Tambah manual dari katalog...</option>
                  {products
                    .filter((p) => p.price > 0)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — {formatRupiah(p.price)}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  disabled={!manualProductId}
                  onClick={() => {
                    const p = products.find((x) => x.id === manualProductId);
                    if (p) addProductToCart(p);
                    setManualProductId('');
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  + Pilih
                </button>
              </div>
            )}

            {/* Cart Items List */}
            <div className="mt-3 flex-1 overflow-y-auto">
              {cart.length === 0 ? (
                <div className="flex h-32 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 text-center text-xs text-slate-500">
                  Keranjang kosong. Tambahkan barang dari deteksi kamera atau pilih manual.
                </div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {cart.map((item) => (
                    <li key={item.key} className="flex items-center justify-between gap-2 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-900">{item.name}</p>
                        <p className="font-mono text-xs text-slate-500 tabular-nums">
                          {formatRupiah(item.price)} x {item.quantity}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          aria-label={`Kurangi ${item.name}`}
                          onClick={() => updateCartQty(item.key, -1)}
                          className="flex h-7 w-7 items-center justify-center rounded border border-slate-200 text-slate-700 hover:bg-slate-50"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="w-6 text-center font-mono text-xs font-semibold text-slate-900 tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          aria-label={`Tambah ${item.name}`}
                          onClick={() => updateCartQty(item.key, 1)}
                          className="flex h-7 w-7 items-center justify-center rounded border border-slate-200 text-slate-700 hover:bg-slate-50"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Hapus ${item.name}`}
                          onClick={() =>
                            setCart((prev) => prev.filter((x) => x.key !== item.key))
                          }
                          className="ml-1 flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="w-20 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums shrink-0">
                        {formatRupiah(item.price * item.quantity)}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Payment Summary & Checkout */}
            <div className="mt-4 space-y-3 border-t border-slate-200 pt-4">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>Subtotal</span>
                <span className="font-mono font-medium text-slate-900 tabular-nums">
                  {formatRupiah(subtotal)}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 text-xs text-slate-600">
                <label htmlFor="kasir-discount" className="shrink-0">
                  Diskon (Rp)
                </label>
                <input
                  id="kasir-discount"
                  type="number"
                  min={0}
                  max={subtotal}
                  value={discount || ''}
                  onChange={(e) => setDiscount(Math.max(0, Number(e.target.value) || 0))}
                  placeholder="0"
                  className="w-28 rounded-lg border border-slate-200 px-2.5 py-1 text-right font-mono text-xs text-slate-900 tabular-nums focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between border-t border-slate-200 pt-2.5">
                <span className="text-sm font-semibold text-slate-900">Total Tagihan</span>
                <span className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                  {formatRupiah(total)}
                </span>
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-medium text-slate-700">
                  Metode Pembayaran
                </span>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
                  {(['Tunai', 'QRIS', 'Debit/Kartu'] as PaymentMethod[]).map((method) => (
                    <button
                      key={method}
                      type="button"
                      onClick={() => setPaymentMethod(method)}
                      className={`rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        paymentMethod === method
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {method}
                    </button>
                  ))}
                </div>
              </div>

              {paymentMethod === 'Tunai' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <label htmlFor="amount-paid" className="text-xs font-medium text-slate-700">
                      Uang Diterima
                    </label>
                    <input
                      id="amount-paid"
                      type="number"
                      min={0}
                      value={amountPaidInput}
                      onChange={(e) => setAmountPaidInput(e.target.value)}
                      placeholder={String(total)}
                      className="w-36 rounded-lg border border-slate-200 px-3 py-1.5 text-right font-mono text-sm font-semibold text-slate-900 tabular-nums focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: 'Uang Pas', val: total },
                      { label: 'Rp 20.000', val: 20000 },
                      { label: 'Rp 50.000', val: 50000 },
                      { label: 'Rp 100.000', val: 100000 },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        disabled={total === 0}
                        onClick={() => setAmountPaidInput(String(preset.val))}
                        className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-600">Kembalian</span>
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        parsedAmountPaid >= total ? 'text-emerald-700' : 'text-rose-600'
                      }`}
                    >
                      {parsedAmountPaid >= total
                        ? formatRupiah(change)
                        : `Kurang ${formatRupiah(total - parsedAmountPaid)}`}
                    </span>
                  </div>
                </div>
              )}

              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Catatan transaksi (opsional)"
                className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-800 focus:border-teal-700 focus:outline-none"
              />

              <button
                type="button"
                disabled={!canCheckout}
                onClick={handleCheckout}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
              >
                <CheckCircle2 className="h-4 w-4" />
                Selesaikan & Simpan Transaksi
              </button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
