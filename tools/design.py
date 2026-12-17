"""Generate the desktop interaction spec with the actual application captures."""
from pathlib import Path
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.colors import HexColor
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfbase import pdfmetrics
from reportlab.lib.utils import simpleSplit
W,H=1080,760
out=Path('release/TexelDolphin-Design.pdf')
c=Canvas(str(out),pagesize=(W,H))
c.setTitle('TexelDolphin    /    Windows model editor and DolphinDotNet export')
for font,path in [('Regular','open-sans/OpenSans-Regular'),('Bold','open-sans/OpenSans-Bold'),('Mono','dejavu/DejaVuSansMono')]:
 pdfmetrics.registerFont(TTFont(font,'/usr/share/fonts/truetype/'+path+'.ttf'))
ink='#1b1b25';panel='#252531';accent='#c19bfd';light='#f7f6fc';body='#d6d5e0';dim='#b6b5c7'
def rect(x,y,w,h,color):
 c.setFillColor(HexColor(color));c.rect(x,H-y-h,w,h,stroke=0,fill=1)
def text(x,y,s,size=15,color=light,font='Regular'):
 c.setFillColor(HexColor(color));c.setFont(font,size);c.drawString(x,H-y,s)
def block(x,y,w,s,size=15,color=body,font='Regular',lead=1.48):
 for line in simpleSplit(s,font,size,w):
  text(x,y,line,size,color,font)
  y+=size*lead
 return y
def start(n,mode,title,subtitle):
 rect(0,0,W,H,ink)
 text(38,40,'TexelDolphin',21,light,'Bold');text(200,39,'/     WINDOWS  x64     /     '+mode.upper(),11,accent,'Bold')
 text(975,39,f'0{n}   /   06',12,dim,'Mono')
 rect(38,59,1004,1,'#414150')
 text(38,108,title,31,light,'Bold')
 text(39,138,subtitle,15,body)
def finish():
 rect(38,708,1004,1,'#414150');text(38,735,'TEXELDOLPHIN     /     DESIGN  &  ENGINEERING',10,dim,'Bold')
 text(789,735,'DEVELOPMENT BUILD     /     0.1.1',10,dim,'Bold')
 c.showPage()
def section(x,y,w,label,copy):
 text(x,y,label,17,accent,'Bold')
 return block(x,y+26,w,copy,14.4)+14
def view(n,mode,title,subtitle,src,notes):
 start(n,mode,title,subtitle)
 c.drawImage('docs/'+src+'.png',38,H-166-490,688,490,mask='auto',preserveAspectRatio=True)
 text(38,680,'APPLICATION CAPTURE     /     '+mode.upper(),10,dim,'Bold')
 y=188
 for label,copy in notes:y=section(751,y,289,label,copy)
 assert y<733,(n,y)
 finish()
view(1,'LOD Compare','Compare detail levels under the same camera','Start with the model on the left as a reference. The right view selects the level you will edit.','compare',[
 ('01    Open the source','Load an embedded GLB or select an FBX and its image files together. Files stay local. Keep a copy of the original for future edits.'),
 ('02    Inspect the change','Pick a thumbnail. Orbit both models together and enable wireframe to see where simplification changed the silhouette. Use the slider to check how each level reads at a distance.'),
 ('03    Save for the game','Export one .dndmodel per level. Leave switching decisions to the game. Use Ctrl+S for a single GLB containing all variants.')])
view(2,'Texture','Resize the image and keep the UV layout','Changing the number of pixels does not change the normalized UV coordinates.','texture',[
 ('Choose the scope','Click a mesh and choose its map. Keep linked editing on to update every mesh using that texture in the same slot. Turn it off for an independent copy.'),
 ('Reduce from the master','For a 2048 px atlas, try 512 px first. Smooth filtering suits painted surfaces. Nearest keeps hard pixel edges. Save full resolution before reducing it.'),
 ('Protect the borders','Smart seam correction blends similar base colors along UV splits. Turn it off for painted borders. Start with 8 px of padding. Ctrl+Z reverses the whole resize.')])
view(3,'UV Editor','Scale and rotate a UV island','The radio grille is scaled to 75% and rotated 30° around its center. The model updates as you drag.','uv-transformed',[
 ('Transform an island','Choose Island and click a chart. Drag any corner to scale uniformly. Drag the round handle to rotate. Hold Shift to snap to 15° steps. Shift-click more islands to transform them together.'),
 ('Set exact values','Enter a percentage and angle. Use 100% and 0° to restore the initial size and orientation for this selection. Escape cancels a drag. Ctrl+Z reverses one edit.'),
 ('Drag texture in 3D','Turn this on in Island mode and drag a detail on the model. Its UV outline moves the opposite way. Alt-drag orbits the camera. Check the borders for new seams.')])
start(4,'Technical design','One scene document feeds every view','Use a Windows shell around a local, GPU-rendered editor. Keep the asset compiler in a separate process.')
for i,(name,desc) in enumerate([('01    Read','GLTFLoader or FBXLoader'),('02    Edit','Three.js scene and UVs'),('03    Stage','Embedded GLB per LOD'),('04    Compile','DolphinDotNet.Assets')]):
 x=38+253*i;rect(x,174,245,81,panel);rect(x,174,245,3,accent)
 text(x+13,206,name,15,light,'Bold');text(x+13,233,desc,13.2,body)
