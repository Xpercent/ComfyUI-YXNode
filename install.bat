@echo off
setlocal
set "DEST=D:\AI\ComfyUI\custom_nodes\ComfyUI-YXNode"
python "%~dp0scripts\install.py" "%DEST%"
exit /b %errorlevel%
