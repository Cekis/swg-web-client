@echo off
setlocal DisableDelayedExpansion
set "NoDefaultCurrentDirectoryInExePath=1"
if not defined SystemRoot exit /b 1
pushd "%~dp0" || exit /b 1
set "NODE_EXE="
if exist "runtime\node.exe" (
    set "NODE_EXE=%~dp0runtime\node.exe"
) else (
    for /f "delims=" %%I in ('^""%SystemRoot%\System32\where.exe" "$PATH:node.exe"^" 2^>nul') do if not defined NODE_EXE set "NODE_EXE=%%I"
)
if not defined NODE_EXE (
    echo Could not find node.exe on PATH.
    echo Install Node.js 24 or newer from https://nodejs.org/ or use the Windows package, which includes it.
    popd
    pause
    exit /b 1
)
"%NODE_EXE%" "tools\hd-library.mjs" --menu
set "RESULT=%ERRORLEVEL%"
popd
pause
exit /b %RESULT%
