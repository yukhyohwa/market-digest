"""Unified yfinance price collector for the PWA.

Collects indices / commodities / forex / stocks from data/watchlists.json
into the price_series table (90-day daily history, rewritten per symbol on
each run so charts are complete from the first launch).

The legacy collectors and their daily tables are untouched; this table only
feeds the web dashboard.
"""
from datetime import datetime

import yfinance as yf

from app.core.db import get_db_connection, init_db


def normalize_symbol(code):
    """A-share 6-digit codes get a Yahoo suffix; everything else passes through."""
    if code.isdigit() and len(code) == 6:
        return code + ('.SS' if code.startswith('6') else '.SZ')
    return code


def ensure_table(conn):
    conn.execute('''
        CREATE TABLE IF NOT EXISTS price_series (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            symbol TEXT,
            name TEXT,
            category TEXT,
            unit TEXT,
            price REAL,
            date TEXT,
            timestamp DATETIME
        )
    ''')
    # One row per symbol per day; enables INSERT OR REPLACE incremental updates
    # and permanent history retention (required for 1-year+ trends).
    conn.execute('''
        CREATE UNIQUE INDEX IF NOT EXISTS idx_price_series_symbol_date
        ON price_series (symbol, date)
    ''')


def collect_price_series(watchlists):
    """Fetch 3 months of daily closes for every watched symbol and store them."""
    init_db()
    conn = get_db_connection()
    ensure_table(conn)
    jobs = []
    for cat in ('indices', 'commodities', 'forex'):
        for it in watchlists.get(cat, []):
            jobs.append((it['symbol'], it['name'], cat, it.get('unit', ''), it.get('scale', 1.0)))
    for s in watchlists.get('stocks', []):
        sym = normalize_symbol(s['code'])
        jobs.append((sym, s.get('name') or s['code'], 'stock', '', 1.0))

    ts = datetime.now().isoformat()
    for symbol, name, cat, unit, scale in jobs:
        try:
            # Backfill up to 2 years; INSERT OR REPLACE refreshes recent rows
            # while older history is kept forever (no deletes).
            hist = yf.Ticker(symbol).history(period='2y')
            if hist.empty:
                print(f'[price_series] No data for {symbol}')
                continue
            for idx, row in hist.iterrows():
                conn.execute(
                    'INSERT OR REPLACE INTO price_series'
                    ' (symbol, name, category, unit, price, date, timestamp)'
                    ' VALUES (?, ?, ?, ?, ?, ?, ?)',
                    (symbol, name, cat, unit, round(float(row['Close']) * scale, 6),
                     idx.strftime('%Y-%m-%d'), ts))
            print(f'[price_series] {symbol}: {len(hist)} rows')
        except Exception as exc:
            print(f'[price_series] Error fetching {symbol}: {exc}')
    conn.commit()
    conn.close()


if __name__ == '__main__':
    import json
    import os
    path = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
                        'data', 'watchlists.json')
    with open(path, 'r', encoding='utf-8') as f:
        collect_price_series(json.load(f))
