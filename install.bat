@echo off
setlocal
set "DEST=D:\AI\ComfyUI\custom_nodes\ComfyUI-YXNode"
set "SOURCE=%~dp0"
if "%SOURCE:~-1%"=="\" set "SOURCE=%SOURCE:~0,-1%"

powershell -NoProfile -ExecutionPolicy Bypass -Command "$d='%DEST%'; $s='%~dp0'; if ($s -match '\\\\$') {$s = $s.Substring(0, $s.Length-1)}; if (Test-Path $d) { Remove-Item -Recurse -Force $d }; Copy-Item -Path $s -Destination $d -Recurse; Get-ChildItem -Path $d -Recurse -Directory | Where-Object { $_.Name -in '.git','__pycache__','output' } | Remove-Item -Recurse -Force"
if errorlevel 1 goto :fail

echo Installed ComfyUI-YXNode.
exit /b 0

:fail
echo Install failed.
exit /b 1
