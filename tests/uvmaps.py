"""Drive the packaged UV Editor on color and emission maps and inspect saved GLBs."""
from pathlib import Path
from io import BytesIO
import json,struct,sys
from PIL import Image
from playwright.sync_api import sync_playwright,expect
from panel import seam_panel

web=Path(__file__).resolve().parents[1]/'release/TexelDolphin/web'
shots=Path(sys.argv[1]) if len(sys.argv)>1 else None
if len(sys.argv)>2:web=Path(sys.argv[2]).resolve()
if shots:shots.mkdir(parents=True,exist_ok=True)

def read_glb(data):
    end=20+struct.unpack_from('<I',data,12)[0]
    doc=json.loads(data[20:end])
    def view(index):
        v=doc['bufferViews'][index]
        start=end+8+v.get('byteOffset',0)
        return data[start:start+v['byteLength']]
    def image(ref):
        tex=doc['textures'][ref['index']]
        return Image.open(BytesIO(view(doc['images'][tex['source']]['bufferView']))).convert('RGBA')
    result=[]
    for mesh in doc['meshes']:
        p=mesh['primitives'][0]
        m=doc['materials'][p['material']]
        maps={}
        diffuse=m['pbrMetallicRoughness'].get('baseColorTexture')
        if diffuse:maps['map']=image(diffuse)
        if 'emissiveTexture' in m:maps['emissiveMap']=image(m['emissiveTexture'])
        uv=view(doc['accessors'][p['attributes']['TEXCOORD_0']]['bufferView'])
        result.append((maps,uv))
    return result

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
    def btn(name):
        return page.get_by_role('button',name=name,exact=True)
    def capture(name):
        page.keyboard.press('Escape')
        page.wait_for_timeout(300)
        if shots:page.screenshot(path=shots/('uv-'+name+'.png'))
    def saved():
        with page.expect_download() as save:page.keyboard.press('Control+s')
        raw=save.value.path().read_bytes()
        page.keyboard.press('Escape')
        return raw
    def load(name,data=None):
        model=Path(name).resolve() if data is None else {'name':name,'mimeType':'model/gltf-binary','buffer':data}
        page.locator('main > input[type=file]').set_input_files(model)
        page.get_by_text(Path(name).name,exact=True).wait_for()
        page.locator('.scrim').wait_for(state='hidden')
        btn('UV Editor').click()
        page.keyboard.press('Escape')
    def coords(u,v):
        b=page.locator('.atlas canvas').bounding_box()
        scale=(min(b['width'],b['height'])-44)/512
        return b['x']+b['width']/2+(u-256)*scale,b['y']+b['height']/2+(v-256)*scale
    def pick(mode):
        btn(mode).click()
        point={'Vertex':(288,64),'Edge':(288,250),'Polygon':(330,145),'Island':(350,175)}[mode]
        page.mouse.click(*coords(*point))
        expect(btn('+U')).to_be_enabled()
    def step():
        field=page.get_by_role('spinbutton',name='Step (px)')
        field.fill('16')
        field.press('Enter')
    def drag(cancel=False):
        page.mouse.move(*coords(288,250))
        page.mouse.down()
        page.mouse.move(*coords(304,250),steps=6)
        if cancel:page.keyboard.press('Escape')
        page.mouse.up()
    def verify_change(mode,slot,before):
        expect(page.locator('.toast')).to_contain_text('1 UV edge pair corrected')
        if shots and slot=='emissiveMap' and mode=='Island':
            page.wait_for_timeout(250)
            page.screenshot(path=shots/'uv-corrected.png')
        raw=saved()
        maps,uv=read_glb(raw)[0]
        assert maps.keys()==before[0].keys()
        assert uv!=before[1]
        image=maps[slot]
        x=296 if mode=='Vertex' else 304
        a,b=image.getpixel((223,256)),image.getpixel((x,256))
        assert 61<a[0]<84 and abs(a[0]-b[0])<=2,(mode,slot,a,b)
        assert image.getpixel((223,348))==before[0][slot].getpixel((223,348))
        for key in maps:
            if key!=slot:assert maps[key].tobytes()==before[0][key].tobytes()
        page.keyboard.press('Control+z')
        restored,old=read_glb(saved())[0]
        assert old==before[1]
        assert all(restored[k].tobytes()==v.tobytes() for k,v in before[0].items())
        print(slot,mode,'exported RGB',a[:3],b[:3],'combined undo passed',flush=True)
        return raw
    page.route('https://texeldolphin.local/**',serve)
    page.goto('https://texeldolphin.local/index.html',wait_until='networkidle')
    page.locator('.filmstrip img').first.wait_for()
    setting=page.get_by_role('switch',name='Auto-fix seams')
    maps=page.get_by_role('combobox',name='Map',exact=True)
    for slot in ['emissiveMap','map']:
        data=seam_panel(slot=='emissiveMap')
        load('Emission.glb' if slot=='emissiveMap' else 'Diffuse.glb',data)
        expect(maps).to_have_value(slot)
        expect(setting).to_be_enabled()
        expect(setting).not_to_be_checked()
        before=read_glb(data)[0]
        if slot=='emissiveMap':
            expect(page.get_by_text('No Base color texture on this material.')).to_be_visible()
            assert len(maps.locator('option').all())==1
        setting.check()
        step()
        for mode in ['Vertex','Edge','Island','Polygon']:
            pick(mode)
            expect(setting).to_be_checked()
            if slot=='emissiveMap':capture('emission-'+mode.lower())
            if mode=='Edge':
                page.get_by_role('switch',name='Snap to pixels').check()
                drag(True)
                assert read_glb(saved())[0][1]==before[1]
                drag()
            else:btn('+U').click()
            raw=verify_change(mode,slot,before)
            if mode=='Island' and slot=='emissiveMap':edited=raw
        if slot=='map':capture('base')
    load('Reopened.glb',edited)
    expect(maps).to_have_value('emissiveMap')
    original=read_glb(edited)[0][0]['emissiveMap']
    btn('Texture').click()
    maps.select_option('map')
    expect(btn('Add image')).to_be_enabled()
    expect(btn('Apply resize')).to_have_count(0)
    capture('add-base')
    png=BytesIO()
    Image.new('RGB',(512,512),(84,102,151)).save(png,format='PNG')
    page.locator('.inspector input[type=file]').set_input_files({'name':'Color.png','mimeType':'image/png','buffer':png.getvalue()})
    expect(btn('Replace image')).to_be_enabled()
    both=read_glb(saved())[0][0]
    assert set(both)=={'map','emissiveMap'} and both['map'].getpixel((0,0))==(84,102,151,255)
    assert both['emissiveMap'].tobytes()==original.tobytes()
    page.keyboard.press('Control+z')
    expect(btn('Add image')).to_be_enabled()
    assert set(read_glb(saved())[0][0])=={'emissiveMap'}
    page.keyboard.press('Control+y')
    expect(btn('Replace image')).to_be_enabled()
    print('Emission-only GLB reopened. Adding a separate Base color and undo/redo passed',flush=True)
    # Choose Emission on a two-map material and verify Base color survives.
    maps.select_option('emissiveMap')
    btn('UV Editor').click()
    expect(maps).to_have_value('emissiveMap')
    pick('Island')
    setting.check()
    capture('both')
    btn('−U').click()
    after=read_glb(saved())[0][0]
    assert after['map'].tobytes()==both['map'].tobytes()
    assert after['emissiveMap'].tobytes()!=both['emissiveMap'].tobytes()
    page.set_viewport_size({'width':960,'height':660})
    pick('Edge')
    capture('compact')
    expect(setting).to_be_in_viewport()
    assert page.locator('.inspector').evaluate('el=>el.scrollWidth===el.clientWidth')
    if len(sys.argv)>3:
        page.set_viewport_size({'width':1487,'height':1058})
        load(sys.argv[3])
        expect(maps).to_have_value('emissiveMap')
        pick('Island')
        step()
        setting.check()
        capture('fbx')
        btn('+U').click()
        expect(page.locator('.toast')).to_contain_text('1 UV edge pair corrected')
        result=read_glb(saved())
        assert len(result)==3
        assert all(set(m)=={'emissiveMap'} for m,_ in result)
        assert sorted(m['emissiveMap'].getpixel((223,256))[0]!=61 for m,_ in result)==[False,False,True]
        print('Three-LOD Emission FBX with isolated edits passed',flush=True)
        btn('LOD Compare').click()
        if page.locator('.export-action button').is_disabled():
            page.get_by_role('switch',name='Approximate PBR').check()
        page.locator('.export-action button').click()
        page.wait_for_function('window.exportJob != null')
        assert page.evaluate('Object.keys(window.exportJob.files).length')==3
        if shots:(shots/'emission-export.json').write_text(page.evaluate('JSON.stringify(window.exportJob)'))
    assert not errors,errors
    browser.close()
