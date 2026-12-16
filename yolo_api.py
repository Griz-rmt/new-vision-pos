# ==============================================================================
# VISIONPOS – FastAPI Backend (YOLO + SQLite)
#
# Install:
#   pip install fastapi uvicorn python-multipart ultralytics pillow
#
# Jalankan:
#   uvicorn yolo_api:app --host 0.0.0.0 --port 8001 --reload
#
# Endpoint YOLO:
#   GET  /health        → { status, model, classes_count }
#   GET  /classes       → { status, classes, count, model }
#   POST /detect        → multipart file=<image>, confidence=<float>
#
# Endpoint Produk (SQLite):
#   GET    /products            → list semua produk
#   POST   /products            → tambah / update produk
#   DELETE /products/{id}       → hapus produk
#   POST   /products/reset      → reset ke default 14 produk
#
# Endpoint Transaksi (SQLite):
#   GET  /transactions          → list semua transaksi (max 500)
#   GET  /transactions/{id}     → detail 1 transaksi
#   POST /transactions          → simpan transaksi baru
# ==============================================================================

import time
import os
import io
from typing import Optional, Any

from fastapi import FastAPI, File, Form, UploadFile, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from PIL import Image

import db  # ← modul db.py yang baru kita buat

# ─────────────────────────────────────────────────────────────────────────────
# App Instance & CORS
# ─────────────────────────────────────────────────────────────────────────────