left=[
 ('Desktop boundary','A .NET 8 WinForms process opens bundled assets in Microsoft Edge WebView2. WebGL 2 renders the scene. Drop and open actions read user-selected files. No service, upload or account is required.'),
 ('LOD and texture scope','Keep FBX LodGroup child order. Otherwise use LOD numbers from ancestor names. Common meshes appear in every level. Geometry gets independent UV buffers. Reuse shared maps until the artist requests a local copy.'),
 ('Island transforms and history','Scale and rotate in texture pixels around the selection center. For 3D dragging, interpolate the original UVs at each pointer hit. Translate by the difference from the grabbed UV. Store one command per drag, up to 25 commands.')]
right=[
 ('Topology and seam handling','Join triangles into islands across edges whose position and UV endpoints agree. Treat duplicated corners with identical position and UV as a unit. Stitch only across a geometric pair with two incident faces. Inspect coincident geometry manually.'),
 ('Texture filtering','Pad empty texels before smooth reduction. Compare matching opaque base colors on both sides of UV splits. Skip strong contrasts and material breaks. Average the remaining pairs in linear light across linked meshes, then pad again.'),
 ('Publication boundary','The desktop bridge accepts embedded GLBs, invokes the pinned converter and checks each package header. Publish the entire set in a new directory only after every model succeeds. Keep failed batches out of the game directory.')]
for x,items in [(38,left),(562,right)]:
 y=302
 for a,b in items:y=section(x,y,477,a,b)
 assert y<736,y
finish()
start(5,'Runtime contract','Use the native DolphinDotNet package','Export a separate model per LOD and mount the destination volume before loading it.')
rect(38,169,1004,135,panel)
text(57,198,'C#    /    AFTER MOUNTING THE SD VOLUME',11,accent,'Bold')
text(57,232,'using var model = await Dolphin.Graphics.Model.LoadAsync("sd:/assets/Field_Radio_LOD0.dndmodel");',15,light,'Mono')
text(57,262,'using var instance = model.CreateInstance();',15,light,'Mono')
text(57,287,'Retain both objects across frames. Dispose the instance before the model.',13,dim)
y=348
for a,b in [
 ('Recommended prop preset','Start with a 256 px limit and two mip levels. A square 256 px RGBA8 base plus a 128 px level costs 320 KiB in texels. The compiler builds tiled GX data. Zero means the full chain. One means base only.'),
 ('Material decisions','The compiler stores one set of sampling coordinates per primitive. It can select UV0 or UV1 and bake a supported base-color transform. Confirm diffuse approximation explicitly for incompatible shading. It may discard normal or metallic contributions.'),
 ('Alternate GLB load','Model.LoadGlbAsync supports a restricted embedded GLB profile. The 2 MiB input cap and decoded image limits make this a poor default for large source files.')]:y=section(38,y,469,a,b)
assert y<740,y
y=348
for a,b in [
 ('Preflight limits','The desktop compiler accepts up to 65,535 vertices and 196,605 indices per primitive. Use at most four influences per vertex and 256 joints per skin. Morph targets and unsupported required extensions need separate preparation.'),
 ('Memory and level switching','The default native model budget is 8 MiB and the default instance budget is 4 MiB. Packages have a 16 MiB ceiling. Account for both models during a swap. Load the next level before switching only if both can fit.'),
 ('Integration rule','Copy the desired packages to the game asset folder. Choose the visible model in game code. The optional .dnlod texture format does not represent a mesh LOD group.')]:y=section(562,y,477,a,b)
assert y<740,y
finish()
start(6,'Verification','What the host tests established','The converter and native runtime came from the local DolphinDotNet checkout at revision 9dcc4b6.')
cols=[53,416,585,762,893]
rows=[['Edited source','Package bytes','Model bytes','Meshes','Clips'],['FBX radio   /   LOD 0','2,394,720','2,724,416','4','0'],['FBX radio   /   LOD 1','1,548,000','1,877,696','4','0'],['FBX radio   /   LOD 2','838,368','1,168,064','4','0'],['GLB   /   Rigged fox','578,656','910,208','1','2'],['GLB   /   Cottage exterior','375,200','703,808','1','0']]
for i,row in enumerate(rows):
 rect(38,165+37*i,1004,36,panel if i%2==0 else '#21212b')
 for x,s in zip(cols,row):text(x,189+37*i,s,13.8,accent if not i else light,'Bold' if not i else 'Mono')
block(38,412,1002,'Model bytes are the loader’s host-side model charge. Instance buffers, unrelated assets and hardware-specific costs are separate. All rows use a 256 px texture and two mip levels.',13,dim)
y=487
for a,b in [
 ('Verified on Linux','The packaged UI loaded real GLB and FBX scenes in Chromium. Tests exercised resizing, undo, redo, UV edits, embedded GLB export and delivery of game-export jobs to the compiler.'),
 ('Native loader checks','The host runtime accepted the packages, created instances and read vertices. It advanced the first fox clip. The export path removes unused tangents from the game copy while preserving the original file.')]:y=section(38,y,472,a,b)
assert y<740,y
y=487
for a,b in [
 ('Windows acceptance still needed','Extract the unsigned x64 build on Windows. Test file dialogs and a drag-and-drop import. Save and reopen a GLB, compile all LODs, then compare the results with this table. Verify WebView2 and GPU behavior.'),
 ('Next engineering work','Compare UV borders at each generated mip in Dolphin and on hardware. Add explicit seam-error visualization, island repacking with texture rebaking and support for more complex FBX groups.')]:y=section(562,y,477,a,b)
assert y<740,y
finish()
c.save()
