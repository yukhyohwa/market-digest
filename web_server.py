"""Market Digest PWA backend.

Serves the web app plus a JSON API backed by real data:
- price_series (yfinance history) for indices / commodities / forex / stocks
- fund_otc_limits / economic_calendar / bond_issuance from the legacy collectors
- data/watchlists.json for user-managed watchlists & positions (seeded from
  the collectors' config and settings.STRATEGY_CONFIG on first run)

Run: python web_server.py  →  http://127.0.0.1:8000 (LAN: http://<pc-ip>:8000)
"""
import json
import os
import threading
from datetime import datetime

import matplotlib
# Collectors draw charts with matplotlib; a GUI backend in a background
# thread crashes the whole process on Windows. Force headless Agg.
matplotlib.use('Agg')

from fastapi import FastAPI, UploadFile
from fastapi.staticfiles import StaticFiles

from app.core.db import get_db_connection, init_db, DB_PATH
from app.collectors.price_series import collect_price_series, normalize_symbol, ensure_table

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, 'data')
WEB_DIR = os.path.join(BASE_DIR, 'web')
WATCHLISTS_PATH = os.path.join(DATA_DIR, 'watchlists.json')
REFRESH_MIN_INTERVAL = 30 * 60  # seconds; opening the app more often reuses data


# ---------------- watchlists ----------------
def default_watchlists():
    """Seed from the real collector configs and settings (incl. the 10 QDII codes)."""
    from app.collectors.market_indices import TICKERS
    from app.collectors.forex import YF_FOREX_TICKERS
    from config.settings import STRATEGY_CONFIG
    idx_cn = {'000001.SS': '上证指数', '^GSPC': '标普500', '^NDX': '纳斯达克100', '^FTSE': '英国富时100'}
    forex_cn = {'CNY=X': '美元/人民币', 'JPYCNY=X': '日元/人民币', 'GBPCNY=X': '英镑/人民币',
                '^TNX': '美债10年收益率'}
    return {
        'indices': [{'symbol': s, 'name': idx_cn.get(s, i['name']), 'unit': ''}
                    for s, i in TICKERS.items()],
        'commodities': [{'symbol': 'GC=F', 'name': '黄金', 'unit': '$/oz'},
                        {'symbol': 'BZ=F', 'name': '布伦特原油', 'unit': '$/桶'}],
        'forex': [{'symbol': s, 'name': forex_cn.get(s, n),
                   'unit': '%' if s == '^TNX' else '', 'scale': 1.0}
                  for s, n in YF_FOREX_TICKERS.items()],
        'funds': list(STRATEGY_CONFIG.get('otc_funds', {}).get('codes', [])),
        'stocks': [],
    }


def load_watchlists():
    if not os.path.exists(WATCHLISTS_PATH):
        save_watchlists(default_watchlists())
    with open(WATCHLISTS_PATH, 'r', encoding='utf-8') as f:
        return json.load(f)


def save_watchlists(w):
    os.makedirs(DATA_DIR, exist_ok=True)
    with open(WATCHLISTS_PATH, 'w', encoding='utf-8') as f:
        json.dump(w, f, ensure_ascii=False, indent=2)


# ---------------- db helpers ----------------
def query(sql, args=()):
    conn = get_db_connection()
    ensure_table(conn)
    try:
        cur = conn.execute(sql, args)
        cols = [d[0] for d in cur.description]
        return [dict(zip(cols, r)) for r in cur.fetchall()]
    finally:
        conn.close()


def get_series(symbol):
    rows = query('SELECT date, price FROM price_series WHERE symbol = ? ORDER BY date', (symbol,))
    # Up to ~19 months of daily points; the frontend crops 1M/3M/6M/1Y by date.
    return [{'date': r['date'], 'value': r['price']} for r in rows[-400:]]


def latest_date(table):
    rows = query(f'SELECT MAX(date) AS d FROM {table}')
    return rows[0]['d'] if rows else None


