@echo off
cd /d "%~dp0"
if not exist "node_modules\electron\dist\electron.exe" (
  echo Instalando o Media Player pela primeira vez...
  call npm install
)
start "" "node_modules\electron\dist\electron.exe" .
