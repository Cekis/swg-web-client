@echo off
setlocal DisableDelayedExpansion
pushd "%~dp0" || exit /b 1
echo Open the local link below in your browser. Press Ctrl+C here to stop.
if exist "runtime\node.exe" (
    "runtime\node.exe" "server.js" --preview-only
) else (
    node.exe "server.js" --preview-only
)
set "RESULT=%ERRORLEVEL%"
popd
if not "%RESULT%"=="0" pause
exit /b %RESULT%