def change_pct(series):
    if len(series) < 2:
        return 0.0
    a, b = series[-2]['value'], series[-1]['value']
    return round((b - a) / a * 100, 2) if a else 0.0


# ---------------- refresh pipeline (background, throttled) ----------------
refresh_state = {'running': False, 'last_run': None, 'last_error': None}


def do_refresh():
    try:
        w = load_watchlists()
        # Inject the user-managed fund codes into the legacy collector config.
        import config.settings as settings
        settings.STRATEGY_CONFIG['otc_funds']['codes'] = w['funds']
        from main import run_market_pipeline
        run_market_pipeline()
        collect_price_series(w)
        # 经济日历是时效性数据：只保留近 3 个月，更旧的定期清掉。
        conn = get_db_connection()
        conn.execute("DELETE FROM economic_calendar WHERE date < date('now', '-3 months')")
        conn.commit()
        conn.close()
        refresh_state['last_error'] = None
    except Exception as exc:
        refresh_state['last_error'] = str(exc)
    finally:
        refresh_state['running'] = False
        refresh_state['last_run'] = datetime.now().isoformat()


app = FastAPI(title='Market Digest')


@app.post('/api/refresh')
def refresh(force: bool = False):
    if refresh_state['running']:
        return {'status': 'running'}
    if not force and refresh_state['last_run']:
        elapsed = (datetime.now() - datetime.fromisoformat(refresh_state['last_run'])).total_seconds()
        if elapsed < REFRESH_MIN_INTERVAL:
            return {'status': 'skipped', 'seconds_remaining': int(REFRESH_MIN_INTERVAL - elapsed)}
    refresh_state['running'] = True
    threading.Thread(target=do_refresh, daemon=True).start()
    return {'status': 'started'}


@app.get('/api/refresh/status')
def refresh_status():
    return refresh_state


# ---------------- dashboard ----------------
WEEK_CN = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']


def funds_section(w):
    from app.core.arb_reporter import get_previous_otc_status
    d = latest_date('fund_otc_limits')
    rows = query('SELECT * FROM fund_otc_limits WHERE date = ?', (d,)) if d else []
    by_code = {r['fund_id']: r for r in rows}
    all_funds, changed = [], []
    for code in w['funds']:  # keep the user's watchlist order
        r = by_code.get(code)
        if not r:
            # Newly added code with no collected data yet: show it immediately.
            all_funds.append({'code': code, 'name': '（待采集）', 'nav': None,
                              'applyStatus': '待采集，下次刷新后更新'})
            continue
        all_funds.append({'code': code, 'name': r['fund_name'], 'nav': r['nav'],
                          'applyStatus': r['apply_status']})
        prev = get_previous_otc_status(code, d)
        if prev and prev != r['apply_status']:
            changed.append({'code': code, 'name': r['fund_name'],
                            'from': prev, 'to': r['apply_status']})
    return all_funds, changed


def calendar_groups():
    d = latest_date('economic_calendar')
    rows = query('SELECT * FROM economic_calendar WHERE date = ? ORDER BY event_time', (d,)) if d else []
    now = datetime.now().strftime('%Y-%m-%d %H:%M')
    today = datetime.now().strftime('%Y-%m-%d')
    groups = {}
    for r in rows:
        day = (r['event_time'] or '')[:10]
        groups.setdefault(day, []).append({
            'time': (r['event_time'] or '')[11:16], 'region': r['country'],
            'impact': r['impact'], 'title': r['title'],
            'forecast': r['forecast'] or '-', 'previous': r['previous'] or '-',
            'done': (r['event_time'] or '') < now})
    out = []
    for day in sorted(groups):
        dt = datetime.strptime(day, '%Y-%m-%d')
        label = '今天' if day == today else WEEK_CN[dt.weekday()]
        out.append({'date': day, 'label': label, 'events': groups[day]})
    return out


