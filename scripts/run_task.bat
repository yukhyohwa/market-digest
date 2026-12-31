@echo off
chcp 65001 > nul
cd /d "%~dp0.."
if not exist output mkdir output

echo [%date% %time%] Starting Automated Market Digest...

".venv\Scripts\python.exe" -B main.py >> output\task_scheduler_log.txt 2>&1

set "TASK_EXIT_CODE=%errorlevel%"
if not "%TASK_EXIT_CODE%"=="0" (
    echo [%date% %time%] Task failed with exit code %TASK_EXIT_CODE%.>> output\task_scheduler_log.txt
) else (
    echo [%date% %time%] Task completed successfully.>> output\task_scheduler_log.txt
)
exit /b %TASK_EXIT_CODE%
