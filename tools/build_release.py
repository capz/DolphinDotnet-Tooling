"""Build the portable Windows executable and its SHA-256 checksum."""
from hashlib import sha256
from pathlib import Path
from shutil import copyfile
import os
import re
import subprocess
import sys
import tempfile

from notices import collect, compiler_notice

ROOT = Path(__file__).resolve().parents[1]
COMPILER = 'DolphinDotNet.Assets'


def run(*args):
    subprocess.run(args, check=True)


def build(sdk, version):
    if not re.fullmatch(r'0\.(0|[1-9]\d*)\.(0|[1-9]\d*)', version):
        raise ValueError('Expected a 0.update.bugfix version')
    os.chdir(ROOT)
    out = ROOT / 'release' / 'files'
    out.mkdir(exist_ok=True, parents=True)
    prefix = 'TexelDolphin-' + version
    exe = out / (prefix + '-win-x64.exe')
    editor = Path('windows/TexelDolphin.csproj')
    publish = ['-c', 'Release', '-r', 'win-x64', '--self-contained', 'true', '-m:1',
               '-p:PublishSingleFile=true', '-p:IncludeNativeLibrariesForSelfExtract=true',
               '-p:EnableCompressionInSingleFile=true', '-p:UseSharedCompilation=false',
               '-p:NuGetAudit=false']

    # Keep compiler and editor as separate processes. The outer .NET bundle
    # restores the sidecar, licenses and WebView assets next to the editor DLL.
    with tempfile.TemporaryDirectory(dir=out.parent) as temp:
        work = Path(temp)
        extras = work / 'extras'
        extras.mkdir()
        run('dotnet', 'publish', sdk / 'tools' / COMPILER / (COMPILER + '.csproj'),
            *publish, '--artifacts-path', work / 'sdk', '-o', work / 'compiler')
        copyfile(work / 'compiler' / (COMPILER + '.exe'), extras / (COMPILER + '.exe'))
        copyfile(sdk / 'LICENSE', extras / 'DolphinDotNet-LICENSE.txt')
        copyfile('LICENSE', extras / 'TexelDolphin-LICENSE.txt')
        run('dotnet', 'restore', editor, '-r', 'win-x64', '-p:PublishSingleFile=true',
            '-p:NuGetAudit=false')
        collect(extras / 'Notices', work / 'sdk' / 'obj' / COMPILER / 'project.assets.json')
        (extras / 'Notices/DolphinDotNet.txt').write_text(compiler_notice(sdk), encoding='utf-8')
        run('dotnet', 'publish', editor, *publish, '--no-restore', '-o', work / 'app',
            '-p:IncludeAllContentForSelfExtract=true', '-p:Version=' + version,
            '-p:ReleaseExtras=' + str(extras))
        sidecars = [p.name for p in (work / 'app').iterdir()
                    if p.name != 'TexelDolphin.exe' and p.suffix != '.pdb']
        if sidecars:
            raise RuntimeError(f'Files missing from the single executable: {sidecars}')
        copyfile(work / 'app/TexelDolphin.exe', exe)

    with (out / 'SHA256SUMS.txt').open('w', encoding='utf-8', newline='\n') as checksums:
        checksums.write(f'{sha256(exe.read_bytes()).hexdigest()}  {exe.name}\n')
    print(f'{exe.name} ({exe.stat().st_size:,} bytes)')


if __name__ == '__main__':
    build(Path(sys.argv[1]).resolve(), sys.argv[2])
