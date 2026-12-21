@echo off
setlocal DisableDelayedExpansion
pushd "%~dp0" || exit /b 1
if exist "runtime\node.exe" (
    "runtime\node.exe" "tools\hd-library.mjs" --menu
) else (
    node.exe "tools\hd-library.mjs" --menu
)
set "RESULT=%ERRORLEVEL%"
popd
pause
exit /b %RESULT%
