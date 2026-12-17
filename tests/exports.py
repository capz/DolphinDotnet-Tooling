"""Run the packaged editor with the real compiler bridge. The picker and Explorer are simulated."""
import json,struct,subprocess,sys,zipfile
from copy import deepcopy
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
from panel import seam_panel

out=Path(sys.argv[1]).resolve()
bridge=Path(sys.argv[2]).resolve()
web=Path(__file__).resolve().parents[1]/'release/TexelDolphin/web'
out.mkdir(parents=True,exist_ok=True)
results=[]
opened=[]

def incompatible(raw,level,oversized=False):
    # Give a single level either a third UV set (compiler rejection) or too
    # many vertices (editor rejection). All compiler responses are genuine.
    end=20+struct.unpack_from('<I',raw,12)[0]
    doc=json.loads(raw[20:end])
    node=next(n for n in doc['nodes'] if n.get('name','').endswith('_LOD'+str(level)))
    if 'children' in node:node=doc['nodes'][node['children'][0]]
    mesh=deepcopy(doc['meshes'][node['mesh']])
    attrs=mesh['primitives'][0]['attributes']
    if oversized:
        for key in ('POSITION','TEXCOORD_0'):
            accessor=deepcopy(doc['accessors'][attrs[key]])
            accessor.pop('bufferView')
            accessor['count']=65536
            attrs[key]=len(doc['accessors'])
            doc['accessors'].append(accessor)
    else:attrs['TEXCOORD_2']=attrs['TEXCOORD_0']
    node['mesh']=len(doc['meshes'])
    doc['meshes'].append(mesh)
    head=json.dumps(doc).encode()
    head+=b' '*(-len(head)%4)
    body=struct.pack('<I4s',len(head),b'JSON')+head+raw[end:]
    return raw[:8]+struct.pack('<I',12+len(body))+body

