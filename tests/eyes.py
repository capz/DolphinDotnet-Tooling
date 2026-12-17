"""Use the actual AnimalTown wolf GLB, optionally followed by the spaniel GLB."""
import sys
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
    if page.locator('.export-action button').is_disabled():page.get_by_role('switch',name='Approximate PBR').check()
    page.locator('.export-action button').click()
    page.wait_for_function('window.exportJob != null')
    (out/'eyes-export.json').write_text(page.evaluate('JSON.stringify(window.exportJob)'))
    assert page.evaluate('Object.keys(window.exportJob.files).length')==1
    print('Placement, approval order, undo, redo, project, GLB and compiler handoff passed.',flush=True)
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