def bonds_list():
    d = latest_date('bond_issuance')
    rows = query('SELECT * FROM bond_issuance WHERE date = ?', (d,)) if d else []
    return [{'code': r['bond_code'], 'name': r['bond_name'],
             'subscriptionDate': r['subscription_date'], 'listingDate': r['listing_date']}
            for r in rows]


def build_highlights(changed, cal_groups, bonds, market):
    out = []
    for c in changed:
        out.append({'icon': '🔴', 'text': f"QDII {c['code']} 申购状态变化：{c['from']} → {c['to']}",
                    'tab': 'funds'})
    if cal_groups and cal_groups[0]['date'] == datetime.now().strftime('%Y-%m-%d'):
        for e in cal_groups[0]['events']:
            if e['impact'] == 'High' and not e['done']:
                out.append({'icon': '⚡', 'text': f"今日 {e['time']} {e['title']}（高影响）", 'tab': 'calendar'})
                break
    for b in bonds:
        out.append({'icon': '🆕', 'text': f"今日新债：{b['name']}（{b['code']}）", 'tab': None})
    for it in market['indices']:
        p = change_pct(it['series'])
        if abs(p) >= 1.5:
            out.append({'icon': '📈', 'text': f"{it['name']} 最新变动 {p:+.2f}%", 'tab': 'market'})
    if not out:
        out.append({'icon': '✅', 'text': '今日无异常，各模块数据正常', 'tab': None})
    return out


@app.get('/api/dashboard')
def dashboard():
    w = load_watchlists()
    market = {}
    for cat in ('indices', 'commodities', 'forex'):
        market[cat] = [{'id': it['symbol'], 'name': it['name'], 'unit': it.get('unit', ''),
                        'series': get_series(it['symbol'])} for it in w[cat]]
    funds_all, funds_changed = funds_section(w)
    cal = calendar_groups()
    bonds = bonds_list()
    stocks = []
    for s in w['stocks']:
        sym = normalize_symbol(s['code'])
        stocks.append({'code': s['code'], 'name': s.get('name') or s['code'],
                       'cost': s.get('cost'), 'shares': s.get('shares'),
                       'currency': '¥' if sym.endswith(('.SS', '.SZ')) else '$',
                       'series': get_series(sym)})
    ts = query('SELECT MAX(timestamp) AS t FROM price_series')
    updated = (ts[0]['t'] or '')[:16].replace('T', ' ') if ts else ''
    return {
        'updatedAt': updated,
        'refreshRunning': refresh_state['running'],
        'market': market,
        'funds': {'all': funds_all, 'changed': funds_changed},
        'calendar': cal,
        'bonds': bonds,
        'stocks': stocks,
        'highlights': build_highlights(funds_changed, cal, bonds, market),
    }


# ---------------- watchlist / position management ----------------
SECTIONS = ('indices', 'commodities', 'forex', 'funds', 'stocks')


@app.post('/api/list/{section}')
def edit_list(section: str, payload: dict):
    from fastapi import HTTPException
    if section not in SECTIONS:
        raise HTTPException(404, 'unknown section')
    action = payload.get('action')
    item = payload.get('item') or {}
    w = load_watchlists()

    if section == 'funds':
        code = str(item.get('code', '')).strip()
        if not code:
            raise HTTPException(400, 'code required')
        if action == 'add':
            if code not in w['funds']:
                w['funds'].append(code)
        elif action == 'remove':
            w['funds'] = [c for c in w['funds'] if c != code]
    elif section == 'stocks':
        code = str(item.get('code', '')).strip().upper()
        if not code:
            raise HTTPException(400, 'code required')
        if action == 'add':  # upsert (also used for editing positions)
            w['stocks'] = [s for s in w['stocks'] if s['code'] != code]
            w['stocks'].append({'code': code, 'name': item.get('name') or code,
                                'cost': item.get('cost'), 'shares': item.get('shares')})
        elif action == 'remove':
            w['stocks'] = [s for s in w['stocks'] if s['code'] != code]
    else:
        symbol = str(item.get('symbol', '')).strip()
        if not symbol:
            raise HTTPException(400, 'symbol required')
        if action == 'add':
            if not any(i['symbol'] == symbol for i in w[section]):
                w[section].append({'symbol': symbol, 'name': item.get('name') or symbol,
                                   'unit': item.get('unit', ''),
                                   'scale': 1.0})
        elif action == 'remove':
            w[section] = [i for i in w[section] if i['symbol'] != symbol]

    save_watchlists(w)
    return {'ok': True}


