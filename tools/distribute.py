"""Bundle the Windows runtime and optional verified sample."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import sys
from notices import compiler_notice
sdk=Path(sys.argv[1]).resolve()
release=Path('release')
runtime=release/'TexelDolphin'
def bundle(name):
 return ZipFile(release/name,'w',compression=ZIP_DEFLATED,compresslevel=6)
def paths(root):
 for f in sorted(root.rglob('*')):
  if f.is_file() and not set(f.parts).intersection({'obj','bin','__pycache__'}):
   yield f
with bundle('TexelDolphin-Windows-x64.zip') as z:
 for f in paths(runtime):
  if f.suffix not in {'.pdb','.xml'}:z.write(f,f.relative_to(release))
 z.write('README.md','TexelDolphin/README.txt')
 z.write('LICENSE','TexelDolphin/LICENSE.txt')
 z.write(release/'TexelDolphin-Design.pdf','TexelDolphin/TexelDolphin-Design.pdf')
 z.writestr('TexelDolphin/Notices/DolphinDotNet.txt',compiler_notice(sdk))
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
for f in [release/'TexelDolphin-Windows-x64.zip',release/'Field-Radio-Example.zip']:
 if not f.is_file():continue
 with ZipFile(f) as z:
  assert z.testzip() is None
  print(f,len(z.namelist()),f.stat().st_size)
