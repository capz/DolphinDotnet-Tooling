"""Check polygon picking and seam repair on exported triangle corners and pixels."""
import json,struct,sys,math
from io import BytesIO
from pathlib import Path
from PIL import Image,ImageDraw
from playwright.sync_api import sync_playwright,expect
from panel import encode_panel

web=Path(__file__).resolve().parents[1]/'release/TexelDolphin/web'
shots=Path(sys.argv[1]) if len(sys.argv)>1 else None
if len(sys.argv)>2:web=Path(sys.argv[2]).resolve()
if shots:shots.mkdir(parents=True,exist_ok=True)

def glb(data):
    end=20+struct.unpack_from('<I',data,12)[0]
    doc=json.loads(data[20:end])
    def view(index):
        v=doc['bufferViews'][index]
        start=end+8+v.get('byteOffset',0)
        return data[start:start+v['byteLength']]
    def read(index):
        a=doc['accessors'][index]
        v=doc['bufferViews'][a['bufferView']]
        fmt={'VEC3':'<fff','VEC2':'<ff','SCALAR':{5121:'<B',5123:'<H',5125:'<I'}.get(a['componentType'])}[a['type']]
        stride=v.get('byteStride',struct.calcsize(fmt))
        raw=view(a['bufferView'])
        return [struct.unpack_from(fmt,raw,a.get('byteOffset',0)+i*stride) for i in range(a['count'])]
    result=[]
    for mesh in doc['meshes']:
        for p in mesh['primitives']:
            attrs=p['attributes']
            pos,uv=read(attrs['POSITION']),read(attrs['TEXCOORD_0'])
            ids=[i for (i,) in read(p['indices'])] if 'indices' in p else range(len(pos))
            result.append((len(pos),[pos[i] for i in ids],[uv[i] for i in ids]))
    return result,[Image.open(BytesIO(view(im['bufferView']))).convert('RGBA') for im in doc['images']]

