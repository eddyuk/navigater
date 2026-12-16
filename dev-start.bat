@echo off
setlocal
cd /d "%~dp0"

if not exist node_modules (
  echo [navigater] First run: installing dependencies...
  call npm install
  if errorlevel 1 goto :fail
)

if not exist web\dist (
  echo [navigater] Building web UI...
  call npm run build
  if errorlevel 1 goto :fail
)

echo [navigater] Starting server on http://localhost:8080 ...
start "navigater-server" /min cmd /c "npm start"

rem Wait up to ~15s for the server to accept connections.
powershell -NoProfile -Command "for($i=0;$i -lt 30;$i++){try{Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8080/api/auth/status -TimeoutSec 1|Out-Null;exit 0}catch{Start-Sleep -Milliseconds 500}};exit 1"
if errorlevel 1 (
  echo [navigater] Server did not respond in time - check the navigater-server window.
  goto :end
)

echo [navigater] Opening http://localhost:8080 in your browser.
start "" http://localhost:8080
echo [navigater] Running. Use dev-stop.bat to stop.
goto :end

:fail
echo [navigater] Setup failed. See output above.

:end
endlocal