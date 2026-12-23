@echo off
rem WinFleet Agent: bam dup de chay. Dong cua so nay de dung agent.
chcp 65001 >nul
cd /d "%~dp0"
title WinFleet Agent
if not exist "node\node.exe" (
  echo Thieu node\node.exe. Hay giai nen lai toan bo file zip.
  pause
  exit /b 1
)
rem Bo giam sat: chay agent, tu chay lai khi treo, tu doi sang ban moi khi Master yeu cau cap nhat.
"node\node.exe" "launcher\launcher.mjs" --config "%~dp0agent.config.json"
echo.
echo Agent da dung. Bam phim bat ky de dong cua so.
pause >nul
