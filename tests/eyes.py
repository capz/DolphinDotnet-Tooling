"""Use the actual AnimalTown wolf GLB, optionally followed by the spaniel GLB."""
import base64,json,struct,sys
from pathlib import Path
from playwright.sync_api import sync_playwright,expect

out=Path(sys.argv[1]).resolve()
out.mkdir(parents=True,exist_ok=True)
source=Path(sys.argv[2]).resolve()
web=Path(__file__).resolve().parents[1]/'release/TexelDolphin/web'

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path='/usr/bin/chromium',
        args=['--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
    page=browser.new_page(viewport={'width':1487,'height':1058})
    page.set_default_timeout(35000)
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
    def check_eyes(selector,count,assigned=True):
        # The wolf's embedded artwork has brown eyes. Only the assigned
        # Penguin mesh contributes turquoise pixels to the upper face.
        views=page.locator(selector)
        expect(views).to_have_count(count,timeout=35000)
        pixels=views.evaluate_all('''async elements=>Promise.all(elements.map(async el=>{
            if(el.decode)await el.decode()
            const canvas=document.createElement('canvas')
            const w=canvas.width=el.naturalWidth||el.width,h=canvas.height=el.naturalHeight||el.height
            const ctx=canvas.getContext('2d')
            ctx.drawImage(el,0,0)
            const data=ctx.getImageData(0,0,w,h/2).data
            let n=0
            for(let i=0;i<data.length;i+=4){
                const r=data[i],g=data[i+1],b=data[i+2]
                if(r<90&&g>100&&b>110&&Math.abs(g-b)<34&&g-r>45)n++
            }
            return n
        }))''')
        assert all((n>4 if assigned else n==0) for n in pixels),(selector,pixels)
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
    page.route('https://texeldolphin.local/**',serve)
    page.goto('https://texeldolphin.local/index.html',wait_until='networkidle')
    page.locator('.filmstrip img').first.wait_for()
    load('Wolf.glb',source.read_bytes())
    btn('Animation').click()
    check_eyes('.motion-work canvas[aria-label="3D view rig"]',1,False)
    btn('LOD Compare').click()
    check_eyes('.pair .viewport canvas',2,False)
    check_eyes('.filmstrip img',1,False)
    btn('Eyes').click()
    expect(option('Head joint')).to_have_value('Jaw')
    shot('stock')
    btn('Approve Penguin').click()
    btn('Approve Spaniel').click()
    btn('Preview Penguin').click()
    shot('wolf')
    page.get_by_role('switch',name='Show original').check()
    shot('original')
    page.get_by_role('switch',name='Show original').uncheck()
    def field(name):return page.get_by_role('spinbutton',name=name,exact=True)
    def drag(x,y,dx,dy):
        page.mouse.move(x,y)
        page.mouse.down()
        page.mouse.move(x+dx,y+dy,steps=4)
        page.mouse.up()
        page.wait_for_timeout(250)
    # On the reference wolf the left eye is at 411,439 in this viewport.
    drag(411,439,-9,5)
    assert int(field('Spacing').input_value())>228 and int(field('Height').input_value())<756
    page.keyboard.press('Control+z')
    expect(field('Spacing')).to_have_value('228')
    drag(411,367,0,-8)
    assert int(field('Size').input_value())>58
    page.keyboard.press('Control+z')
    page.get_by_role('switch',name='Mirror eyes').uncheck()
    edit('Height',745)
    btn('Screen right').click()
    expect(field('Height')).to_have_value('756')
    shot('independent')
    btn('Reset placement').click()
    option('Eye view').select_option('Side')
    shot('side')
    option('Eye view').select_option('Front')
    btn('Blink').click()
    page.wait_for_timeout(320)
    edit('Height',764)
    page.keyboard.press('Control+z')
    expect(page.get_by_role('spinbutton',name='Height')).to_have_value('756')
    page.keyboard.press('Control+y')
    expect(page.get_by_role('spinbutton',name='Height')).to_have_value('764')
    page.locator('.approvals > div').nth(1).drag_to(page.locator('.approvals > div').first)
    expect(page.locator('.approvals small').first.locator('..')).to_contain_text('Penguin')
    project=saved(True)
    (out/'Wolf.tdproj').write_bytes(project)
    model=saved()
    (out/'Wolf-edited.glb').write_bytes(model)
    load('Wolf.tdproj',project)
    expect(option('Head joint')).to_have_value('Jaw')
    expect(page.get_by_role('spinbutton',name='Height')).to_have_value('764')
    shot('reopened')
    load('Wolf.glb',model)
    btn('Eyes').click()
    expect(page.locator('.approvals small').first.locator('..')).to_contain_text('Penguin')
    expect(page.get_by_role('spinbutton',name='Height')).to_have_value('764')
    option('Preview animation').select_option(label='Walking')
    btn('Play').click()
    page.wait_for_timeout(580)
    shot('walking')
    btn('Pause').click()
    btn('LOD Compare').click()
    expect(page.get_by_role('switch',name='Approximate PBR')).not_to_be_checked()
    page.locator('.export-action button').click()
    page.wait_for_function('window.exportJob != null')
    (out/'eyes-export.json').write_text(page.evaluate('JSON.stringify(window.exportJob)'))
    assert page.evaluate('Object.keys(window.exportJob.files).length')==1
    print('Placement, approval order, undo, redo, project, GLB and compiler handoff passed.',flush=True)
    check_eyes('.pair .viewport canvas',2)
    # Previewing a different style is temporary. All LODs use the default.
    load('Wolf.tdproj',project)
    btn('Preview Wolf').click()
    btn('Animation').click()
    rig='.motion-work canvas[aria-label="3D view rig"]'
    option('Animation clip').select_option(label='Walking')
    page.get_by_role('switch',name='Show bones').uncheck()
    btn('Play').click()
    page.wait_for_timeout(350)
    check_eyes(rig,1)
    btn('Pause').click()
    timeline=page.get_by_role('slider',name='Animation time')
    timeline.click(position={'x':timeline.bounding_box()['width']*.45,'y':5})
    shot('animation-eyes')
    check_eyes(rig,1)
    option('Animation clip').select_option(label='Rest pose')
    page.get_by_role('switch',name='Show bones').check()
    check_eyes(rig,1)
    print('Animation uses the assigned preset during playback, scrubbing and rest.',flush=True)
    btn('Optimize').click()
    expect(btn('Apply optimization')).to_be_enabled(timeout=35000)
    check_eyes('.pair .viewport canvas',2)
    check_eyes('.size-strip img',4)
    shot('optimizer-model')
    btn('All LODs').click()
    check_eyes('.all-levels img',4)
    shot('optimizer-all')
    # Paint the underlying textured face through the screen-right iris.
    btn('Polygon').click()
    page.mouse.click(303,358)
    expect(page.get_by_title('Undo',exact=True)).to_be_enabled()
    page.keyboard.press('Control+z')
    expect(btn('Apply optimization')).to_be_enabled(timeout=35000)
    btn('Apply optimization').click()
    page.keyboard.press('Escape')
    option('Level of detail b').select_option('3')
    check_eyes('.pair .viewport canvas',2)
    check_eyes('.filmstrip img',4)
    shot('compare')
    load('Wolf-optimized.tdproj',saved(True))
    check_eyes('.pair .viewport canvas',2)
    check_eyes('.filmstrip img',4)
    page.evaluate('window.exportJob=null')
    expect(page.get_by_role('switch',name='Approximate PBR')).not_to_be_checked()
    page.locator('.export-action button').click()
    page.wait_for_function('window.exportJob != null')
    job=page.evaluate('window.exportJob')
    assert len(job['files'])==4
    for data in job['files'].values():
        glb=base64.b64decode(data)
        doc=json.loads(glb[20:20+struct.unpack_from('<I',glb,12)[0]])
        assert len(doc['meshes'])==1
        profile=base64.b64decode(doc['asset']['extras']['animalTownEyes'])
        assert profile[8:11]==bytes([6,20,5]) and int.from_bytes(profile[38:40],'big')==764
    (out/'eyes-lod-export.json').write_text(json.dumps(job))
    print('Assigned eyes on every preview, priority picking and four clean LOD exports passed.',flush=True)
    if len(sys.argv)>3:
        load('villager_cockerspaniel.glb',Path(sys.argv[3]).read_bytes())
        btn('Eyes').click()
        expect(option('Head joint')).to_have_value('Bone_022')
        btn('Approve Penguin').click()
        btn('Play').click()
        page.wait_for_timeout(580)
        shot('spaniel')
        btn('Pause').click()
        page.locator('.eye-inspector summary').click()
        expect(option('Second joint')).to_have_value('Bone_021')
        expect(field('Weight %')).to_have_value('38')
        page.set_viewport_size({'width':960,'height':660})
        shot('compact')
        print('Animated wolf, two-joint spaniel fit and compact view passed.',flush=True)
    assert not errors,errors
    browser.close()
