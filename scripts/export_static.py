"""Collect data and export a static site for Cloudflare Pages hosting.

Produces site/ with the full web frontend plus data/dashboard.json and
data/info.json. The frontend automatically serves these files in read-only
static mode when no backend API is reachable, so phones can browse the
dashboard over HTTPS without the PC being online.
"""
import json
import os
import shutil
import sys

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BASE_DIR)  # allow importing main/web_server/app from project root

from main import run_market_pipeline
from web_server import dashboard, system_info, load_watchlists, WEB_DIR
from app.collectors.price_series import collect_price_series

SITE_DIR = os.path.join(BASE_DIR, 'site')


def main(collect=True):
    if collect:
        w = load_watchlists()
        import config.settings as settings
        settings.STRATEGY_CONFIG['otc_funds']['codes'] = w['funds']
        run_market_pipeline()
        collect_price_series(w)

    if os.path.exists(SITE_DIR):
        shutil.rmtree(SITE_DIR)
    shutil.copytree(WEB_DIR, SITE_DIR)
    os.makedirs(os.path.join(SITE_DIR, 'data'), exist_ok=True)
    with open(os.path.join(SITE_DIR, 'data', 'dashboard.json'), 'w', encoding='utf-8') as f:
        json.dump(dashboard(), f, ensure_ascii=False)
    with open(os.path.join(SITE_DIR, 'data', 'info.json'), 'w', encoding='utf-8') as f:
        json.dump(system_info(), f, ensure_ascii=False)

    # Sync assets into the Worker (password-gated hosting on workers.dev).
    worker_public = os.path.join(BASE_DIR, 'worker', 'public')
    if os.path.exists(worker_public):
        shutil.rmtree(worker_public)
    shutil.copytree(SITE_DIR, worker_public)
    print(f'[OK] Static site exported to {SITE_DIR} and synced to worker/public')


if __name__ == '__main__':
    import sys
    main(collect='--no-collect' not in sys.argv)
