@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0" || goto missing
if not exist "bpmn2graphml\__main__.py" (
    popd
    goto missing
)

set "launcher=py -3"
%launcher% -c "import sys, tkinter; sys.exit(sys.version_info < (3, 10))" >nul 2>&1
if not errorlevel 1 goto launch
set "launcher=python"
%launcher% -c "import sys, tkinter; sys.exit(sys.version_info < (3, 10))" >nul 2>&1
if not errorlevel 1 goto launch

popd
echo 请安装 Python 3.10 或更高版本，包含 Tkinter（Tcl/Tk），并确保 py 或 python 命令可用。
goto failed

:launch
%launcher% -m bpmn2graphml
if errorlevel 1 (
    popd
    echo 工具箱启动或运行失败，请检查上方的错误信息。
    goto failed
)
popd
exit /b 0

:missing
echo 请先完整解压项目，并将此文件保留在与 bpmn2graphml 文件夹同级的目录中。

:failed
pause
exit /b 1
