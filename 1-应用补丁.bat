@echo off
chcp 65001 >nul
setlocal EnableExtensions
title dsh-model-switch - 应用补丁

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
echo  dsh-model-switch
echo  在「设置 - 模型」里给每个供应商行加一个总开关：
echo  关掉后它的模型从所有选模型入口消失，配置和 API Key 都保留。
echo ================================================================
echo  安装目录 : %INSTALL_DIR%
echo  将要做   : 生成补丁包 -^> 备份原版 -^> 关闭 DSH -^> 替换 -^> 重新启动
echo  注意     : 当前会话会被中断；重新打开后会话记录仍在，可以接着聊。
echo.
echo  8 秒后开始，按 Ctrl+C 可取消。
timeout /t 8 /nobreak >nul

if not exist "%ASAR%" goto missing
if not exist "%TOOLS%\patch-asar.cjs" goto missing

echo.
echo [1/6] 生成补丁包 app.asar.new
"%NODE_EXE%" "%TOOLS%\patch-asar.cjs" --install-dir "%INSTALL_DIR%"
if errorlevel 1 goto failed
if not exist "%NEW%" goto nothing

echo.
echo [2/6] 关闭 DeepSeek Harness
taskkill /IM "DeepSeek Harness.exe" /T /F >nul 2>nul
timeout /t 4 /nobreak >nul

echo.
echo [3/6] 备份原版 app.asar
"%NODE_EXE%" "%TOOLS%\backup-asar.cjs" --install-dir "%INSTALL_DIR%"
if errorlevel 1 goto failed

echo.
echo [4/6] 替换 app.asar
set tries=0
:swap
move /Y "%NEW%" "%ASAR%" >nul 2>nul
if not exist "%NEW%" goto swapped
set /a tries=tries+1
if %tries% geq 10 goto locked
timeout /t 2 /nobreak >nul
goto swap

:swapped
echo.
echo [5/6] 校验新 app.asar
"%NODE_EXE%" "%TOOLS%\verify-asar.cjs" "%ASAR%" --expect-patched
if errorlevel 1 goto restorefail

echo.
echo [6/6] 重新启动 DeepSeek Harness
start "" "%APP%"
echo.
echo ------------------------------------------------------------------
echo  完成。打开「设置 - 模型」：每个供应商行右侧会多一个滑块开关。
echo  想撤销：双击同目录的 2-一键恢复.bat。
echo  补丁报告：%TOOLS%\patch-report.json
echo ------------------------------------------------------------------
pause
exit /b 0

:nothing
echo.
echo 没有生成 app.asar.new，原因见上面的输出。
echo 通常是：这份 app.asar 已经打过补丁，或补丁工具拒绝了当前版本。
echo.
pause
exit /b 1

:locked
echo.
echo 替换失败：app.asar 仍被占用。请手动结束 DeepSeek Harness 后再运行一次。
echo 已经生成好的 %NEW% 不会丢，重跑时会直接复用。
echo.
pause
exit /b 1

:restorefail
echo.
echo 校验失败：新 app.asar 内容与预期不一致，正在自动还原原版 ...
copy /Y "%ORIG%" "%ASAR%" >nul
start "" "%APP%"
echo 已还原并重新启动。请把上面的报错发给我。
echo.
pause
exit /b 1

:missing
echo.
echo 找不到必要的文件：
echo   %ASAR%
echo   %TOOLS%\patch-asar.cjs
echo 请确认 DSH 安装目录与插件目录没有被移动。
echo.
pause
exit /b 1

:failed
echo.
echo 补丁没有应用（上面有具体原因）。app.asar 未被修改。
echo.
pause
exit /b 1
