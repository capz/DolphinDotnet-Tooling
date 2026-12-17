"""Exercise the Animation editor with a skinned model containing Running and Walking clips."""
import json,struct,sys
from pathlib import Path
from playwright.sync_api import sync_playwright,expect

out=Path(sys.argv[1]).resolve()
out.mkdir(parents=True,exist_ok=True)
source=Path(sys.argv[2]).resolve()
web=Path(__file__).resolve().parents[1]/'release/TexelDolphin/web'

def glb(data):
    end=20+struct.unpack_from('<I',data,12)[0]
    doc=json.loads(data[20:end])
    def accessor(index):
        a=doc['accessors'][index]
        view=doc['bufferViews'][a['bufferView']]
        n=a['count']*{'MAT4':16,'VEC4':4,'VEC3':3,'SCALAR':1}[a['type']]
        return struct.unpack_from('<'+str(n)+'f',data,end+8+view.get('byteOffset',0)+a.get('byteOffset',0))
    def keys(clip):
        samplers=clip['samplers']
        return {(doc['nodes'][ch['target']['node']]['name'],ch['target']['path']):accessor(
            samplers[ch['sampler']]['output']) for ch in clip['channels']}
    return {a['name']:keys(a) for a in doc['animations']},accessor(doc['skins'][0]['inverseBindMatrices'])

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path='/usr/bin/chromium',
        args=['--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
    page=browser.new_page(viewport={'width':1487,'height':1058})
    page.set_default_timeout(30000)
    page.on('dialog',lambda dialog:dialog.accept())
    errors=[]
    page.on('pageerror',lambda e:(errors.append(e.stack),print(e.stack,flush=True)))
    page.on('console',lambda m:print(m.text[:250],flush=True) if m.type=='error' or 'PropertyBinding' in m.text else None)
    page.add_init_script('''window.chrome.webview=Object.assign(new EventTarget(),{postMessage(data){
        window.exportJob=data;this.dispatchEvent(new MessageEvent('message',{data:{message:"Captured"}}))}})''')
    def serve(route):
        path=(web / route.request.url.removeprefix('https://texeldolphin.local/')).resolve()
        assert path.is_relative_to(web)
        route.fulfill(path=path)
    def btn(name):
        return page.get_by_role('button',name=name,exact=True)
    def option(name):
        return page.get_by_role('combobox',name=name,exact=True)
    def edit(name,v):
        field=page.get_by_role('spinbutton',name=name,exact=True)
        field.fill(str(v))
        field.press('Enter')
        page.wait_for_timeout(200)
    def shot(name):
        page.mouse.move(900,65)
        page.wait_for_timeout(280)
        page.screenshot(path=out/(name+'.png'))
    def saved(project=False):
        with page.expect_download() as save:page.keyboard.press('Control+Shift+s' if project else 'Control+s')
        raw=save.value.path().read_bytes()
        page.keyboard.press('Escape')
        return raw
    def load(name,raw):
        page.locator('main > input[type=file]').set_input_files({
          'name':name,'mimeType':'application/octet-stream','buffer':raw})
        expect(page.locator('.toast')).to_contain_text('Project opened' if name.endswith('.tdproj') else 'loaded')
        page.keyboard.press('Escape')
    def seek(t):
        page.locator('.time-ruler input').evaluate("""(el,t)=>{
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,t)
            el.dispatchEvent(new Event('input',{bubbles:true}))
        }""",t)
        page.wait_for_timeout(150)
    def handle():
        # Find a red X handle on the live projected skeleton.
        return page.locator('.bone-overlay').evaluate("""canvas=>{
            const box=canvas.getBoundingClientRect()
            const {width:w,height:h}=canvas
            const data=canvas.getContext('2d').getImageData(0,0,w,h).data
            const points=[]
            for(let i=0;i<data.length;i+=4){
                if(data[i]===255&&data[i+1]===103&&data[i+2]===120&&data[i+3]===255){
                    points.push([box.x+i/4%w,box.y+Math.floor(i/4/w)])
                }
            }
            return points[Math.floor(points.length/2)]
        }""")
    def drag(cancel=False):
        x,y=handle()
        page.mouse.move(x,y)
        page.mouse.down()
        page.mouse.move(x+18,y+13,steps=6)
        if cancel:page.keyboard.press('Escape')
        page.mouse.up()
        page.wait_for_timeout(300)
    page.route('https://texeldolphin.local/**',serve)
    page.goto('https://texeldolphin.local/index.html',wait_until='networkidle')
    page.locator('.filmstrip img').first.wait_for()
    btn('Animation').click()
    expect(btn('Play')).to_be_disabled()
    expect(page.locator('.rig-inspector')).to_contain_text('No joints')
    load('Fox.glb',source.read_bytes())
    original=glb(saved())
    btn('Animation').click()
    option('Animation clip').select_option(label='Walking')
    btn('LeftForeArm').click()
    seek(.4)
    shot('walking')
    print('Walking selected',page.locator('output').inner_text(),flush=True)
    assert glb(saved())==original
    drag(True)
    assert glb(saved())==original
    drag()
    assert glb(saved())[0]['Running']!=original[0]['Running']
    page.keyboard.press('Control+z')
    assert glb(saved())==original
    btn('Next frame').click()
    expect(page.locator('output')).to_contain_text('0.43')
    btn('Previous frame').click()
    option('Playback speed').select_option('0.5')
    btn('Play').click()
    page.wait_for_timeout(420)
    btn('Pause').click()
    assert not page.locator('output').inner_text().startswith('0.40')
    page.get_by_role('switch',name='Show bones').uncheck()
    shot('playback')
    page.get_by_role('switch',name='Show bones').check()
    btn('Go to start').click()
    option('Scope').select_option('clip')
    btn('Rotate').click()
    drag()
    assert glb(saved())[0]['Walking']!=original[0]['Walking']
    page.keyboard.press('Control+z')
    edit('Rotation Z',18)
    shot('rotate')
    rotated=glb(saved())
    assert rotated[0]['Walking']!=original[0]['Walking']
    assert rotated[0]['Running']==original[0]['Running'] and rotated[1]==original[1]
    page.keyboard.press('Control+z')
    assert glb(saved())==original
    page.keyboard.press('Control+y')
    assert glb(saved())==rotated
    btn('Joint pivot').click()
    edit('Position X',1)
    shot('pivot')
    moved=glb(saved())
    assert moved[1]!=original[1]
    page.set_viewport_size({'width':960,'height':660})
    shot('compact')
    page.set_viewport_size({'width':1487,'height':1058})
    expect(btn('Reset bone')).to_be_enabled()
    project=saved(True)
    btn('Reset bone').click()
    assert glb(saved())==original
    load('Fox.tdproj',project)
    expect(page.locator('.bone-tree')).to_be_visible()
    expect(btn('Joint pivot')).to_have_attribute('aria-pressed','true')
    expect(page.get_by_role('spinbutton',name='Position X')).to_have_value('1')
    assert glb(saved())==moved
    print('Clip isolation, undo, redo, pivot, reset and project reopening passed.',flush=True)
    btn('Optimize').click()
    page.locator('.size-strip img').last.wait_for()
    expect(btn('Apply optimization')).to_be_enabled(timeout=40000)
    btn('Apply optimization').click()
    assert glb(saved())==moved
    if page.locator('.export-action button').is_disabled():page.get_by_role('switch',name='Approximate PBR').check()
    page.locator('.export-action button').click()
    page.wait_for_function('window.exportJob != null')
    (out/'animation-export.json').write_text(page.evaluate('JSON.stringify(window.exportJob)'))
    assert page.evaluate('Object.keys(window.exportJob.files).length')==4
    print('Rig preserved through optimization and four-level export.',flush=True)
    if len(sys.argv)>3:
        load('Fox.fbx',Path(sys.argv[3]).read_bytes())
        btn('Animation').click()
        expect(btn('Play')).to_be_enabled()
        btn('Play').click()
        page.wait_for_timeout(400)
        btn('Pause').click()
        assert not page.locator('output').inner_text().startswith('0.00')
        expect(page.locator('.joint-row').first).to_be_visible()
        shot('fbx')
        before=glb(saved())
        edit('Rotation Z',7)
        assert glb(saved())!=before
        edited=glb(saved())
        position=page.locator('output').inner_text()
        load('FoxFBX.tdproj',saved(True))
        expect(btn('Play')).to_be_enabled()
        expect(page.locator('output')).to_have_text(position)
        assert glb(saved())==edited
        print('FBX playback, bone correction, GLB conversion and project reload passed.',flush=True)
    assert not errors,errors
    browser.close()
