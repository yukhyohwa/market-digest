@echo off
chcp 65001 > nul
cd /d "%~dp0.."
echo ==========================================
echo   Market Digest - collect and publish
echo   static site to Cloudflare Pages
echo ==========================================
".venv\Scripts\python.exe" -B scripts\export_static.py
if errorlevel 1 (
    echo [FAILED] Data collection/export failed.
    exit /b 1
)
cd worker
wrangler deploy
cd ..
