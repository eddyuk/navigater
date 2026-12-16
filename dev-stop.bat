@echo off
setlocal
set FOUND=0

rem Kill whatever is listening on the NaviGater ports (server 8080, optional vite dev 5173).
for %%P in (8080 5173) do (
  for /f "tokens=5" %%i in ('netstat -ano -p tcp ^| findstr "LISTENING" ^| findstr ":%%P "') do (
    echo [navigater] Stopping process %%i on port %%P
    taskkill /F /PID %%i >nul 2>&1
    set FOUND=1
  )
)

if "%FOUND%"=="0" echo [navigater] Nothing was running on ports 8080/5173.
echo [navigater] Stopped.
endlocal