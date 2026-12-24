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
rem Bo giam sat: chay agent, tu chay lai khi treo/sap, tu doi sang ban moi khi Master yeu cau cap nhat.
"node\node.exe" "launcher\launcher.mjs" --config "%~dp0agent.config.json"
set CODE=%ERRORLEVEL%
echo.
rem Goi y theo ma thoat: 1 dang ky/danh tinh, 2 cau hinh/thieu ban agent, 3 da co agent khac chay.
if not "%CODE%"=="0" echo Agent dung do loi, ma %CODE%. Goi y:
if "%CODE%"=="1" echo   - Dang ky khong thanh cong hoac thieu danh tinh: xin ma enroll moi tren Master roi chay lai.
if "%CODE%"=="2" echo   - Loi file cau hinh agent.config.json hoac thieu ban agent: giai nen lai toan bo file zip.
if "%CODE%"=="3" echo   - Da co mot cua so agent khac dang chay tren may nay. Dung cua so do, khong chay hai agent.
if not "%CODE%"=="0" if not "%CODE%"=="1" if not "%CODE%"=="2" if not "%CODE%"=="3" echo   - Loi khong ro: chup man hinh cua so nay gui quan tri.
echo Agent da dung. Bam phim bat ky de dong cua so.
pause >nul
