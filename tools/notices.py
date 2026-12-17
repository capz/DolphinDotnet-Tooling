from pathlib import Path
from os import environ
release=Path('release/TexelDolphin/Notices')
release.mkdir(exist_ok=True,parents=True)
npm=['three','@phosphor-icons/react','@fontsource-variable/inter','react','react-dom','scheduler','fflate']
for package in npm:
 (release/(package.replace('/','-')+'.txt')).write_bytes((Path('node_modules')/package/'LICENSE').read_bytes())
packages=Path(environ.get('NUGET_PACKAGES',Path.home()/'.nuget/packages'))
for package in ['microsoft.web.webview2/1.0.3537.50','microsoft.netcore.app.runtime.win-x64/8.0.32','microsoft.windowsdesktop.app.runtime.win-x64/8.0.32','skiasharp.nativeassets.win32/4.153.1','skiasharp/4.153.1']:
 for filename in (packages/package).iterdir():
  if 'license' in filename.name.lower() or 'notice' in filename.name.lower():
   (release/(package.replace('/','-')+'-'+filename.name)).write_bytes(filename.read_bytes())