# ---------------- backup export / import & system info ----------------
@app.get('/api/system/info')
def system_info():
    w = load_watchlists()
    size = os.path.getsize(DB_PATH) if os.path.exists(DB_PATH) else 0
    rows = query('SELECT COUNT(*) AS n FROM price_series')
    return {
        'dbSizeMB': round(size / 1048576, 2),
        'seriesRows': rows[0]['n'] if rows else 0,
        'indices': len(w['indices']), 'commodities': len(w['commodities']),
        'forex': len(w['forex']), 'funds': len(w['funds']), 'stocks': len(w['stocks']),
        'lastRun': refresh_state['last_run'],
        'dbPath': DB_PATH,
    }


@app.get('/api/backup/export')
def backup_export():
    """Download a zip with watchlists.json + a consistent SQLite snapshot."""
    import tempfile
    import zipfile
    from fastapi.responses import FileResponse
    load_watchlists()  # ensure the config file exists
    ts = datetime.now().strftime('%Y%m%d-%H%M%S')
    tmpdir = tempfile.mkdtemp(prefix='md_backup_')
    snapshot = os.path.join(tmpdir, 'finance_data.db')
    conn = get_db_connection()
    conn.execute("VACUUM INTO ?", (snapshot,))  # consistent snapshot, safe during use
    conn.close()
    zip_path = os.path.join(tmpdir, f'market-digest-backup-{ts}.zip')
    with zipfile.ZipFile(zip_path, 'w', zipfile.ZIP_DEFLATED) as z:
        z.write(snapshot, 'finance_data.db')
        z.write(WATCHLISTS_PATH, 'watchlists.json')
    return FileResponse(zip_path, filename=f'market-digest-backup-{ts}.zip',
                        media_type='application/zip')


@app.post('/api/backup/import')
async def backup_import(file: UploadFile):
    """Restore a backup zip. Current data is auto-archived before overwriting."""
    import io
    import shutil
    import zipfile
    from fastapi import HTTPException
    content = await file.read()
    if len(content) > 50 * 1024 * 1024:
        raise HTTPException(400, '备份文件过大（限 50MB）')
    try:
        z = zipfile.ZipFile(io.BytesIO(content))
    except zipfile.BadZipFile:
        raise HTTPException(400, '不是有效的 zip 备份文件')
    names = set(z.namelist())
    if 'finance_data.db' not in names or 'watchlists.json' not in names:
        raise HTTPException(400, '备份包必须包含 finance_data.db 与 watchlists.json')

    # Auto-archive current data so an accidental import can be rolled back.
    ts = datetime.now().strftime('%Y%m%d-%H%M%S')
    pre = os.path.join(DATA_DIR, 'backups', 'pre-import-' + ts)
    os.makedirs(pre, exist_ok=True)
    if os.path.exists(DB_PATH):
        shutil.copy2(DB_PATH, os.path.join(pre, 'finance_data.db'))
    if os.path.exists(WATCHLISTS_PATH):
        shutil.copy2(WATCHLISTS_PATH, os.path.join(pre, 'watchlists.json'))

    with open(DB_PATH, 'wb') as f:
        f.write(z.read('finance_data.db'))
    with open(WATCHLISTS_PATH, 'wb') as f:
        f.write(z.read('watchlists.json'))
    return {'ok': True, 'preImportBackup': pre}


app.mount('/', StaticFiles(directory=WEB_DIR, html=True), name='web')


if __name__ == '__main__':
    init_db()
    import uvicorn
    uvicorn.run(app, host='0.0.0.0', port=8000)


