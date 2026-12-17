"""Collect redistribution notices for the packages selected by this build."""
import json
import subprocess
from pathlib import Path
from shutil import copyfile


def compiler_notice(sdk):
    revision = subprocess.check_output(
        ['git', '-C', sdk, 'rev-parse', '--verify', 'HEAD'], text=True).strip()
    return ('DolphinDotNet.Assets (GPL-2.0-only)\n'
            'See DolphinDotNet-LICENSE.txt for the license.\n'
            f'Corresponding source: https://github.com/capz/DolphinDotNet/archive/{revision}.zip\n')


def collect(destination, compiler_assets):
    destination.mkdir(parents=True, exist_ok=True)
    for package in ['three', '@phosphor-icons/react', '@fontsource-variable/inter',
                    'react', 'react-dom', 'scheduler', 'fflate']:
        copyfile(Path('node_modules') / package / 'LICENSE',
                 destination / (package.replace('/', '-') + '.txt'))

    editor = json.loads(Path('windows/obj/project.assets.json').read_text(encoding='utf-8-sig'))
    compiler = json.loads(compiler_assets.read_text(encoding='utf-8-sig'))
    packages = {}
    roots = set()
    for assets in (compiler, editor):
        roots.update(Path(p) for p in assets['packageFolders'])
        for library in assets['libraries']:
            name, version = library.lower().split('/')
            packages[name] = version
        for framework in assets['project']['frameworks'].values():
            for pack in framework.get('downloadDependencies', []):
                packages[pack['name'].lower()] = pack['version'].strip('[]').split(',')[0]

    for name in ['microsoft.web.webview2', 'microsoft.netcore.app.runtime.win-x64',
                 'microsoft.windowsdesktop.app.runtime.win-x64', 'skiasharp.nativeassets.win32',
                 'skiasharp']:
        version = packages[name]
        folder = next((p / name / version for p in roots if (p / name / version).is_dir()), None)
        files = [p for p in folder.iterdir() if p.is_file() and
                 ('license' in p.name.lower() or 'notice' in p.name.lower())] if folder else []
        if not files:
            raise FileNotFoundError(f'No notices found for {name} {version}')
        for file in files:
            copyfile(file, destination / f'{name}-{version}-{file.name}')


if __name__ == '__main__':
    collect(Path('release/TexelDolphin/Notices'),
            Path('release/dnd/obj/DolphinDotNet.Assets/project.assets.json'))
