# Build a client-only Windows archive. Never copy settings, accounts, assets
# from an installed game, Docker files, or firewall helpers into the archive.
[CmdletBinding()]
param(
    [string]$Address,
    [ValidateRange(1,65535)][int]$LoginPort,
    [string]$OutputPath = (Join-Path $PSScriptRoot '..\..\SWG-Web-Client-Windows-x64.zip')
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$license = Join-Path (Split-Path -Parent $node) 'LICENSE'
$OutputPath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputPath)
$includePreset = $PSBoundParameters.ContainsKey('Address')
if ($includePreset -ne $PSBoundParameters.ContainsKey('LoginPort')) {
    throw 'Supply both server settings or omit both to package an unconfigured client.'
}
Push-Location -LiteralPath $root
try {
    & $node -e "if(process.platform!=='win32'||process.arch!=='x64'||parseInt(process.versions.node)<24) process.exit(1)"
    if ($LASTEXITCODE -ne 0) { throw 'The package requires Windows x64 and Node.js 24 or newer.' }
    if ($includePreset) {
        & $node --input-type=module -e "import {destination} from './lib/destination.js'; destination(null,{host:process.argv[1],port:Number(process.argv[2])})" -- $Address $LoginPort
        if ($LASTEXITCODE -ne 0) { throw 'Check the supplied server settings.' }
    }
} finally { Pop-Location }

$files = [ordered]@{
    'runtime/node.exe' = $node
    'runtime/LICENSE' = $license
    'START HERE.txt' = (Join-Path $PSScriptRoot 'Portable.txt')
}
foreach ($name in @(
    'server.js','package.json','README.md','check.js','WebClient.ps1','ChooseGameFolder.ps1','Start Web Client.cmd',
    'Stop Web Client.cmd','Set Game Folder.cmd','Check Server.cmd','tools/seal-rock-trees.mjs',
    'Install HD.cmd','Preview Offline.cmd','tools/hd-library.mjs',
    'node_modules/three/LICENSE','node_modules/three/build/three.core.js','node_modules/three/build/three.module.js'
)) {
    $files[$name] = Join-Path $root $name
}
foreach ($folder in 'lib','public') {
    foreach ($item in (Get-ChildItem -LiteralPath (Join-Path $root $folder) -File)) {
        if ($item.Extension -in '.js','.css','.html','.png','.svg') {
            $files["$folder/$($item.Name)"] = $item.FullName
        }
    }
}
foreach ($file in $files.Values) {
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing client file $file" }
}
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$prefix = 'SWG Web Client/'
# ZipArchiveMode.Create will fail if OutputPath already exists.
$zip = [IO.Compression.ZipFile]::Open($OutputPath, [IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($name in $files.Keys) {
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $files[$name], $prefix + $name) | Out-Null
    }
    if ($includePreset) {
        $preset = [ordered]@{host=$Address; port=$LoginPort} | ConvertTo-Json
        $entry = $zip.CreateEntry($prefix + 'server-address.json')
        $writer = [IO.StreamWriter]::new($entry.Open(), [Text.UTF8Encoding]::new($false))
        try { $writer.WriteLine($preset) } finally { $writer.Dispose() }
    }
} finally { $zip.Dispose() }
Get-Item -LiteralPath $OutputPath | Select-Object FullName, Length
