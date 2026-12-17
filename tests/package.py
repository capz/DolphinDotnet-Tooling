"""Integrity checks for the Windows package and optional sample."""
from pathlib import Path
from zipfile import ZipFile
import struct,json
from hashlib import sha256
release=Path('release')
with ZipFile(release/'TexelDolphin-Windows-x64.zip') as archive:
 files=set(archive.namelist())
 assert all(name.startswith('TexelDolphin/') for name in files)
 assert '<title>TexelDolphin · Model editor</title>' in archive.read('TexelDolphin/web/index.html').decode()
 for exe in ['TexelDolphin.exe','DolphinDotNet.Assets.exe','coreclr.dll','hostfxr.dll','libSkiaSharp.dll','WebView2Loader.dll']:
  b=archive.read('TexelDolphin/'+exe)
  assert b[:2]==b'MZ'
  pe=struct.unpack_from('<I',b,60)[0]
  assert b[pe:pe+4]==b'PE\x00\x00' and struct.unpack_from('<H',b,pe+4)[0]==0x8664
 for module in ['TexelDolphin','DolphinDotNet.Assets']:
  data=json.loads(archive.read('TexelDolphin/'+module+'.deps.json'))
  target=data['targets'][data['runtimeTarget']['name']]
  missing=set()
  for item in target.values():
   for section in ['runtime','native']:
    for f in item.get(section,{}):
     if f.endswith('.dll') and 'TexelDolphin/'+Path(f).name not in files:missing.add(f)
  assert not missing,missing
 for part in ['web/index.html','web/face.png','web/enamel.png','README.txt','LICENSE.txt','Microsoft.Web.WebView2.WinForms.dll','Microsoft.Web.WebView2.Core.dll','DolphinDotNet.Assets.dll','DolphinDotNet.Core.dll','DolphinDotNet.Imaging.dll','CorrespondingSource/DolphinDotNet/tools/DolphinDotNet.Assets/ModelConverter.cs']:
  assert 'TexelDolphin/'+part in files
 print('Windows archive dependencies present. x64 PE checks passed.')
with ZipFile(release/'TexelDolphin-Source.zip') as source:
 assert 'TexelDolphin/windows/TexelDolphin.csproj' in source.namelist()
 assert json.loads(source.read('TexelDolphin/package.json'))['name']=='texeldolphin'
 assert 'TexelDolphin/src/main.jsx' in source.namelist()
 print('Source archive contains the TexelDolphin desktop and web projects.')
if (release/'Field-Radio-Example.zip').exists():
 with ZipFile(release/'Field-Radio-Example.zip') as a:
  for i in range(3):
   b=a.read('assets/Field_Radio_LOD%d.dndmodel'%i)
   assert b[:4]==b'DNDM' and struct.unpack_from('>I',b,8)[0]==len(b)
  g=a.read('Field_Radio_edited.glb')
  j=json.loads(g[20:20+struct.unpack_from('<I',g,12)[0]])
  assert len(j['meshes'])==12 and len(j['images'])>=1
  print('Example FBX size',len(a.read('Field_Radio.fbx')),'GLB meshes',len(j['meshes']),'embedded textures',len(j['images']))
with (release/'SHA256SUMS.txt').open('w') as stream:
 for f in sorted([*release.glob('TexelDolphin-*.*'),release/'Field-Radio-Example.zip']):
  if not f.is_file() or f.suffix not in ['.html','.zip','.pdf']:continue
  stream.write(sha256(f.read_bytes()).hexdigest()+'  '+f.name+'\n')
