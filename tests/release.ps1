param([Parameter(Mandatory)][string]$Version)
$ErrorActionPreference = 'Stop'
$files = Resolve-Path 'release/files'
foreach ($line in Get-Content "$files/SHA256SUMS.txt") {
    $expected, $name = $line -split '  ', 2
    if ((Get-FileHash "$files/$name").Hash -ne $expected) { throw "Checksum mismatch for $name" }
}
$work = New-Item -ItemType Directory -Path (Join-Path $env:RUNNER_TEMP ([guid]::NewGuid()))
$env:DOTNET_BUNDLE_EXTRACT_BASE_DIR = Join-Path $work 'Extracted'
$exe = Copy-Item "$files/TexelDolphin-$Version-win-x64.exe" $work -PassThru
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
