param([Parameter(Mandatory)][string]$Version)
$ErrorActionPreference = 'Stop'
$files = Resolve-Path 'release/files'
$name = "TexelDolphin-$Version-win-x64.exe"
if (@(Get-ChildItem -Force $files).Count -ne 2) { throw 'Expected only the EXE and checksum file' }
$hash = (Get-FileHash "$files/$name").Hash
if ((Get-Content "$files/SHA256SUMS.txt" -Raw).Trim() -ne "$hash  $name") {
    throw "Expected one checksum for $name"
}
$work = New-Item -ItemType Directory -Path (Join-Path $env:RUNNER_TEMP ([guid]::NewGuid()))
$env:DOTNET_BUNDLE_EXTRACT_BASE_DIR = Join-Path $work 'Extracted'
$exe = Copy-Item "$files/$name" $work -PassThru
if ($exe.VersionInfo.FileVersion -ne "$Version.0") { throw "Wrong EXE version: $($exe.VersionInfo.FileVersion)" }

# Only the downloaded EXE is in this directory. No build output is on the search path.
$app = Start-Process $exe.FullName -WorkingDirectory $work -PassThru
try {
    for ($i=0; $i -lt 120; $i++) {
        Start-Sleep -Milliseconds 500
        $app.Refresh()
        if ($app.HasExited) { throw "TexelDolphin exited during startup with $($app.ExitCode)" }
        if ($app.MainWindowTitle -eq 'TexelDolphin') { break }
    }
    if ($app.MainWindowTitle -ne 'TexelDolphin') { throw 'Editor window did not appear' }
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
    $image = New-Object System.Drawing.Bitmap 8,8
    try { $image.Save("$work/test.png", [System.Drawing.Imaging.ImageFormat]::Png) }
    finally { $image.Dispose() }
    & $compiler.FullName texture "$work/test.png" "$work/test.dndtex"
    if ($LASTEXITCODE -ne 0 -or !(Test-Path "$work/test.dndtex")) { throw 'Texture compilation failed' }
    Write-Host "TexelDolphin $Version launched and compiled a texture from the single EXE."
} finally {
    if (!$app.HasExited) { $app.Kill($true) }
}
