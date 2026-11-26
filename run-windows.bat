@echo off
cd /d "%~dp0"
if "%HOST_PASSCODE%"=="" set /p HOST_PASSCODE=Enter lecturer passcode (12+ characters): 
if "%HOST_PASSCODE%"=="" (echo HOST_PASSCODE required & exit /b 1)
if not exist .venv (py -m venv .venv)
call .venv\Scripts\activate.bat
python -m pip install -r requirements.txt
echo QUIZ ORBIT IS LIVE
 echo Host dashboard: http://localhost:8765/host
python -c "from app import detect_lan_ip, PUBLIC_BASE_URL; ip=detect_lan_ip(); print('Phone join address: ' + (PUBLIC_BASE_URL or ('http://' + ip + ':8765' if ip else 'set PUBLIC_BASE_URL')))"
uvicorn app:app --host 0.0.0.0 --port 8765
pause