def desktop(job):
    if job=='openExportFolder':
        opened.append(results[-1]['folder'])
        return {'opened':True}
    source=out/'job.json'
    source.write_text(json.dumps(job))
    raw=subprocess.check_output(['dotnet',str(bridge),str(out),str(source)],text=True)
    result=json.loads(raw)
    results.append(result)
    print(result,flush=True)
    return result

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path='/usr/bin/chromium',
        args=['--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
    page=browser.new_page(viewport={'width':1487,'height':1058})
    page.set_default_timeout(60000)
    page.on('dialog',lambda dialog:dialog.accept())
    errors=[]
    page.on('pageerror',lambda e: (errors.append(e.stack),print(e.stack,flush=True)))
    def serve(route):
        path=(web / route.request.url.removeprefix('https://texeldolphin.local/')).resolve()
        assert path.is_relative_to(web)
        route.fulfill(path=path)
    def btn(name):
        return page.get_by_role('button',name=name,exact=True)
    def toggle(name):
        return page.get_by_role('switch',name=name,exact=True)
    def load(name,model):
        page.locator('main > input[type=file]').set_input_files({
            'name':name,'mimeType':'model/gltf-binary','buffer':model})
        expect(page.locator('.toast')).to_contain_text('loaded',timeout=30000)
        page.keyboard.press('Escape')
    def export(count,saved):
        button=page.locator('.export-action button')
        if button.is_disabled():toggle('Approximate PBR').check()
        button.click()
        expect(page.get_by_role('dialog')).to_be_visible(timeout=60000)
        expect(page.locator('#export-title')).to_contain_text(f'{saved} of {count}')
        result=results[-1]
        assert len(result['saved'])==saved and len(result['failed'])==count-saved
        assert not list(out.glob('.texeldolphin-*'))
        if not saved:
            assert not result['folder']
            expect(btn('Open output folder')).to_have_count(0)
            return
        path=Path(result['folder'])
        assert set(f.name for f in path.iterdir())==set(result['saved'])|{'Export.txt'}
        log=(path/'Export.txt').read_text()
        assert all('Saved   '+name in log for name in result['saved'])
        for name,error in result['failed'].items():
            assert 'Failed   '+name in log and error in log
            assert 'TEXCOORD_2' in error or '65,535 vertices' in error
            expect(page.locator('.level-results li').filter(has_text=name)).to_contain_text(error)
    def shot(name):
        page.mouse.move(60,80)
        page.wait_for_timeout(300)
        assert page.get_by_role('dialog').evaluate('d=>d.scrollWidth===d.clientWidth && d.scrollHeight===d.clientHeight')
        page.screenshot(path=out/('export-'+name+'.png'))

    page.expose_function('desktop',desktop)
    page.add_init_script('''window.chrome.webview=Object.assign(new EventTarget(),{
        async postMessage(request){
            const data=await window.desktop(request)
            this.dispatchEvent(new MessageEvent('message',{data}))
        }
    })''')
    page.route('https://texeldolphin.local/**',serve)
    page.goto('https://texeldolphin.local/index.html',wait_until='networkidle')
    page.locator('.filmstrip img').first.wait_for()
    with page.expect_download() as save:page.keyboard.press('Control+s')
    load('Radio.glb',incompatible(save.value.path().read_bytes(),2))
    export(3,2)
    assert list(results[-1]['failed'])==['Radio_LOD2.dndmodel']
    page.wait_for_timeout(7300)
    shot('partial')
    page.set_viewport_size({'width':960,'height':660})
    shot('compact')
    btn('Open output folder').click()
    expect(btn('Open output folder')).to_be_enabled()
    assert opened==[results[-1]['folder']]
    btn('Close').click()
    page.set_viewport_size({'width':1487,'height':1058})
    toggle('All LODs').uncheck()
    before=set(out.glob('TexelDolphin-*'))
    export(1,0)
    assert before==set(out.glob('TexelDolphin-*'))
    shot('failed')
    page.keyboard.press('Escape')
    expect(page.get_by_role('dialog')).to_have_count(0)
    print('Last LOD failure, persistence, compact window, folder request and all failed passed.',flush=True)

    for mixed in (True,False):
        raw=seam_panel(False,4)
        load('Panel.glb',incompatible(raw,1) if mixed else raw)
        btn('Optimize').click()
        page.locator('.size-strip img').last.wait_for()
        page.mouse.click(400,487)
        expect(page.get_by_role('alert')).to_contain_text('Critical',timeout=20000)
        btn('LOD 3').click()
        expect(page.get_by_role('combobox',name='LOD 3 texture size')).to_have_value('32')
        btn('Apply optimization').click()
        page.keyboard.press('Escape')
        toggle('All LODs').check()
        export(4,3 if mixed else 4)
        assert 'Panel_LOD3.dndmodel' in results[-1]['saved']
        if mixed:assert list(results[-1]['failed'])==['Panel_LOD1.dndmodel']
        shot('middle' if mixed else 'complete')
        btn('Close').click()
    load('Mixed.glb',incompatible(incompatible(raw,1),2,oversized=True))
    export(4,2)
    assert results[-1]['saved']==['Mixed_LOD0.dndmodel','Mixed_LOD3.dndmodel']
    assert '65,535 vertices' in results[-1]['failed']['Mixed_LOD2.dndmodel']
    assert 'TEXCOORD_2' in results[-1]['failed']['Mixed_LOD1.dndmodel']
    btn('Close').click()
    page.get_by_role('combobox',name='Target').select_option('glb')
    with page.expect_download() as save:page.locator('.export-action button').click()
    with zipfile.ZipFile(save.value.path()) as archive:
        assert sorted(archive.namelist())==[f'Mixed_LOD{i}.glb' for i in range(4)]
    print('Combined preparation and compiler errors and independent GLB export passed.',flush=True)
    assert not errors,errors
    browser.close()
    print('Optimized 32 px LOD saved despite detail warning and an earlier compiler error. Full export passed.',flush=True)
