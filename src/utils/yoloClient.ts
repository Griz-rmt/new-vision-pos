import type { ApiSettings, DetectionResult, PtClassEntry, PtModelInfo } from '../types/pos';

function buildUrl(baseUrl: string, path: string): string {
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  const cleanPath = path.trim().startsWith('/') ? path.trim() : `/${path.trim()}`;
  return `${cleanBase}${cleanPath}`;
}

export interface HealthCheckResult {
  online: boolean;
  message: string;
  modelName?: string;
  classesCount?: number;
}

export async function checkYoloHealth(settings: ApiSettings): Promise<HealthCheckResult> {
  const candidates = [
    buildUrl(settings.baseUrl, settings.healthPath),
    buildUrl(settings.baseUrl, settings.classesPath),
    buildUrl(settings.baseUrl, '/'),
  ];

  for (const url of candidates) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const res = await fetch(url, { method: 'GET', signal: controller.signal });
      clearTimeout(timer);

      if (res.ok) {
        let modelName: string | undefined;
        let classesCount: number | undefined;
        try {
          const data = await res.json();
          if (typeof data?.model === 'string') modelName = data.model;
          if (typeof data?.model_name === 'string') modelName = data.model_name;
          if (Array.isArray(data?.classes)) classesCount = data.classes.length;
          else if (data?.names && typeof data.names === 'object') {
            classesCount = Array.isArray(data.names) ? data.names.length : Object.keys(data.names).length;
          }
        } catch {
          // Plain text health response is fine
        }
        return {
          online: true,
          message: `Terhubung ke ${settings.baseUrl}`,
          modelName,
          classesCount,
        };
      }
    } catch {
      // Try next fallback route
    }
  }

  return {
    online: false,
    message: `Tidak dapat menjangkau ${settings.baseUrl}. Pastikan server uvicorn berjalan dan CORS diaktifkan.`,
  };
}

export function normalizeApiClasses(payload: unknown): PtClassEntry[] {
  const raw =
    (payload && typeof payload === 'object' && !Array.isArray(payload)
      ? ((payload as Record<string, unknown>).classes ??
         (payload as Record<string, unknown>).names ??
         (payload as Record<string, unknown>).data ??
         (payload as Record<string, unknown>).labels)
      : payload) ?? payload;

  if (Array.isArray(raw)) {
    const out: PtClassEntry[] = [];
    raw.forEach((item, idx) => {
      if (typeof item === 'string' && item.trim()) {
        out.push({ id: idx, name: item.trim() });
      } else if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        const name = String(rec.name ?? rec.class_name ?? rec.label ?? '').trim();
        const id = typeof rec.id === 'number' ? rec.id : typeof rec.class_id === 'number' ? rec.class_id : idx;
        if (name) out.push({ id, name });
      }
    });
    return out.sort((a, b) => a.id - b.id);
  }

  if (raw && typeof raw === 'object') {
    const out: PtClassEntry[] = [];
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      const id = Number.parseInt(k, 10);
      if (!Number.isNaN(id) && typeof v === 'string' && v.trim()) {
        out.push({ id, name: v.trim() });
      }
    }
    return out.sort((a, b) => a.id - b.id);
  }

  return [];
}

export async function fetchClassesFromApi(settings: ApiSettings): Promise<PtModelInfo> {
  const url = buildUrl(settings.baseUrl, settings.classesPath);
  const res = await fetch(url, { method: 'GET' });
  if (!res.ok) {
    throw new Error(`Endpoint ${url} mengembalikan status ${res.status}`);
  }
  const json = await res.json();
  const classes = normalizeApiClasses(json);
  if (classes.length === 0) {
    throw new Error('Respons server tidak berisi daftar kelas yang dikenali (classes / names).');
  }

  const fileName =
    typeof json?.model === 'string'
      ? json.model
      : typeof json?.model_name === 'string'
        ? json.model_name
        : 'Model Lokal (:8001)';

  return {
    fileName,
    fileSize: 0,
    loadedAt: new Date().toISOString(),
    classes,
    task: typeof json?.task === 'string' ? json.task : 'detect',
    imgsz: typeof json?.imgsz === 'number' ? json.imgsz : undefined,
    source: 'api',
  };
}

function normalizeBbox(
  rawItem: Record<string, unknown>,
  frameWidth: number,
  frameHeight: number
): [number, number, number, number] {
  const safeW = frameWidth > 0 ? frameWidth : 640;
  const safeH = frameHeight > 0 ? frameHeight : 480;

  const normalizePair = (x1: number, y1: number, x2: number, y2: number): [number, number, number, number] => {
    const isNormalized = x1 <= 1.05 && y1 <= 1.05 && x2 <= 1.05 && y2 <= 1.05 && (x2 > 0 || y2 > 0);
    const nx1 = isNormalized ? x1 : x1 / safeW;
    const ny1 = isNormalized ? y1 : y1 / safeH;
    const nx2 = isNormalized ? x2 : x2 / safeW;
    const ny2 = isNormalized ? y2 : y2 / safeH;
    return [
      Math.max(0, Math.min(1, nx1)),
      Math.max(0, Math.min(1, ny1)),
      Math.max(0, Math.min(1, nx2)),
      Math.max(0, Math.min(1, ny2)),
    ];
  };

  const arr = rawItem.xyxyn ?? rawItem.bbox ?? rawItem.box ?? rawItem.xyxy ?? rawItem.coords;
  if (Array.isArray(arr) && arr.length >= 4) {
    return normalizePair(Number(arr[0]), Number(arr[1]), Number(arr[2]), Number(arr[3]));
  }

  const xywh = rawItem.xywh ?? rawItem.xywhn;
  if (Array.isArray(xywh) && xywh.length >= 4) {
    const cx = Number(xywh[0]);
    const cy = Number(xywh[1]);
    const w = Number(xywh[2]);
    const h = Number(xywh[3]);
    return normalizePair(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2);
  }

  if (arr && typeof arr === 'object' && !Array.isArray(arr)) {
    const b = arr as Record<string, unknown>;
    if ('x1' in b && 'y1' in b && 'x2' in b && 'y2' in b) {
      return normalizePair(Number(b.x1), Number(b.y1), Number(b.x2), Number(b.y2));
    }
    if ('xmin' in b && 'ymin' in b && 'xmax' in b && 'ymax' in b) {
      return normalizePair(Number(b.xmin), Number(b.ymin), Number(b.xmax), Number(b.ymax));
    }
    if ('x' in b && 'y' in b && 'width' in b && 'height' in b) {
      const x = Number(b.x);
      const y = Number(b.y);
      return normalizePair(x, y, x + Number(b.width), y + Number(b.height));
    }
  }

  if ('x1' in rawItem && 'y1' in rawItem && 'x2' in rawItem && 'y2' in rawItem) {
    return normalizePair(Number(rawItem.x1), Number(rawItem.y1), Number(rawItem.x2), Number(rawItem.y2));
  }

  return [0.1, 0.1, 0.4, 0.4];
}

