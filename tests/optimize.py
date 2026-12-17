"""Check optimized atlases, independent LODs, cancellation and exported UVs."""
from pathlib import Path
import json,struct,sys
from playwright.sync_api import sync_playwright,expect
from panel import seam_panel,read_glb

web=Path(__file__).resolve().parents[1]/'release/TexelDolphin/web'
shots=Path(sys.argv[1]) if len(sys.argv)>1 else None
if len(sys.argv)>2:web=Path(sys.argv[2]).resolve()
if shots:shots.mkdir(parents=True,exist_ok=True)

def document(raw):
    return json.loads(raw[20:20+struct.unpack_from('<I',raw,12)[0]])

def layered_panel():
    # One image referenced by two color slots plus a second UV channel.
    raw=seam_panel()
    doc=document(raw)
    doc['nodes'][0]['name']='Body_LOD0'
    mat=doc['materials'][0]
    mat['pbrMetallicRoughness']['baseColorTexture']={'index':0}
    mat['normalTexture']={'index':0,'texCoord':1}
    doc['meshes'][0]['primitives'][0]['attributes']['TEXCOORD_1']=1
    header=json.dumps(doc).encode()
    header+=b' '*(-len(header)%4)
    body=struct.pack('<I4s',len(header),b'JSON')+header+raw[20+struct.unpack_from('<I',raw,12)[0]:]
    return raw[:8]+struct.pack('<I',12+len(body))+body

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path='/usr/bin/chromium',
        args=['--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
    page=browser.new_page(viewport={'width':1487,'height':1058})
    page.set_default_timeout(60000)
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
        if shots:page.screenshot(path=shots/('optimizer-'+name+'.png'))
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
        btn('Optimize').click()
        page.keyboard.press('Escape')
    page.route('https://texeldolphin.local/**',serve)
    page.goto('https://texeldolphin.local/index.html',wait_until='networkidle')
    page.locator('.filmstrip img').first.wait_for()
    def ready():
        page.wait_for_timeout(160)
        page.locator('.bake-state').wait_for(state='hidden')
        expect(btn('Apply optimization')).to_be_enabled()
    def option(name,value):
        page.get_by_role('combobox',name=name,exact=True).select_option(str(value))
    def switch(name):
        return page.get_by_role('switch',name=name,exact=True)
    def widths(uv):
        u=struct.unpack('<'+str(len(uv)//4)+'f',uv)[::2]
        return max(u[:4])-min(u[:4]),max(u[4:8])-min(u[4:8])
    def reopen_project():
        with page.expect_download() as save:page.keyboard.press('Control+Shift+s')
        project=save.value
        assert project.suggested_filename.endswith('.tdproj')
        page.locator('main > input[type=file]').set_input_files({
            'name':project.suggested_filename,'mimeType':'application/octet-stream','buffer':project.path().read_bytes()})
        expect(page.locator('.toast')).to_contain_text('Project opened',timeout=20000)
        page.keyboard.press('Escape')
    def export_job(name,count):
        page.evaluate("window.exportJob=null")
        if page.locator('.export-action button').is_disabled():switch('Approximate PBR').check()
        page.locator('.export-action button').click()
        page.wait_for_function('window.exportJob != null')
        assert page.evaluate('Object.keys(window.exportJob.files).length')==count
        if shots:(shots/(name+'-export.json')).write_text(page.evaluate('JSON.stringify(window.exportJob)'))
        page.locator('.scrim').wait_for(state='hidden')
        page.keyboard.press('Escape')

    if '--fast' not in sys.argv:
        btn('Optimize').click()
        ready()
        page.mouse.click(362,488)
        ready()
        expect(page.get_by_role('alert')).to_contain_text('Critical')
        btn('Low').click()
        page.mouse.click(525,543)
        ready()
        btn('High').click()
        btn('Brush').click()
        page.mouse.move(301,614)
        page.mouse.down()
        page.mouse.move(317,620,steps=4)
        page.mouse.up()
        ready()
        page.mouse.move(745,47)
        expect(page.locator('header [title="Undo"]')).to_be_enabled()
        page.locator('.size-strip img').last.wait_for()
        capture('radio')
        btn('Atlas').click()
        capture('atlas')
        expect(page.locator('.packed canvas')).to_be_visible()
        btn('All LODs').click()
        capture('all')
        assert page.locator('.all-levels img').count()==3
        btn('Model').click()
        page.set_viewport_size({'width':960,'height':660})
        capture('compact')
        expect(btn('Apply optimization')).to_be_in_viewport(ratio=1)
        expect(btn('Cancel')).to_be_in_viewport(ratio=1)
        assert page.locator('.optimizer').evaluate('el=>el.scrollWidth===el.clientWidth')
        page.keyboard.press('Control+s')
        expect(page.locator('.toast')).to_contain_text('before saving')
        btn('Cancel').click()
        page.set_viewport_size({'width':1487,'height':1058})
        expect(page.locator('header [title="Undo"]')).to_be_disabled()
        print('Radio painting, three authored levels, preview modes, compact layout and cancel passed',flush=True)

    source=seam_panel()
    load('Emission.glb',source)
    ready()
    expect(page.locator('.opt-budget')).to_contain_text('340 KiB')
    expect(page.locator('.size-strip select')).to_have_count(4)
    page.mouse.click(400,487)
    ready()
    expect(page.get_by_role('alert')).to_contain_text('Critical')
    option('Critical minimum',32)
    expect(page.get_by_role('alert')).to_contain_text('cannot fit')
    expect(btn('Apply optimization')).to_be_disabled()
    page.keyboard.press('Control+z')
    ready()
    switch('Fix seams').uncheck()
    ready()
    switch('Fix seams').check()
    ready()
    btn('All LODs').click()
    page.locator('.all-levels img').last.wait_for()
    capture('four')
    btn('Model').click()
    btn('LOD 3').click()
    switch('Link priorities').uncheck()
    btn('Normal').click()
    page.mouse.click(400,487)
    ready()
    btn('Critical').click()
    page.mouse.click(150,480)
    ready()
    btn('Atlas').click()
    capture('small')
    btn('Apply optimization').click()
    raw=saved()
    if shots:(shots/'optimized.glb').write_bytes(raw)
    result=read_glb(raw)
    assert len(result)==4
    for i,(maps,uv) in enumerate(result):
        n=256>>i
        im=maps['emissiveMap']
        assert im.size==(n,n)
        a,b=widths(uv)
        print('LOD',i,n,'widths in pixels',round(a*n,2),round(b*n,2),flush=True)
        assert (b>a if i<3 else a>b)
        coords=struct.unpack('<16f',uv)
        assert all(0<=v<=1 for v in coords)
        for start in [0,8]:
            x,y=[int(n*sum(coords[start+k:start+8:2])/4) for k in (0,1)]
            r,g,b,alpha=im.getpixel((x,y))
            assert 40<r<120 and 105<g<185 and 120<b<200 and alpha==255,(i,r,g,b,alpha)
    page.keyboard.press('Control+z')
    restored=read_glb(saved())
    assert len(restored)==1 and restored[0][1]==read_glb(source)[0][1]
    assert restored[0][0]['emissiveMap'].tobytes()==read_glb(source)[0][0]['emissiveMap'].tobytes()
    page.keyboard.press('Control+y')
    again=read_glb(saved())
    assert [item[1] for item in again]==[item[1] for item in result]
    reopen_project()
    export_job('emission',4)
    print('Four Emission atlases, independent priority override, pixels, budget, overflow, undo and redo passed',flush=True)
    btn('Optimize').click()
    ready()
    expect(page.locator('.opt-budget')).to_contain_text('1 MiB')
    option('LOD 0 texture size',128)
    ready()
    btn('Apply optimization').click()
    assert read_glb(saved())[0][0]['emissiveMap'].size==(128,128)
    load('Reopened.glb',raw)
    ready()
    expect(page.locator('.size-strip select')).to_have_count(4)
    expect(page.locator('.opt-budget')).not_to_contain_text('same mesh')
    btn('Cancel').click()
    load('Base.glb',seam_panel(False))
    ready()
    btn('Polygon').click()
    page.mouse.click(400,487)
    ready()
    btn('Apply optimization').click()
    for maps,uv in read_glb(saved()):
        assert len(uv)==10*8
        assert set(maps)=={'map'}
    print('Rebaking from master, GLB reopening and isolated polygon splits passed',flush=True)
    load('Layered.glb',layered_panel())
    ready()
    btn('Atlas').click()
    expect(page.locator('.packed option')).to_have_count(3)
    page.mouse.click(400,487)
    ready()
    btn('Apply optimization').click()
    reopen_project()
    layered=saved()
    for maps,uv in read_glb(layered):
        assert maps['map'].tobytes()==maps['emissiveMap'].tobytes()
        assert widths(uv)[1]>widths(uv)[0]
    doc=document(layered)
    for m in doc['materials']:assert m['normalTexture']['texCoord']==1
    for mesh in doc['meshes']:assert 'TEXCOORD_1' in mesh['primitives'][0]['attributes']
    load('Layered-reopened.glb',layered)
    ready()
    expect(page.locator('.opt-budget')).not_to_contain_text('same mesh')
    btn('Cancel').click()
    print('Shared Base color and Emission, normal UV1 and named LOD reload passed',flush=True)
    if len(sys.argv)>3 and sys.argv[3]!='--fast':
        load(sys.argv[3])
        ready()
        page.mouse.click(385,495)
        ready()
        btn('LOD 1').click()
        capture('fbx')
        btn('Apply optimization').click()
        reopen_project()
        fbx=read_glb(saved())
        assert sorted(m['emissiveMap'].width for m,_ in fbx)==[64,128,256]
        export_job('fbx',3)
        print('FBX authored levels and native export job passed',flush=True)
    if len(sys.argv)>4 and sys.argv[4]!='--fast':
        load(sys.argv[4])
        ready()
        btn('High').click()
        btn('Brush').click()
        page.mouse.click(282,458)
        ready()
        expect(page.locator('header [title="Undo"]')).to_be_enabled()
        capture('rig')
        btn('Apply optimization').click()
        reopen_project()
        rig=saved()
        doc=document(rig)
        assert len(doc['animations'])==len(document(Path(sys.argv[4]).read_bytes())['animations'])
        assert doc['skins'] and len(doc['meshes'])==4
        export_job('rig',4)
        print('Skinned GLB preserved skin and animation clips',flush=True)
    assert not errors,errors
    browser.close()
