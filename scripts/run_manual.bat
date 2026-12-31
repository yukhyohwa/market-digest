@echo off
chcp 65001 > nul
cd /d "%~dp0.."

echo ===========================================
echo === Market Digest: Manual Run           ===
echo ===========================================
echo.

".venv\Scripts\python.exe" -B main.py

if errorlevel 1 (
    echo.
    echo [FAILED] Market Digest exited with code %errorlevel%.
    pause
    exit /b %errorlevel%
)

echo.
echo Process completed at %date% %time%
pause
