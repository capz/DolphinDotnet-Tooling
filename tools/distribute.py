"""Bundle the runtime, corresponding sources and the optional, verified sample."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import subprocess,sys
sdk=Path(sys.argv[1]).resolve()
release=Path('release')
runtime=release/'TexelDolphin'
def bundle(name):
 return ZipFile(release/name,'w',compression=ZIP_DEFLATED,compresslevel=6)
def paths(root):
 for f in sorted(root.rglob('*')):
  if f.is_file() and not set(f.parts).intersection({'obj','bin','__pycache__'}):
   yield f
files=subprocess.check_output(['git','-C',str(sdk),'ls-files','--','tools/DolphinDotNet.Assets','tools/DolphinDotNet.Imaging','src/DolphinDotNet.Core','Directory.Build.props','eng/Package.props','LICENSE','README.md'],text=True).splitlines()
def compiler(z,prefix):
 for f in files:z.write(sdk/f,prefix+'DolphinDotNet/'+f)
with bundle('TexelDolphin-Windows-x64.zip') as z:
 for f in paths(runtime):
  if f.suffix not in {'.pdb','.xml'}:z.write(f,f.relative_to(release))
 z.write('README.md','TexelDolphin/README.txt')
 z.write('LICENSE','TexelDolphin/LICENSE.txt')
 z.write(release/'TexelDolphin-Design.pdf','TexelDolphin/TexelDolphin-Design.pdf')
 compiler(z,'TexelDolphin/CorrespondingSource/')
with bundle('TexelDolphin-Source.zip') as z:
 for dir in ('docs','src','tools','windows','tests','public'):
  for f in paths(Path(dir)):z.write(f,'TexelDolphin/'+str(f))
 for f in ['.gitignore','global.json','LICENSE','README.md','design-qa.md','index.html','package.json','package-lock.json','vite.config.js']:z.write(f,'TexelDolphin/'+f)
 compiler(z,'')
if len(sys.argv)>3:
 inputs=Path(sys.argv[2])
 packages=Path(sys.argv[3])
 with bundle('Field-Radio-Example.zip') as z:
  z.write(inputs/'Field_Radio.fbx','Field_Radio.fbx')
  z.write(inputs/'Field_Radio_saved.glb','Field_Radio_edited.glb')
  for i in range(3):
   name=f'Field_Radio_LOD{i}.dndmodel'
   z.write(packages/name,'assets/'+name)
  z.writestr('README.txt','''Field radio / TexelDolphin sample
Open Field_Radio.fbx to compare all three detail levels. The original model uses an embedded 2048 px atlas.
Field_Radio_edited.glb is the saved scene after resizing to 256 px and applying seam padding. On LOD 2 the speaker grille UV island has been scaled to 75% and rotated 30 degrees clockwise.
The assets directory contains three individual DolphinDotNet files compiled from the edited FBX scene. Mount the SD volume and load one package at a time.

using var model = await Dolphin.Graphics.Model.LoadAsync("sd:/assets/Field_Radio_LOD0.dndmodel");
using var instance = model.CreateInstance();

All three compiled variants passed a native host-side load and instance test. Camera behavior, shading and performance on GameCube hardware remain unverified.
''')
for f in sorted(release.glob('*.zip')):
 with ZipFile(f) as z:
  assert z.testzip() is None
  print(f,len(z.namelist()),f.stat().st_size)
