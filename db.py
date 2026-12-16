"""
db.py — VisionPOS SQLite Database Module
=========================================
Menyediakan koneksi SQLite dan helper CRUD untuk:
  - products    : katalog produk
  - transactions: header transaksi
  - cart_items  : baris item per transaksi

File database dibuat otomatis di: visionpos.db (root project)
"""

import sqlite3
import json
import os
from contextlib import contextmanager
from typing import Optional

DB_PATH = os.environ.get("VISIONPOS_DB_PATH", "visionpos.db")


# ─────────────────────────────────────────────────────────────────────────────
# Connection helper
# ─────────────────────────────────────────────────────────────────────────────

@contextmanager
def get_conn():
    """Context manager: buka koneksi SQLite, commit/rollback otomatis."""
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row          # akses kolom via nama
    conn.execute("PRAGMA journal_mode=WAL") # aman untuk concurrent reads
    conn.execute("PRAGMA foreign_keys=ON")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


# ─────────────────────────────────────────────────────────────────────────────
# Schema bootstrap — dipanggil sekali saat startup
# ─────────────────────────────────────────────────────────────────────────────

def init_db():
    """Buat tabel jika belum ada, lalu seed produk default."""
    with get_conn() as conn:
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS products (
                id          TEXT PRIMARY KEY,
                name        TEXT NOT NULL,
                category    TEXT NOT NULL DEFAULT '',
                price       INTEGER NOT NULL DEFAULT 0,
                barcode     TEXT NOT NULL DEFAULT '',
                yolo_class  TEXT NOT NULL UNIQUE,
                description TEXT NOT NULL DEFAULT '',
                created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
            );

            CREATE TABLE IF NOT EXISTS transactions (
                id                 TEXT PRIMARY KEY,
                transaction_number TEXT NOT NULL UNIQUE,
                timestamp          INTEGER NOT NULL,
                subtotal           INTEGER NOT NULL DEFAULT 0,
                tax                INTEGER NOT NULL DEFAULT 0,
                discount           INTEGER NOT NULL DEFAULT 0,
                total              INTEGER NOT NULL DEFAULT 0,
                payment_method     TEXT NOT NULL DEFAULT 'cash',
                amount_paid        INTEGER NOT NULL DEFAULT 0,
                change_amount      INTEGER NOT NULL DEFAULT 0,
                cashier_name       TEXT NOT NULL DEFAULT 'Kasir 01',
                created_at         TEXT NOT NULL DEFAULT (datetime('now','localtime'))
            );

            CREATE TABLE IF NOT EXISTS cart_items (
                id                   INTEGER PRIMARY KEY AUTOINCREMENT,
                transaction_id       TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
                product_id           TEXT NOT NULL,
                product_name         TEXT NOT NULL,
                product_price        INTEGER NOT NULL,
                product_category     TEXT NOT NULL DEFAULT '',
                product_barcode      TEXT NOT NULL DEFAULT '',
                product_yolo_class   TEXT NOT NULL DEFAULT '',
                quantity             INTEGER NOT NULL DEFAULT 1,
                added_method         TEXT NOT NULL DEFAULT 'manual',
                detected_confidence  REAL
            );

            CREATE INDEX IF NOT EXISTS idx_cart_trx ON cart_items(transaction_id);
            CREATE INDEX IF NOT EXISTS idx_trx_ts  ON transactions(timestamp DESC);
        """)

    _seed_default_products()


def _seed_default_products():
    """Masukkan 14 produk bawaan hanya jika tabel products masih kosong."""
    defaults = [
        ("prod_indomie_goreng",   "Indomie Mi Goreng Original 85g",         "Makanan Instan",      3500,  "8998866200234", "indomie_goreng",   "Mi instan goreng legendaris dengan bumbu rempah pilihan"),
        ("prod_oreo_box",         "Oreo Original Vanilla Box 123g",          "Biskuit & Snack",    11500,  "7622210741290", "oreo_box",         "Biskuit cokelat lapis krim vanila gurih renyah"),
        ("prod_cadbury_fingers",  "Cadbury Dairy Milk Fingers 114g",         "Cokelat & Manisan",  24000,  "5000168012345", "cadbury_fingers",  "Biskuit renyah berbalut cokelat susu lembut khas Cadbury"),
        ("prod_cup_noodles",      "Nissin Cup Noodles Seafood 75g",          "Makanan Instan",     14500,  "8888012345678", "cup_noodles",      "Mi instan cup dengan topping sayur dan seafood lezat"),
        ("prod_maggi_noodles",    "Maggi Chicken Noodles 2-Minute 77g",      "Makanan Instan",      6000,  "8901058852899", "maggi_noodles",    "Mi instan kuah kaldu ayam lezat"),
        ("prod_loacker_wafer",    "Loacker Quadratini Wafer 125g",           "Biskuit & Snack",    32000,  "8000380005702", "loacker_wafer",    "Wafer kubus renyah khas Italia dengan krim cokelat premium"),
        ("prod_choco_leibniz",    "Bahlsen Choco Leibniz Milk 125g",         "Biskuit & Snack",    28500,  "4017100378008", "choco_leibniz",    "Biskuit mentega dengan lempengan cokelat susu tebal"),
        ("prod_tortilla_wraps",   "Old El Paso Tortilla Wraps 8s",           "Bahan Roti & Wrap",  38000,  "046000288881",  "tortilla_wraps",   "Tortilla gandum lembut siap santap untuk taco & burrito"),
        ("prod_coca_cola",        "Coca-Cola Kaleng 330ml",                  "Minuman Dingin",      8000,  "8886008101053", "coca_cola",        "Minuman berkarbonasi rasa kola yang menyegarkan"),
        ("prod_sanpellegrino_can","Sanpellegrino Aranciata Kaleng 330ml",    "Minuman Dingin",     22000,  "8002270014234", "sanpellegrino_can","Minuman sari buah jeruk Italia berkarbonasi alami"),
        ("prod_nestea_lemon",     "Nestea Lemon Iced Tea Botol 500ml",       "Minuman Teh",         7500,  "8992761002345", "nestea_lemon",     "Teh rasa lemon segar penyejuk dahaga"),
        ("prod_evian_water",      "Evian Natural Mineral Water 500ml",       "Air Mineral",        18500,  "3068320114086", "evian_water",      "Air mineral alami pegunungan Alpen Perancis"),
        ("prod_green_tea",        "Ito En Oi Ocha Green Tea 500ml",          "Minuman Teh",        14000,  "4901085089347", "green_tea",        "Teh hijau tanpa gula autentik khas Jepang"),
        ("prod_sparkling_water",  "S.Pellegrino Sparkling Water 500ml",      "Air Mineral",        25000,  "8002270018553", "sparkling_water",  "Air mineral berkarbonasi alami dari sumber San Pellegrino Terme"),
    ]

    with get_conn() as conn:
        existing = conn.execute("SELECT COUNT(*) FROM products").fetchone()[0]
        if existing > 0:
            return  # sudah ada data, skip seed
        conn.executemany(
            """INSERT OR IGNORE INTO products
               (id, name, category, price, barcode, yolo_class, description)
               VALUES (?,?,?,?,?,?,?)""",
            defaults,
        )
        print(f"[DB] ✅ Seeded {len(defaults)} produk default ke {DB_PATH}")


# ─────────────────────────────────────────────────────────────────────────────
# Products CRUD
# ─────────────────────────────────────────────────────────────────────────────

def row_to_product(row: sqlite3.Row) -> dict:
    return {
        "id":          row["id"],
        "name":        row["name"],
        "category":    row["category"],
        "price":       row["price"],
        "barcode":     row["barcode"],
        "yoloClass":   row["yolo_class"],
        "description": row["description"],
    }


def get_all_products() -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM products ORDER BY category, name"
        ).fetchall()
    return [row_to_product(r) for r in rows]


def get_product_by_id(product_id: str) -> Optional[dict]:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT * FROM products WHERE id = ?", (product_id,)
        ).fetchone()
    return row_to_product(row) if row else None


def upsert_product(data: dict) -> dict:
    """Buat produk baru atau update yang sudah ada (berdasarkan id)."""
    with get_conn() as conn:
        conn.execute(
            """INSERT INTO products (id, name, category, price, barcode, yolo_class, description)
               VALUES (:id, :name, :category, :price, :barcode, :yoloClass, :description)
               ON CONFLICT(id) DO UPDATE SET
                 name        = excluded.name,
                 category    = excluded.category,
                 price       = excluded.price,
                 barcode     = excluded.barcode,
                 yolo_class  = excluded.yolo_class,
                 description = excluded.description""",
            data,
        )
    return get_product_by_id(data["id"])


def delete_product(product_id: str) -> bool:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM products WHERE id = ?", (product_id,))
    return cur.rowcount > 0


def reset_products_to_default() -> list[dict]:
    """Hapus semua produk custom lalu re-seed default."""
    with get_conn() as conn:
        conn.execute("DELETE FROM products")
    _seed_default_products()
    return get_all_products()


# ─────────────────────────────────────────────────────────────────────────────
# Transactions CRUD
# ─────────────────────────────────────────────────────────────────────────────

def row_to_transaction(row: sqlite3.Row, items: list[dict]) -> dict:
    return {
        "id":                row["id"],
        "transactionNumber": row["transaction_number"],
        "timestamp":         row["timestamp"],
        "subtotal":          row["subtotal"],
        "tax":               row["tax"],
        "discount":          row["discount"],
        "total":             row["total"],
        "paymentMethod":     row["payment_method"],
        "amountPaid":        row["amount_paid"],
        "change":            row["change_amount"],
        "cashierName":       row["cashier_name"],
        "items":             items,
    }


def row_to_cart_item(row: sqlite3.Row) -> dict:
    return {
        "product": {
            "id":          row["product_id"],
            "name":        row["product_name"],
            "price":       row["product_price"],
            "category":    row["product_category"],
            "barcode":     row["product_barcode"],
            "yoloClass":   row["product_yolo_class"],
            "description": "",
        },
        "quantity":           row["quantity"],
        "addedMethod":        row["added_method"],
        "detectedConfidence": row["detected_confidence"],
    }


def _fetch_items_for_transaction(conn: sqlite3.Connection, trx_id: str) -> list[dict]:
    rows = conn.execute(
        "SELECT * FROM cart_items WHERE transaction_id = ?", (trx_id,)
    ).fetchall()
    return [row_to_cart_item(r) for r in rows]


def get_all_transactions(limit: int = 500) -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM transactions ORDER BY timestamp DESC LIMIT ?", (limit,)
        ).fetchall()
        result = []
        for row in rows:
            items = _fetch_items_for_transaction(conn, row["id"])
            result.append(row_to_transaction(row, items))
    return result


def get_transaction_by_id(trx_id: str) -> Optional[dict]:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT * FROM transactions WHERE id = ?", (trx_id,)
        ).fetchone()
        if not row:
            return None
        items = _fetch_items_for_transaction(conn, trx_id)
    return row_to_transaction(row, items)


def save_transaction(data: dict) -> dict:
    """
    Simpan transaksi + cart_items ke SQLite.
    data mengikuti shape Transaction dari frontend TypeScript.
    """
    with get_conn() as conn:
        conn.execute(
            """INSERT INTO transactions
               (id, transaction_number, timestamp, subtotal, tax, discount,
                total, payment_method, amount_paid, change_amount, cashier_name)
               VALUES (:id, :transactionNumber, :timestamp, :subtotal, :tax,
                       :discount, :total, :paymentMethod, :amountPaid, :change, :cashierName)""",
            data,
        )
        for item in data.get("items", []):
            prod = item["product"]
            conn.execute(
                """INSERT INTO cart_items
                   (transaction_id, product_id, product_name, product_price,
                    product_category, product_barcode, product_yolo_class,
                    quantity, added_method, detected_confidence)
                   VALUES (?,?,?,?,?,?,?,?,?,?)""",
                (
                    data["id"],
                    prod["id"],
                    prod["name"],
                    prod["price"],
                    prod.get("category", ""),
                    prod.get("barcode", ""),
                    prod.get("yoloClass", ""),
                    item["quantity"],
                    item.get("addedMethod", "manual"),
                    item.get("detectedConfidence"),
                ),
            )

    return get_transaction_by_id(data["id"])
