param([Parameter(Mandatory)][string]$Version)
$ErrorActionPreference = 'Stop'
$files = Resolve-Path 'release/files'
$name = "TexelGX-$Version-win-x64.exe"
$echoName = "Echo-$Version-win-x64.exe"
if (@(Get-ChildItem -Force $files).Count -ne 3) { throw 'Expected two executables and checksum file' }
$checksums = Get-Content "$files/SHA256SUMS.txt"
if ($checksums.Count -ne 2) { throw 'Expected two checksums' }
foreach ($file in $name,$echoName) {
    $hash = (Get-FileHash "$files/$file").Hash
    if ($checksums -notcontains "$hash  $file") { throw "Invalid checksum for $file" }
}
$work = New-Item -ItemType Directory -Path (Join-Path $env:RUNNER_TEMP ([guid]::NewGuid()))
$env:DOTNET_BUNDLE_EXTRACT_BASE_DIR = Join-Path $work 'Extracted'
$exe = Copy-Item "$files/$name" $work -PassThru
if ($exe.VersionInfo.FileVersion -ne "$Version.0") { throw "Wrong EXE version: $($exe.VersionInfo.FileVersion)" }
if ($exe.VersionInfo.ProductName -cne 'Texel GX') { throw "Wrong product name: $($exe.VersionInfo.ProductName)" }

# Only the downloaded EXE is in this directory. No build output is on the search path.
$app = Start-Process $exe.FullName -WorkingDirectory $work -PassThru
try {
    for ($i=0; $i -lt 120; $i++) {
        Start-Sleep -Milliseconds 500
        $app.Refresh()
        if ($app.HasExited) { throw "Texel GX exited during startup with $($app.ExitCode)" }
        if ($app.MainWindowTitle -ceq 'Texel GX') { break }
    }
    if ($app.MainWindowTitle -cne 'Texel GX') { throw 'Texel GX window did not appear' }
    $compiler = Get-ChildItem $env:DOTNET_BUNDLE_EXTRACT_BASE_DIR -Recurse -Filter 'DolphinDotNet.Assets.exe'
    if (@($compiler).Count -ne 1) { throw 'Missing bundled asset compiler' }
    $root = $compiler.DirectoryName
    if (Get-ChildItem $root -Recurse -File -Include '*.zip','*.cs','*.csproj','*.jsx','*.map') {
        throw 'Source archive or source files found inside the Windows release'
    }
    if ((Get-Content "$root/Notices/DolphinDotNet.txt" -Raw) -notmatch 'https://github\.com/capz/DolphinDotNet/archive/[0-9a-f]{40}\.zip') {
        throw 'Missing link to the exact compiler revision'
    }
    foreach ($asset in 'web/index.html','web/enamel.png','web/face.png','WebView2Loader.dll','Notices/three.txt','DolphinDotNet-LICENSE.txt') {
        if (!(Test-Path (Join-Path $root $asset))) { throw "Missing $asset" }
    }
    if (!(Get-Content "$root/web/index.html" -Raw -Encoding utf8).Contains('<title>Texel GX · Model editor</title>')) {
        throw 'Unexpected title in the bundled editor'
    }
    $image = New-Object System.Drawing.Bitmap 8,8
    try { $image.Save("$work/test.png", [System.Drawing.Imaging.ImageFormat]::Png) }
    finally { $image.Dispose() }
    & $compiler.FullName texture "$work/test.png" "$work/test.dndtex"
    if ($LASTEXITCODE -ne 0 -or !(Test-Path "$work/test.dndtex")) { throw 'Texture compilation failed' }
    Write-Host "Texel GX $Version launched and compiled a texture from the single EXE."
} finally {
    if (!$app.HasExited) { $app.Kill($true) }
}

$folder = New-Item -ItemType Directory -Path (Join-Path $work 'Audio')
$audio = Copy-Item "$files/$echoName" $folder -PassThru
if ($audio.VersionInfo.FileVersion -ne "$Version.0") { throw 'Wrong Echo version' }
# Original 64-frame stereo fixture from tests/generate_audio_fixtures.py in the SDK.
$adx = Join-Path $folder 'Loop example.adx'
[IO.File]::WriteAllBytes($adx, [Convert]::FromBase64String('gAAAPAISBAIAAFYiAAAAQAH0AwAAAAAAAAAAAQAAAAMAAAAAAAAAKAAAAAAAAAAAAAAAAAAAAAAAAChjKUNSSQAAEvgAAAAAAAAAAAAAAAAAAAAAEvgAAAAAAAAAAAAAAAAAAAAAEvgAAAAAAAAAAAAAAAAAAAAAEvgAAAAAAAAAAAAAAAAAAA=='))
$editor = Start-Process $audio.FullName -ArgumentList "--smoke `"$adx`"" -WorkingDirectory $folder -PassThru
try {
    if (!$editor.WaitForExit(60000)) { throw 'Echo did not initialize the editor, Wasm and file bridge' }
    if ($editor.ExitCode -ne 0) { throw "Echo failed with $($editor.ExitCode)" }
    Write-Host "Echo $Version initialized the editor and opened an ADX from its command line."
} finally {
    if (!$editor.HasExited) { $editor.Kill($true) }
}
