"""Round-trip projects through the packaged editor and through a fresh document."""
from pathlib import Path
import json,struct,sys
from playwright.sync_api import sync_playwright,expect
from panel import seam_panel,read_glb

web=Path(__file__).resolve().parents[1]/'release/TexelDolphin/web'
shots=Path(sys.argv[1]) if len(sys.argv)>1 else None
if len(sys.argv)>2:web=Path(sys.argv[2]).resolve()
if shots:shots.mkdir(parents=True,exist_ok=True)

def unpack(data):
    assert data.startswith(b'TDPROJ\r\n')
    version,n=struct.unpack_from('<II',data,8)
    assert version==1
    manifest=json.loads(data[48:48+n])
    start=48+n
    blocks=[]
    for size in manifest['lengths']:
        blocks.append(data[start:start+size])
        start+=size
    assert start==len(data)
    return manifest['document'],blocks

def regions(data,applied=False):
    doc,blocks=unpack(data)
    state=doc['stages'][-1]['applied'] if applied else doc['pending']
    return (state['config'],state['view'],[[blocks[p['weights']] for p in level['parts']] for level in state['levels']])

def equal_glb(first,second):
    a,b=read_glb(first),read_glb(second)
    assert len(a)==len(b)
    for (maps,uv),(actual,coords) in zip(a,b):
        assert uv==coords and set(maps)==set(actual)
        for k,im in maps.items():
            assert im.size==actual[k].size and im.tobytes()==actual[k].tobytes()

