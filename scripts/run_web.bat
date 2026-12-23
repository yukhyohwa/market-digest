@echo off
chcp 65001 > nul
cd /d %~dp0\..
echo ==========================================
echo   Market Digest PWA
echo   Local:  http://127.0.0.1:8000
echo   LAN:    http://^<this-pc-ip^>:8000  (phone on same Wi-Fi)
echo ==========================================
if exist "C:\ProgramData\miniconda3\python.exe" (
    "C:\ProgramData\miniconda3\python.exe" web_server.py
) else (
    python web_server.py
)
pause
