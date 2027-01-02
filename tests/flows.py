"""Run against the packaged UI. Output folder is disposable."""
import sys,json,struct
from playwright.sync_api import sync_playwright
from pathlib import Path
out=Path(sys.argv[1]).resolve()
out.mkdir(parents=True,exist_ok=True)
def glb(path):
 data=path.read_bytes()
 assert data[:4]==b'glTF'
 return json.loads(data[20:20+struct.unpack_from('<I',data,12)[0]])
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
 p=b.new_page(viewport={'width':1366,'height':820})
 p.set_default_timeout(45000)
 errors=[]
 p.on('console', lambda m: errors.append(m.text[:300]) if m.type=='error' else None)
 p.on('pageerror',lambda e: errors.append(e.stack))
 p.on('dialog',lambda d:d.accept())
 # Record the exact Windows bridge payload for a separate .NET host test.
 p.add_init_script('''window.chrome.webview=Object.assign(new EventTarget(),{postMessage(data){window.exportJob=data;this.dispatchEvent(new MessageEvent('message',{data:{message:"Captured"}}))}})''')
 web=Path(__file__).parent.parent/'release'/'TexelGX'/'web'
 def serve(route):
  rel=route.request.url.removeprefix('https://texeldolphin.local/')
  path=(web/rel).resolve()
  assert path.is_relative_to(web.resolve())
  route.fulfill(path=path)
 p.route("https://texeldolphin.local/**",serve)
 p.goto('https://texeldolphin.local/index.html',wait_until='networkidle')
 def click(name):
  print('Click',name,flush=True);p.get_by_role('button',name=name,exact=True).click(); p.wait_for_timeout(300); print(p.locator('.toast,.caption').all_text_contents(),flush=True)
 def save(name):
  with p.expect_download() as ev:p.keyboard.press('Control+s')
  ev.value.save_as(out/name)
  return glb(out/name)
 def compile(name):
  p.evaluate('window.exportJob=null')
  if p.locator('.export-action button').is_disabled():p.get_by_role('switch',name='Approximate PBR').check()
  p.locator('.export-action button').click()
  p.wait_for_function('window.exportJob != null')
  (out/(name+'.json')).write_text(p.evaluate('JSON.stringify(window.exportJob)'))
 p.locator('.filmstrip img').first.wait_for()
 assert p.title()=='Texel GX · Model editor'
 assert p.locator('header .brand').inner_text()=='Texel GX'
 assert p.locator('.filmstrip img').count()==3
 print('Preview loaded',flush=True)
 doc=save('radio.glb')
 print('Saved GLB',len(doc['meshes']),len(doc['images']),flush=True)
 assert len(doc['meshes'])==12
 click('Texture')
 p.get_by_label('Width',exact=True).fill('512')
 click('Apply resize')
 p.locator('.caption').filter(has_text='512 × 512 px').wait_for()
 p.keyboard.press('Control+z')
 p.locator('.caption').filter(has_text='2048 × 2048 px').wait_for()
 p.keyboard.press('Control+y')
 p.locator('.caption').filter(has_text='512 × 512 px').wait_for()
 print('Resize + undo/redo passed',flush=True)
 click('UV Editor')
 canvas=p.locator('.atlas canvas')
 rect=canvas.bounding_box()
 x,y=rect['x']+rect['width']*.4,rect['y']+rect['height']*.4
 p.mouse.move(x,y);p.mouse.down();p.mouse.move(x+8,y+12,steps=4);p.mouse.up()
 p.get_by_text('vertices selected',exact=False).wait_for()
 print('UV drag passed',flush=True)
 for name,value in [('Uniform scale','90'),('Rotation','15')]:
  field=p.get_by_role('spinbutton',name=name,exact=True)
  field.fill(value)
  field.press('Enter')
  assert float(field.input_value())==float(value)
 print('UV scale and rotation passed',flush=True)
 doc=save('edited.glb')
 click('LOD Compare')
 compile('radio')
 print('Captured export payload',flush=True)
 p.locator('header .tools button').first.wait_for()
 for f in sys.argv[2:]:
  path=Path(f).resolve()
  p.locator('main > input[type=file]').set_input_files(path)
  p.get_by_text(path.name,exact=True).wait_for()
  p.locator('.scrim').wait_for(state='hidden')
  print(path,p.locator('.caption').all_text_contents(),flush=True)
  if path.suffix=='.fbx':
   assert p.locator('.filmstrip button').count()==3
   click('Texture')
   assert 'No texture' not in p.locator('.caption').inner_text()
  if p.locator('.caption').count():
   p.get_by_label('Width',exact=True).fill('256')
   click('Apply resize')
   p.locator('.caption').filter(has_text='256 × 256 px').wait_for(timeout=12000)
  if path.name=='Field_Radio.fbx':
   click('UV Editor')
   rect=canvas.bounding_box()
   p.mouse.click(rect['x']+rect['width']*.4,rect['y']+rect['height']*.4)
   p.locator('.island-box').wait_for()
   for name,value in [('Uniform scale','75'),('Rotation','30')]:
    field=p.get_by_role('spinbutton',name=name,exact=True)
    field.fill(value)
    field.press('Enter')
    assert float(field.input_value())==float(value)
   p.get_by_role('switch',name='Drag texture in 3D').check()
   view=p.locator('.viewport canvas').bounding_box()
   x,y=view['x']+view['width']*.27,view['y']+view['height']*.54
   p.mouse.move(x,y)
   p.mouse.down()
   box=p.locator('.island-box')
   start=box.bounding_box()
   p.mouse.move(x+12,y+6,steps=4)
   p.mouse.up()
   assert box.bounding_box()['x']<start['x']-2
   p.keyboard.press('Control+z')
   assert abs(box.bounding_box()['x']-start['x'])<.1
   p.keyboard.press('Control+y')
   assert box.bounding_box()['x']<start['x']-2
   print('Embedded FBX island transforms and direct 3D drag passed',flush=True)
  d=save(path.stem+'_saved.glb')
  print('Re-exported',len(d['meshes']),'meshes',len(d.get('animations',[])),'animations',flush=True)
  if 'Fox' in path.name: assert len(d.get('animations',[]))==2
  click('LOD Compare')
  compile(path.stem)
 p=b.new_page(viewport={'width':1366,'height':820})
 p.on('console', lambda m: errors.append(m.text[:300]) if m.type=='error' else None)
 p.on('pageerror',lambda e: errors.append(e.stack))
 p.set_content((web.parents[1]/'TexelGX-Preview.html').read_text(),wait_until='networkidle')
 p.locator('.filmstrip img').first.wait_for()
 assert p.title()=='Texel GX · Model editor'
 assert p.locator('header .brand').inner_text()=='Texel GX'
 assert 'data:image/webp' in p.locator('.dolphin-wordmark').evaluate('el=>getComputedStyle(el).maskImage')
 assert 'TexelGX.exe' in p.locator('.export').inner_text()
 assert p.locator('.export select').nth(1).input_value()=='glb'
 with p.expect_download() as ev:
  p.locator('.export-action button').click()
 ev.value.save_as(out/'preview-export.zip')
 from zipfile import ZipFile
 with ZipFile(out/'preview-export.zip') as archive:
  assert len(archive.namelist())==3 and archive.testzip()==None
 print('Preview file and GLB download passed')
 print('Browser errors',errors)
 assert not errors
 b.close()
