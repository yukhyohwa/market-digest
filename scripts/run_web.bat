@echo off
chcp 65001 > nul
cd /d "%~dp0.."
echo ==========================================
echo   Market Digest PWA
echo   Local:  http://127.0.0.1:8000
echo   LAN:    http://^<this-pc-ip^>:8000  (phone on same Wi-Fi)
echo ==========================================
".venv\Scripts\python.exe" -B web_server.py
pause
