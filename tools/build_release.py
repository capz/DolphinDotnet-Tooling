"""Build the portable Windows executable and corresponding compiler sources."""
from hashlib import sha256
from pathlib import Path
from shutil import copyfile
import os
import re
import subprocess
import sys
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile

from notices import collect

ROOT = Path(__file__).resolve().parents[1]
COMPILER = 'DolphinDotNet.Assets'


def run(*args):
    subprocess.run(args, check=True)


def compiler_source(sdk, archive):
    # Include the exact GPL compiler sources served alongside this executable.
    paths = ['tools/' + COMPILER, 'tools/DolphinDotNet.Imaging', 'src/DolphinDotNet.Core',
             'Directory.Build.props', 'eng/Package.props', 'LICENSE', 'README.md']
    names = subprocess.check_output(['git', '-C', sdk, 'ls-files', '-z', '--', *paths])
    with ZipFile(archive, 'w', compression=ZIP_DEFLATED) as z:
        for name in names.decode().split('\0'):
            if name:
                z.write(sdk / name, 'DolphinDotNet/' + name)
        if 'DolphinDotNet/tools/DolphinDotNet.Assets/ModelConverter.cs' not in z.namelist():
            raise ValueError('Expected a DolphinDotNet git checkout with the asset compiler.')


def build(sdk, version):
    if not re.fullmatch(r'0\.(0|[1-9]\d*)\.(0|[1-9]\d*)', version):
        raise ValueError('Expected a 0.update.bugfix version')
    os.chdir(ROOT)
    out = ROOT / 'release' / 'files'
    out.mkdir(exist_ok=True, parents=True)
    prefix = 'TexelDolphin-' + version
    exe = out / (prefix + '-win-x64.exe')
    source = out / (prefix + '-compiler-source.zip')
    compiler_source(sdk, source)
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
        copyfile(source, extras / source.name)
        run('dotnet', 'restore', editor, '-r', 'win-x64', '-p:PublishSingleFile=true',
            '-p:NuGetAudit=false')
        collect(extras / 'Notices', work / 'sdk' / 'obj' / COMPILER / 'project.assets.json')
        run('dotnet', 'publish', editor, *publish, '--no-restore', '-o', work / 'app',
            '-p:IncludeAllContentForSelfExtract=true', '-p:Version=' + version,
            '-p:ReleaseExtras=' + str(extras))
        sidecars = [p.name for p in (work / 'app').iterdir()
                    if p.name != 'TexelDolphin.exe' and p.suffix != '.pdb']
        if sidecars:
            raise RuntimeError(f'Files missing from the single executable: {sidecars}')
        copyfile(work / 'app/TexelDolphin.exe', exe)

    with (out / 'SHA256SUMS.txt').open('w', encoding='utf-8', newline='\n') as checksums:
        for artifact in [exe, source]:
            checksums.write(f'{sha256(artifact.read_bytes()).hexdigest()}  {artifact.name}\n')
            print(f'{artifact.name} ({artifact.stat().st_size:,} bytes)')


if __name__ == '__main__':
    build(Path(sys.argv[1]).resolve(), sys.argv[2])
