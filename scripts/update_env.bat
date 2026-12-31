@echo off
setlocal
chcp 65001 > nul
cd /d "%~dp0.."

echo "==========================================="
echo "=== Updating Project Dependencies       ==="
echo "==========================================="
echo.

set "PYTHON_EXE=.venv\Scripts\python.exe"
if not exist "%PYTHON_EXE%" (
    python3.13.exe -m venv .venv || exit /b 1
)
"%PYTHON_EXE%" -c "import sys; sys.exit(sys.version_info[:2] != (3, 13))"
if errorlevel 1 (
    echo [FAILED] .venv must use Python 3.13.
    exit /b 1
)
echo Using Python:
"%PYTHON_EXE%" --version

echo.
echo Installing requirements...
"%PYTHON_EXE%" -m pip install -r requirements.txt
if errorlevel 1 (
    echo [FAILED] Dependency installation failed with code %errorlevel%.
    pause
    exit /b %errorlevel%
)

echo.
echo Checking deep-translator...
"%PYTHON_EXE%" -m pip list | findstr "deep-translator"

echo.
echo Update completed.
pause