export function normalizeDetections(
  payload: unknown,
  frameWidth: number,
  frameHeight: number,
  confidenceThreshold: number
): DetectionResult[] {
  const list = Array.isArray(payload)
    ? payload
    : payload && typeof payload === 'object'
      ? ((payload as Record<string, unknown>).detections ??
         (payload as Record<string, unknown>).predictions ??
         (payload as Record<string, unknown>).results ??
         (payload as Record<string, unknown>).boxes ??
         (payload as Record<string, unknown>).data ??
         [])
      : [];

  if (!Array.isArray(list)) return [];

  const detections: DetectionResult[] = [];
  list.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const rec = item as Record<string, unknown>;
    const rawConf = Number(rec.confidence ?? rec.conf ?? rec.score ?? 1);
    const confidence = rawConf > 1 ? rawConf / 100 : rawConf;
    if (confidence < confidenceThreshold) return;

    const className = String(
      rec.class_name ?? rec.className ?? rec.label ?? rec.name ?? rec.class ?? `class_${rec.class_id ?? idx}`
    ).trim();

    const rawId = rec.class_id ?? rec.classId ?? rec.cls ?? rec.id;
    const classId = typeof rawId === 'number' ? rawId : typeof rawId === 'string' && /^\d+$/.test(rawId) ? Number.parseInt(rawId, 10) : null;

    const bbox = normalizeBbox(rec, frameWidth, frameHeight);

    detections.push({
      id: `${className}-${idx}-${Math.round(bbox[0] * 1000)}`,
      classId,
      className,
      confidence,
      bbox,
    });
  });

  return detections;
}

export async function detectFrameWithApi(
  blob: Blob,
  dataUrl: string,
  frameWidth: number,
  frameHeight: number,
  settings: ApiSettings
): Promise<DetectionResult[]> {
  const url = new URL(buildUrl(settings.baseUrl, settings.detectPath));
  url.searchParams.set('conf', String(settings.confidenceThreshold));

  let res: Response;
  if (settings.payloadFormat === 'base64') {
    res = await fetch(url.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        image: dataUrl,
        conf: settings.confidenceThreshold,
      }),
    });
  } else {
    const formData = new FormData();
    formData.append('file', blob, 'frame.jpg');
    formData.append('conf', String(settings.confidenceThreshold));
    res = await fetch(url.toString(), {
      method: 'POST',
      body: formData,
    });
  }

  if (!res.ok) {
    throw new Error(`Deteksi gagal (${res.status} ${res.statusText})`);
  }

  const json = await res.json();
  return normalizeDetections(json, frameWidth, frameHeight, settings.confidenceThreshold);
}

export const YOLO_API_PY_TEMPLATE = `# Simpan sebagai yolo_api.py lalu jalankan:
# pip install fastapi uvicorn ultralytics python-multipart pillow
# uvicorn yolo_api:app --host 0.0.0.0 --port 8001 --reload

import io
from fastapi import FastAPI, File, UploadFile, Query
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image
from ultralytics import YOLO

MODEL_PATH = "best.pt"  # Ganti dengan path model .pt hasil training Anda
model = YOLO(MODEL_PATH)

app = FastAPI(title="VisionPos YOLO API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/health")
def health():
    return {
        "status": "ok",
        "model": MODEL_PATH,
        "classes": [model.names[i] for i in sorted(model.names.keys())],
    }

@app.get("/classes")
def get_classes():
    return {
        "model": MODEL_PATH,
        "names": model.names,
        "classes": [
            {"id": int(k), "name": str(v)}
            for k, v in sorted(model.names.items())
        ],
    }

@app.post("/detect")
async def detect(
    file: UploadFile = File(...),
    conf: float = Query(0.45, ge=0.05, le=0.99),
):
    raw = await file.read()
    image = Image.open(io.BytesIO(raw)).convert("RGB")
    width, height = image.size

    results = model.predict(image, conf=conf, verbose=False)
    detections = []

    for r in results:
        if r.boxes is None:
            continue
        for box in r.boxes:
            cls_id = int(box.cls[0].item())
            score = float(box.conf[0].item())
            x1, y1, x2, y2 = box.xyxyn[0].tolist()
            detections.append({
                "class_id": cls_id,
                "class_name": str(model.names.get(cls_id, f"class_{cls_id}")),
                "confidence": round(score, 4),
                "bbox": [x1, y1, x2, y2],
                "frame_size": [width, height],
            })

    return {"detections": detections}
`;