app = FastAPI(
    title="VisionPOS API",
    description="YOLO inferensi + SQLite persistence untuk kasir otomatis AI",
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ─────────────────────────────────────────────────────────────────────────────
# Startup: inisialisasi database
# ─────────────────────────────────────────────────────────────────────────────

@app.on_event("startup")
async def startup_event():
    db.init_db()
    print("[VisionPOS API] ✅ Database SQLite siap di:", db.DB_PATH)


# ─────────────────────────────────────────────────────────────────────────────
# Pydantic Schemas
# ─────────────────────────────────────────────────────────────────────────────

class ProductIn(BaseModel):
    id: str
    name: str
    category: str = ""
    price: int = 0
    barcode: str = ""
    yoloClass: str
    description: str = ""


class CartItemIn(BaseModel):
    product: dict[str, Any]
    quantity: int = 1
    addedMethod: str = "manual"
    detectedConfidence: Optional[float] = None


class TransactionIn(BaseModel):
    id: str
    transactionNumber: str
    timestamp: int
    items: list[CartItemIn]
    subtotal: int
    tax: int
    discount: int
    total: int
    paymentMethod: str
    amountPaid: int
    change: int
    cashierName: str = "Kasir 01"


# ─────────────────────────────────────────────────────────────────────────────
# YOLO – Model Singleton
# ─────────────────────────────────────────────────────────────────────────────

_MODEL_CANDIDATES = ("best.pt", "my_model.pt", "model.pt")
_FALLBACK_MODEL = "best.pt"


def _resolve_model_path() -> str:
    """Pilih model: env YOLO_MODEL_PATH → kandidat di folder project → yolov8n.pt."""
    env_path = os.environ.get("YOLO_MODEL_PATH", "").strip()
    if env_path:
        return env_path
    for candidate in _MODEL_CANDIDATES:
        if os.path.exists(candidate):
            return candidate
    return _FALLBACK_MODEL


_yolo_model = None
_model_path: str = _resolve_model_path()
_model_loaded: bool = False
_model_error: Optional[str] = None


def get_model():
    global _yolo_model, _model_loaded, _model_error, _model_path
    if _model_loaded:
        return _yolo_model
    try:
        from ultralytics import YOLO  # type: ignore
        if _model_path == _FALLBACK_MODEL:
            _model_error = (
                f"⚠️  Model kustom ({' / '.join(_MODEL_CANDIDATES)}) tidak ditemukan. "
                f"Fallback ke {_FALLBACK_MODEL}."
            )
            print(f"[VisionPOS API] {_model_error}")
        elif not os.path.exists(_model_path):
            _model_error = (
                f"⚠️  '{_model_path}' tidak ditemukan. "
                f"Fallback ke {_FALLBACK_MODEL}. "
                "Letakkan best.pt / my_model.pt / model.pt di folder project."
            )
            print(f"[VisionPOS API] {_model_error}")
            _model_path = _FALLBACK_MODEL
        _yolo_model = YOLO(_model_path)
        print(f"[VisionPOS API] ✅ Model '{_model_path}' dimuat — {len(_yolo_model.names)} kelas")
        _model_loaded = True
    except ImportError:
        _model_error = "ultralytics tidak terinstall. Jalankan: pip install ultralytics"
        print(f"[VisionPOS API] ❌ {_model_error}")
    except Exception as exc:
        _model_error = str(exc)
        print(f"[VisionPOS API] ❌ Gagal memuat model: {_model_error}")
    return _yolo_model


# ─────────────────────────────────────────────────────────────────────────────
# Health Check
# ─────────────────────────────────────────────────────────────────────────────

@app.get("/", tags=["Health"])
@app.get("/health", tags=["Health"])
async def health():
    model = get_model()
    if model is None:
        return JSONResponse(
            status_code=503,
            content={"status": "error", "model": _model_path,
                     "error": _model_error or "Model gagal dimuat", "classes_count": 0},
        )
    return {"status": "ok", "model": _model_path,
            "classes_count": len(model.names), "warning": _model_error}


# ─────────────────────────────────────────────────────────────────────────────
# YOLO – GET /classes
# ─────────────────────────────────────────────────────────────────────────────

@app.get("/classes", tags=["YOLO"])
async def get_classes():
    model = get_model()
    if model is None:
        raise HTTPException(status_code=503, detail=_model_error or "Model YOLO belum siap.")
    return {"status": "ok", "classes": model.names, "count": len(model.names),
            "model": _model_path, "warning": _model_error}


# ─────────────────────────────────────────────────────────────────────────────
# YOLO – POST /detect
# ─────────────────────────────────────────────────────────────────────────────

@app.post("/detect", tags=["YOLO"])
async def detect(
    file: UploadFile = File(...),
    confidence: float = Form(default=0.5),
):
    model = get_model()
    if model is None:
        raise HTTPException(status_code=503, detail=_model_error or "Model YOLO belum siap.")

    if file.content_type not in ("image/jpeg", "image/png", "image/webp", "image/bmp"):
        raise HTTPException(status_code=415,
                            detail=f"Tipe file tidak didukung: {file.content_type}.")

    try:
        raw = await file.read()
        img = Image.open(io.BytesIO(raw)).convert("RGB")
        img_w, img_h = img.size
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Gagal membaca gambar: {exc}")

    t0 = time.monotonic()
    try:
        results = model.predict(source=img, conf=float(confidence), verbose=False)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Inferensi gagal: {exc}")
    latency_ms = round((time.monotonic() - t0) * 1000)

    detections = []
    for r in results:
        for box in r.boxes:
            cls_id = int(box.cls[0])
            x1, y1, x2, y2 = box.xyxy[0].tolist()
            detections.append({
                "class": model.names[cls_id],
                "confidence": round(float(box.conf[0]), 4),
                "bbox": [
                    round(y1 / img_h, 6),
                    round(x1 / img_w, 6),
                    round(y2 / img_h, 6),
                    round(x2 / img_w, 6),
                ],
            })

    return {"status": "ok", "count": len(detections),
            "latencyMs": latency_ms, "modelVersion": _model_path,
            "detections": detections}


# ─────────────────────────────────────────────────────────────────────────────
# Products – CRUD
# ─────────────────────────────────────────────────────────────────────────────

@app.get("/products", tags=["Products"])
async def list_products():
    """Kembalikan semua produk dari database SQLite."""
    return db.get_all_products()


@app.post("/products", tags=["Products"], status_code=201)
async def create_or_update_product(body: ProductIn):
    """Buat produk baru atau update jika id sudah ada (upsert)."""
    try:
        saved = db.upsert_product(body.model_dump())
        return saved
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.delete("/products/{product_id}", tags=["Products"])
async def remove_product(product_id: str):
    """Hapus produk berdasarkan id."""
    deleted = db.delete_product(product_id)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Produk '{product_id}' tidak ditemukan.")
    return {"status": "deleted", "id": product_id}


@app.post("/products/reset", tags=["Products"])
async def reset_products():
    """Hapus semua produk dan kembalikan ke 14 produk default."""
    products = db.reset_products_to_default()
    return {"status": "reset", "count": len(products), "products": products}


# ─────────────────────────────────────────────────────────────────────────────
# Transactions – CRUD
# ─────────────────────────────────────────────────────────────────────────────

@app.get("/transactions", tags=["Transactions"])
async def list_transactions(limit: int = 500):
    """Kembalikan daftar transaksi terbaru (default max 500)."""
    return db.get_all_transactions(limit=limit)


@app.get("/transactions/{trx_id}", tags=["Transactions"])
async def get_transaction(trx_id: str):
    """Kembalikan detail satu transaksi beserta cart items-nya."""
    trx = db.get_transaction_by_id(trx_id)
    if trx is None:
        raise HTTPException(status_code=404, detail=f"Transaksi '{trx_id}' tidak ditemukan.")
    return trx


@app.post("/transactions", tags=["Transactions"], status_code=201)
async def create_transaction(body: TransactionIn):
    """Simpan transaksi baru ke SQLite (dipanggil setelah kasir selesai)."""
    # Cek duplikat
    existing = db.get_transaction_by_id(body.id)
    if existing:
        raise HTTPException(status_code=409,
                            detail=f"Transaksi '{body.id}' sudah ada.")
    try:
        saved = db.save_transaction(body.model_dump())
        return saved
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


# ─────────────────────────────────────────────────────────────────────────────
# Entry Point
# ─────────────────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    import uvicorn  # type: ignore
    uvicorn.run("yolo_api:app", host="0.0.0.0", port=8001, reload=True, log_level="info")