def external_image(source):
    end=20+struct.unpack_from('<I',source,12)[0]
    doc=json.loads(source[20:end])
    image=doc['bufferViews'].pop()
    start=end+8+image['byteOffset']
    png=source[start:start+image['byteLength']]
    data=source[end+8:start]
    doc['buffers'][0]['byteLength']=len(data)
    doc['images']=[{'uri':'textures/Panel.png'}]
    meta=json.dumps(doc).encode()
    meta+=b' '*(-len(meta)%4)
    header=struct.pack('<4sIII4s',b'glTF',2,28+len(meta)+len(data),len(meta),b'JSON')
    return header+meta+struct.pack('<I4s',len(data),b'BIN\0')+data,png

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path='/usr/bin/chromium',
        args=['--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
    page=browser.new_page(viewport={'width':1487,'height':1058})
    page.set_default_timeout(45000)
    page.on('dialog',lambda dialog:dialog.accept())
    errors=[]
    page.on('pageerror',lambda e: (errors.append(e.stack),print(e.stack,flush=True)))
    def serve(route):
        path=(web / route.request.url.removeprefix('https://texeldolphin.local/')).resolve()
        assert path.is_relative_to(web)
        route.fulfill(path=path)
    def btn(name):
        return page.get_by_role('button',name=name,exact=True)
    def option(name):
        return page.get_by_role('combobox',name=name,exact=True)
    def toggle(name):
        return page.get_by_role('switch',name=name,exact=True)
    def capture(name):
        page.wait_for_timeout(300)
        if shots:page.screenshot(path=shots/('project-'+name+'.png'))
    def saved(method='key'):
        with page.expect_download() as save:
            if method=='toolbar':btn('Save project').click()
            elif method=='menu':
                btn('File').click()
                page.locator('.menu button').filter(has_text='Save project').click()
            else:page.keyboard.press('Control+s' if method=='glb' else 'Control+Shift+s')
        raw=save.value.path().read_bytes()
        page.keyboard.press('Escape')
        assert save.value.suggested_filename.endswith('.glb' if method=='glb' else '.tdproj')
        return raw
    def ready():
        page.locator('.size-strip img').last.wait_for()
        page.locator('.bake-state').wait_for(state='hidden')
        expect(btn('Apply optimization')).to_be_enabled()
    def open_file(name,data=None,menu=False,bad=False):
        file=Path(name).resolve() if data is None else {'name':name,'mimeType':'application/octet-stream','buffer':data}
        if menu:
            btn('File').click()
            with page.expect_file_chooser() as picker:btn('Open project…').click()
            picker.value.set_files(file)
        else:page.locator('main > input[type=file]').set_input_files(file)
        page.locator('.scrim').wait_for(state='hidden')
        expect(page.locator('.toast')).to_contain_text('Could not open project' if bad else
            'Project opened' if name.endswith('.tdproj') else 'loaded',timeout=20000)
        page.keyboard.press('Escape')
    page.route('https://texeldolphin.local/**',serve)
    page.goto('https://texeldolphin.local/index.html',wait_until='networkidle')
    page.locator('.filmstrip img').first.wait_for()
    if '--fast' not in sys.argv:
        btn('Optimize').click()
        ready()
        page.mouse.click(362,488)
        ready()
        btn('High').click()
        btn('Brush').click()
        page.mouse.click(303,614)
        ready()
        page.mouse.move(800,60)
        radio=saved('toolbar')
        if shots:(shots/'Radio.tdproj').write_bytes(radio)
        page.reload(wait_until='networkidle')
        page.locator('.filmstrip img').first.wait_for()
        open_file('Radio.tdproj',radio,menu=True)
        ready()
        expect(btn('Brush')).to_have_attribute('aria-pressed','true')
        expect(btn('High')).to_have_attribute('aria-pressed','true')
        assert regions(saved('menu'))==regions(radio)
        btn('File').click()
        page.locator('.menu button').filter(has_text='Save project').hover()
        capture('menu')
        page.keyboard.press('Escape')
        page.mouse.move(800,66)
        capture('resume')
        page.set_viewport_size({'width':960,'height':660})
        capture('compact')
        expect(btn('Save project')).to_be_in_viewport(ratio=1)
        assert page.locator('header').evaluate('el=>el.scrollWidth===el.clientWidth')
        page.set_viewport_size({'width':1487,'height':1058})
        btn('Cancel').click()
        print('Fresh app restored the sample, settings, brush and priority marks. Menu, toolbar and compact layout passed.',flush=True)

    source=seam_panel()
    open_file('Progress.glb',source)
    btn('Optimize').click()
    ready()
    page.mouse.click(400,487)
    ready()
    btn('LOD 2').click()
    toggle('Link priorities').uncheck()
    toggle('Fix seams').uncheck()
    option('LOD 2 texture size').select_option('128')
    option('Critical minimum').select_option('4')
    btn('Low').click()
    btn('Polygon').click()
    page.mouse.click(165,453)
    ready()
    btn('Atlas').click()
    draft=saved()
    cfg,view,weights=regions(draft)
    assert cfg=={'sizes':[256,128,128,32],'minimum':4,'fix':False}
    assert weights[2]!=weights[1] and weights[0]==weights[1]==weights[3]
    assert view['mode']=='Atlas' and view['tool']=='Polygon' and not view['linked'] and view['index']==2
    if shots:(shots/'Progress.tdproj').write_bytes(draft)
    btn('Apply optimization').click()
    original_result=saved('glb')
    applied=saved('toolbar')
    assert regions(applied,True)==regions(draft)
    if shots:(shots/'Applied.tdproj').write_bytes(applied)
    open_file('Progress.tdproj',draft)
    ready()
    expect(option('LOD 2 texture size')).to_have_value('128')
    expect(toggle('Link priorities')).not_to_be_checked()
    expect(toggle('Fix seams')).not_to_be_checked()
    expect(btn('Low')).to_have_attribute('aria-pressed','true')
    expect(btn('Atlas')).to_have_attribute('aria-pressed','true')
    capture('draft')
    corrupt=bytearray(draft)
    corrupt[-1]^=1
    open_file('Corrupt.tdproj',bytes(corrupt),bad=True)
    assert regions(saved())==regions(draft)
    btn('Apply optimization').click()
    equal_glb(original_result,saved('glb'))
    open_file('Applied.tdproj',applied,menu=True)
    equal_glb(original_result,saved('glb'))
    btn('Optimize').click()
    ready()
    expect(page.locator('.opt-budget')).to_contain_text('1 MiB')
    assert regions(saved())==regions(draft)
    btn('Model').click()
    btn('High').click()
    page.mouse.click(165,453)
    ready()
    nested=saved()
    assert regions(nested)!=regions(draft)
    open_file('Nested.tdproj',nested)
    ready()
    assert regions(saved())==regions(nested)
    btn('Cancel').click()
    equal_glb(original_result,saved('glb'))
    print('Draft, applied and nested edits, per-LOD overrides, UV splits, export pixels, Cancel and corruption recovery passed.',flush=True)

    model,png=external_image(source)
    btn('Texture').click()
    option('Map').select_option('map')
    page.locator('.inspector input[type=file]').set_input_files({'name':'Color.png','mimeType':'image/png','buffer':png})
    expect(btn('Replace image')).to_be_enabled()
    btn('UV Editor').click()
    btn('Select all').click()
    btn('+U').click()
    changed=saved('glb')
    assert read_glb(changed)[2][1]!=read_glb(original_result)[2][1]
    assert set(read_glb(changed)[2][0])=={'map','emissiveMap'}
    edited=saved()
    assert unpack(edited)[0]['stages'][-1]['edited']
    open_file('Edited.tdproj',edited)
    equal_glb(changed,saved('glb'))
    btn('Optimize').click()
    ready()
    assert regions(saved())==regions(draft)
    btn('Apply optimization').click()
    updated=saved('glb')
    reapplied=saved()
    assert len(unpack(reapplied)[0]['stages'])==3
    open_file('Reapplied.tdproj',reapplied)
    equal_glb(updated,saved('glb'))
    print('UV edits, added Base color, priorities and a second Apply survived reopening.',flush=True)

    page.locator('main > input[type=file]').set_input_files([
        {'name':'Sidecar.glb','mimeType':'model/gltf-binary','buffer':model},
        {'name':'Panel.png','mimeType':'image/png','buffer':png},
        {'name':'Unrelated.png','mimeType':'image/png','buffer':png}])
    expect(page.locator('.toast')).to_contain_text('loaded')
    sidecar=saved()
    doc,blocks=unpack(sidecar)
    assert {f['name']:blocks[f['data']] for f in doc['inputs']}=={'Sidecar.glb':model,'Panel.png':png}
    open_file('Sidecar.tdproj',sidecar)
    equal_glb(source,saved('glb'))
    print('Only referenced sidecars included. Reopened without any external files.',flush=True)

    if len(sys.argv)>3 and sys.argv[3]!='--fast':
        open_file(sys.argv[3])
        btn('Optimize').click()
        ready()
        page.mouse.click(400,487)
        ready()
        fbx=saved()
        model,blocks=unpack(fbx)
        assert blocks[model['inputs'][0]['data']]==Path(sys.argv[3]).read_bytes()
        btn('Apply optimization').click()
        result=saved('glb')
        open_file('Reopen.tdproj',fbx)
        ready()
        assert regions(saved())==regions(fbx)
        btn('Apply optimization').click()
        equal_glb(result,saved('glb'))
        print('Three-level FBX reopened with original bytes, priorities, UVs and textures.',flush=True)
    assert not errors,errors
    browser.close()