def check_faces(before,after,n):
    assert len(before)==len(after)
    changed=[]
    for (count,pos,uv),(size,nextPos,nextUV) in zip(before,after):
        assert pos==nextPos
        assert count<=size<=count+3*n
        changed.extend((i//3) for i,(p,q) in enumerate(zip(uv,nextUV)) if p!=q)
    assert len(set(changed))==n and len(changed)==n*3,changed[:30]

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path='/usr/bin/chromium',
        args=['--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
    page=browser.new_page(viewport={'width':1487,'height':1058})
    page.set_default_timeout(30000)
    page.on('dialog',lambda dialog:dialog.accept())
    page.add_init_script('''window.chrome.webview=Object.assign(new EventTarget(),{postMessage(data){window.exportJob=data;this.dispatchEvent(new MessageEvent('message',{data:{message:"Captured"}}))}})''')
    errors=[]
    page.on('pageerror',lambda e: (errors.append(e.stack),print(e.stack,flush=True)))
    def serve(route):
        path=(web / route.request.url.removeprefix('https://texeldolphin.local/')).resolve()
        assert path.is_relative_to(web)
        route.fulfill(path=path)
    def button(label):
        return page.get_by_role('button',name=label,exact=True)
    def capture(name):
        page.keyboard.press('Escape')
        page.wait_for_timeout(300)
        if shots:page.screenshot(path=shots/('polygon-'+name+'.png'))
    def saved():
        with page.expect_download() as save:page.keyboard.press('Control+s')
        return glb(save.value.path().read_bytes())
    def enter(label,value):
        field=page.get_by_role('spinbutton',name=label)
        field.fill(str(value))
        field.press('Enter')
    def drag(x,y,dx,dy,cancel=False):
        page.mouse.move(x,y)
        page.mouse.down()
        page.mouse.move(x+dx,y+dy,steps=6)
        if cancel:page.keyboard.press('Escape')
        page.mouse.up()
    def pick(u,v,add=False):
        rect=page.locator('.atlas canvas').bounding_box()
        scale=(min(rect['width'],rect['height'])-44)/512
        if add:page.keyboard.down('Shift')
        page.mouse.click(rect['x']+rect['width']/2+(u-256)*scale,rect['y']+rect['height']/2+(v-256)*scale)
        if add:page.keyboard.up('Shift')
    def load(model):
        page.locator('main > input[type=file]').set_input_files(model)
        page.get_by_text(model['name'] if isinstance(model,dict) else model.name,exact=True).wait_for()
        page.locator('.scrim').wait_for(state='hidden')
        button('UV Editor').click()
        button('Polygon').click()
        page.keyboard.press('Escape')
    page.route('https://texeldolphin.local/**',serve)
    page.goto('https://texeldolphin.local/index.html',wait_until='networkidle')
    page.locator('.filmstrip img').first.wait_for()
    button('UV Editor').click()
    button('Polygon').click()
    auto=page.get_by_role('switch',name='Auto-fix seams')
    surface=page.get_by_role('switch',name='Drag texture in 3D')
    status=page.locator('.polygon-tools [role=status]')
    expect(auto).not_to_be_checked()
    page.mouse.click(158,526)
    expect(status).to_contain_text('1 polygon selected')
    capture('selected')
    before=saved()[0]
    enter('Uniform scale',80)
    enter('Rotation',15)
    capture('transformed')
    check_faces(before,saved()[0],1)
    page.keyboard.press('Control+z')
    page.keyboard.press('Control+z')
    assert saved()[0]==before
    print('3D selection, scale, rotation, adjacent UVs and index restoration passed',flush=True)
    surface.check()
    drag(158,526,-6,5,True)
    assert saved()[0]==before
    drag(158,526,-6,5)
    check_faces(before,saved()[0],1)
    page.keyboard.press('Control+z')
    surface.uncheck()
    page.mouse.click(747,352)
    expect(status).to_contain_text('1 polygon selected')
    page.keyboard.down('Shift')
    page.mouse.click(778,365)
    page.keyboard.up('Shift')
    expect(status).to_contain_text('2 polygons selected')
    auto.check()
    capture('group')
    drag(747,352,-8,5)
    check_faces(before,saved()[0],2)
    page.keyboard.press('Control+z')
    assert saved()[0]==before
    button('Select all').click()
    expect(status).to_contain_text('polygons selected')
    page.mouse.click(598,200)
    expect(status).to_contain_text('Pick a face')
    print('Direct 3D drag, Escape, Shift selection, atlas drag and Select all passed',flush=True)
    panel=Image.new('RGB',(512,512),(100,151,154))
    pen=ImageDraw.Draw(panel)
    pen.rectangle((300,0,511,511),fill=(124,175,177))
    for y in [64,438]:
        pen.rectangle((0,y,511,y+9),fill=(25,47,63))
    for x in [32,486]:
        pen.rectangle((x,64,x+9,447),fill=(25,47,63))
    for x in [60,468]:
        for y in [92,420]:
            pen.ellipse((x-8,y-8,x+8,y+8),fill=(32,60,74))
    for y,h in [(135,14),(157,5)]:
        pen.rectangle((42,y,485,y+h),fill=(252,194,88))
    pen.rectangle((42,340,224,359),fill=(27,52,61))
    pen.rectangle((300,340,485,359),fill=(245,68,35))
    load({'name':'Corners.glb','mimeType':'model/gltf-binary','buffer':encode_panel(panel)[0]})
    before,images=saved()
    if auto.is_checked():auto.uncheck()
    pick(180,318)
    enter('Step (px)',16)
    button('+U').click()
    moved,textures=saved()
    check_faces(before,moved,1)
    assert moved[0][0]==before[0][0]+2
    assert textures[0].tobytes()==images[0].tobytes()
    page.keyboard.press('Control+z')
    assert saved()[0]==before
    print('Indexed mesh duplicated two shared corners only. Disabled auto-fix preserved every pixel.',flush=True)
    pick(330,145)
    pick(421,390,True)
    expect(status).to_contain_text('2 polygons selected')
    button('+U').click()
    check_faces(before,saved()[0],2)
    page.mouse.click(600,180)
    capture('before')
    page.keyboard.press('Control+z')
    pick(330,145)
    pick(421,390,True)
    auto.check()
    button('+U').click()
    print(page.locator('.toast').inner_text(),flush=True)
    expect(page.locator('.toast')).to_contain_text('1 UV edge pair corrected')
    fixed,textures=saved()
    check_faces(before,fixed,2)
    result=textures[0]
    assert result.getpixel((223,256))==result.getpixel((304,256))
    assert 100<result.getpixel((304,256))[0]<124
    assert result.getpixel((304,350))==panel.getpixel((304,350))+(255,)
    assert 112<result.getpixel((312,256))[0]<124
    assert result.getpixel((320,256))==panel.getpixel((320,256))+(255,)
    page.keyboard.press('Control+z')
    restored,old=saved()
    assert restored==before and old[0].tobytes()==images[0].tobytes()
    page.keyboard.press('Control+y')
    again,new=saved()
    assert again==fixed and new[0].tobytes()==result.tobytes()
    button('+U').click()
    assert saved()[1][0].getpixel((304,256))==images[0].getpixel((304,256))
    page.keyboard.press('Control+z')
    page.mouse.click(600,180)
    capture('after')
    print('Boundary gap 24 to 0, stripe preserved, combined undo/redo and repeated edit passed',flush=True)
    pick(330,145)
    pick(421,390,True)
    page.set_viewport_size({'width':960,'height':660})
    capture('compact')
    assert page.locator('.inspector').evaluate('el=>el.scrollWidth===el.clientWidth')
    expect(page.get_by_role('spinbutton',name='Rotation')).to_be_in_viewport(ratio=1)
    if len(sys.argv)>3:
        page.set_viewport_size({'width':1487,'height':1058})
        load(Path(sys.argv[3]).resolve())
        before=saved()[0]
        if not auto.is_checked():auto.check()
        page.mouse.click(158,526)
        expect(status).to_contain_text('1 polygon selected')
        button('+U').click()
        capture('fbx')
        check_faces(before,saved()[0],1)
        button('LOD Compare').click()
        if page.locator('.export-action button').is_disabled():
            page.get_by_role('switch',name='Approximate PBR').check()
        page.locator('.export-action button').click()
        page.wait_for_function('window.exportJob != null')
        assert page.evaluate('Object.keys(window.exportJob.files).length')==3
        if shots:(shots/'polygon-export.json').write_text(page.evaluate('JSON.stringify(window.exportJob)'))
        print('Three-LOD FBX polygon edit and export job passed',flush=True)
    assert not errors,errors
    browser.close()
