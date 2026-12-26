@echo off
chcp 65001 >nul
setlocal EnableExtensions
title dsh-model-switch - 一键恢复

if not defined DSH_INSTALL_DIR set "DSH_INSTALL_DIR=D:\DeepSeek Harness"
set "INSTALL_DIR=%DSH_INSTALL_DIR%"
set "APP=%INSTALL_DIR%\DeepSeek Harness.exe"
set "RES=%INSTALL_DIR%\resources"
set "ASAR=%RES%\app.asar"
set "NEW=%RES%\app.asar.new"
set "ORIG=%RES%\app.asar.orig"
set "TOOLS=%~dp0patch"
set "NODE_EXE=D:\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
if not exist "%NODE_EXE%" set "NODE_EXE=node"

echo ================================================================
echo  dsh-model-switch：一键恢复到打补丁之前
echo ================================================================
echo  安装目录 : %INSTALL_DIR%
echo  将要做   : 关闭 DSH -^> 用 app.asar.orig 覆盖 app.asar -^> 校验 -^> 启动
echo.
echo  8 秒后开始，按 Ctrl+C 可取消。
timeout /t 8 /nobreak >nul

if not exist "%ORIG%" goto nobackup
if not exist "%ASAR%" goto missing

echo.
echo [1/4] 关闭 DeepSeek Harness
taskkill /IM "DeepSeek Harness.exe" /T /F >nul 2>nul
timeout /t 4 /nobreak >nul

echo.
echo [2/4] 用备份覆盖 app.asar
set tries=0
:copy
copy /Y "%ORIG%" "%ASAR%" >nul 2>nul
if not errorlevel 1 goto copied
set /a tries=tries+1
if %tries% geq 10 goto locked
timeout /t 2 /nobreak >nul
goto copy

:copied
echo.
echo [3/4] 校验还原结果
"%NODE_EXE%" "%TOOLS%\verify-asar.cjs" "%ASAR%" --expect-backup
if errorlevel 1 goto verifyfail

echo.
echo [4/4] 重新启动 DeepSeek Harness
start "" "%APP%"
echo.
echo ------------------------------------------------------------------
echo  已恢复：app.asar 与打补丁之前逐字节一致，供应商行上的开关消失了。
echo  插件本身还在（设置里的状态文件也还在），不影响使用；
echo  想彻底去掉，可在「设置 - 插件」里停用 dsh-model-switch。
echo ------------------------------------------------------------------
pause
exit /b 0

:nobackup
echo.
echo 没有找到备份文件：
echo   %ORIG%
echo 说明这台机器上还没应用过补丁，或者备份被删掉了。
echo 如果 DSH 现在起不来而备份又不在，需要重新安装 DSH。
echo.
pause
exit /b 1

:locked
echo.
echo 覆盖失败：app.asar 仍被占用。请手动结束 DeepSeek Harness 后再运行一次。
echo.
pause
exit /b 1

:verifyfail
echo.
echo 还原后的 app.asar 与备份哈希不一致，请再运行一次本文件；
echo 仍然失败的话，手动把 %ORIG% 复制为 %ASAR%。
echo.
pause
exit /b 1

:missing
echo.
echo 找不到 %ASAR%，请确认 DSH 安装目录没有被移动。
echo.
pause
exit /b 1
