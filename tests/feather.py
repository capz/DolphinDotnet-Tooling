"""Drive local brush strokes in the packaged editor and compare exported pixels."""
from pathlib import Path
import sys
from PIL import Image
from playwright.sync_api import sync_playwright,expect
from panel import painted_panel,encode_panel,check_glb,read_glb

web=Path(__file__).resolve().parents[1]/'release/TexelDolphin/web'
shots=Path(sys.argv[1]) if len(sys.argv)>1 else None
if len(sys.argv)>2:
    web=Path(sys.argv[2]).resolve()
if shots:
    shots.mkdir(parents=True,exist_ok=True)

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
        page.wait_for_timeout(350)
        if shots:page.screenshot(path=shots/('feather-'+name+'.png'))
    def png():
        with page.expect_download() as job:button('Save PNG').click()
        return Image.open(job.value.path()).convert('RGBA')
    def live():
        return page.locator('.viewport canvas').evaluate('el=>el.toDataURL()')
    def drag(cancel=False):
        page.mouse.move(286,316)
        page.mouse.down()
        page.mouse.move(286,776,steps=32)
        if cancel:page.keyboard.press('Escape')
        page.mouse.up()
        page.mouse.move(2,2)
        page.wait_for_timeout(350)
    def sample(show=False):
        button('Feather brush').click()
        button('Two regions').click()
        page.mouse.click(180,534)
        expect(button('Pick B')).to_have_attribute('aria-pressed','true')
        if show:capture('pick')
        page.mouse.click(403,546)
        expect(button('Region B')).to_be_visible()
        for label,n in [('Radius (px)',48),('Strength (%)',100)]:
            control=page.get_by_role('spinbutton',name=label)
            control.fill(str(n))
            control.press('Enter')
        page.mouse.move(286,571)
        expect(page.locator('.atlas .feather-ring')).to_have_count(2)
        if show:capture('brush')
    page.route('https://texeldolphin.local/**',serve)
    page.goto('https://texeldolphin.local/index.html',wait_until='networkidle')
    page.locator('.filmstrip img').first.wait_for()
    data,uv=painted_panel()
    page.locator('main > input[type=file]').set_input_files({'name':'Painted_panel.glb','mimeType':'model/gltf-binary','buffer':data})
    page.get_by_text('Painted_panel.glb',exact=True).wait_for()
    page.locator('.scrim').wait_for(state='hidden')
    page.keyboard.press('Escape')
    before=png()
    sample(True)
    base=live()
    drag(True)
    expect(button('Apply blend')).to_be_disabled()
    assert live()==base
    drag()
    capture('review')
    expect(button('Apply blend')).to_be_enabled()
    painted=live()
    assert painted!=base
    compare=page.get_by_role('switch',name='Show original')
    compare.check()
    page.wait_for_timeout(350)
    assert live()==base
    compare.uncheck()
    page.wait_for_timeout(350)
    assert live()==painted
    page.keyboard.press('Control+z')
    expect(button('Apply blend')).to_be_disabled()
    page.keyboard.press('Control+y')
    expect(button('Apply blend')).to_be_enabled()
    blend=page.get_by_role('combobox',name='Blend')
    blend.select_option('toB')
    page.wait_for_timeout(300)
    assert live()!=painted
    blend.select_option('both')
    page.wait_for_timeout(300)
    assert live()==painted
    button('UV Editor').click()
    expect(page.locator('.toast')).to_contain_text('Apply the blend')
    page.keyboard.press('Escape')
    button('Cancel').click()
    assert png().tobytes()==before.tobytes()
    print('Draft comparison, undo/redo, navigation guard, Escape and Cancel passed',flush=True)
    sample()
    drag()
    button('Apply blend').click()
    after=png()
    def gap(im,y):
        return max(abs(a-b) for a,b in zip(im.getpixel((223,y)),im.getpixel((288,y))))
    print('Center RGB gap',gap(before,256),'to',gap(after,256),'stripe',gap(before,350),'to',gap(after,350),flush=True)
    assert gap(before,256)==42 and gap(after,256)<=2
    assert gap(before,350)==gap(after,350)
    assert after.crop((0,0,175,512)).tobytes()==before.crop((0,0,175,512)).tobytes()
    assert after.getpixel((224,256))==after.getpixel((223,256))
    with page.expect_download() as save:page.keyboard.press('Control+s')
    check_glb(save.value.path().read_bytes(),uv,after)
    page.keyboard.press('Control+z')
    assert png().tobytes()==before.tobytes()
    page.keyboard.press('Control+y')
    assert png().tobytes()==after.tobytes()
    print('Committed PNG, embedded GLB, UV bytes and single-step undo/redo passed',flush=True)
    # Pick a flat texel from an Emission-only panel with the UV overlay on.
    # Sample from the left and paint along both sides of the split.
    data,uv=encode_panel(before,emission=True)
    page.locator('main > input[type=file]').set_input_files({
        'name':'Painted_emission.glb','mimeType':'model/gltf-binary','buffer':data})
    page.get_by_text('Painted_emission.glb',exact=True).wait_for()
    page.locator('.scrim').wait_for(state='hidden')
    page.keyboard.press('Escape')
    expect(page.get_by_role('combobox',name='Map')).to_have_value('emissiveMap')
    button('Feather brush').click()
    expect(button('Edge')).to_have_attribute('aria-pressed','true')
    expect(button('Apply blend')).to_be_disabled()
    base=live()
    page.mouse.click(180,534)
    expect(button('Apply blend')).to_be_disabled()
    page.mouse.move(286,571)
    expect(page.locator('.viewport .feather-edge')).to_have_count(1)
    expect(page.locator('.atlas .feather-edge')).to_have_count(2)
    expect(button('Apply blend')).to_be_disabled()
    page.mouse.click(286,571)
    page.mouse.move(2,2)
    expect(page.locator('.edge-status')).to_contain_text('1 shared edge')
    expect(button('Apply blend')).to_be_enabled()
    capture('edge')
    blended=live()
    assert blended!=base
    compare.check()
    capture('edge-original')
    assert live()==base
    expect(page.locator('.feather-edge')).to_have_count(0)
    compare.uncheck()
    for label,n,default in [('Strength (%)',48,100),('Radius (px)',6,24)]:
        control=page.get_by_role('spinbutton',name=label)
        control.fill(str(n))
        control.press('Enter')
        page.wait_for_timeout(300)
        assert live()!=blended
        control.fill(str(default))
        control.press('Enter')
        page.wait_for_timeout(300)
        assert live()==blended
    page.keyboard.press('Control+z')
    expect(button('Apply blend')).to_be_disabled()
    page.keyboard.press('Control+y')
    button('Apply blend').click()
    edge=png()
    page.keyboard.press('Escape')
    capture('edge-applied')
    for y in [128,205,256,315,380]:
        assert gap(edge,y)<=2,(y,gap(edge,y))
    assert gap(edge,350)==gap(before,350)
    assert edge.getpixel((223,256))==(56,139,151,255)
    assert edge.getpixel((223,380))!=edge.getpixel((223,256))
    assert edge.getpixel((180,256))==before.getpixel((180,256))
    with page.expect_download() as save:page.keyboard.press('Control+s')
    raw=save.value.path().read_bytes()
    check_glb(raw,uv,edge)
    assert list(read_glb(raw)[0][0])==['emissiveMap']
    page.keyboard.press('Control+z')
    assert png().tobytes()==before.tobytes()
    page.keyboard.press('Control+y')
    assert png().tobytes()==edge.tobytes()
    page.keyboard.press('Control+z')
    print('One-click edge preview, local samples, Emission export and undo/redo passed',flush=True)
    button('Feather brush').click()
    button('Pick color').click()
    picker=button('Sample texture')
    expect(picker).to_have_attribute('aria-pressed','true')
    def pick_pixel(x,y,zoom=1,image=before):
        box=page.get_by_label('UV canvas').bounding_box()
        scale=(min(box['width'],box['height'])-44)*zoom/image.width
        page.mouse.click(box['x']+box['width']/2+(x-image.width/2)*scale,box['y']+box['height']/2+(y-image.height/2)*scale)
        expected='#%02X%02X%02X'%image.getpixel((x,y))[:3]
        expect(page.get_by_label('Picked color')).to_have_text(expected)
    pick_pixel(144,240)
    expect(page.locator('.feather-sample')).to_have_count(1)
    picker.click()
    page.get_by_title('Zoom in',exact=True).click()
    pick_pixel(376,240,1.25)
    page.get_by_title('Fit texture',exact=True).click()
    picker.click()
    pick_pixel(144,240)
    base=live()
    for label,n in [('Radius (px)',42),('Strength (%)',100)]:
        control=page.get_by_role('spinbutton',name=label)
        control.fill(str(n))
        control.press('Enter')
    page.mouse.move(286,571)
    expect(page.locator('.atlas .feather-ring')).to_have_count(2)
    page.mouse.down()
    page.mouse.move(286,520,steps=6)
    page.mouse.move(286,615,steps=12)
    page.mouse.up()
    page.wait_for_timeout(300)
    expect(button('Apply blend')).to_be_enabled()
    if shots:page.screenshot(path=shots/'feather-picked-color.png')
    assert live()!=base
    compare.check()
    page.wait_for_timeout(300)
    assert live()==base
    compare.uncheck()
    page.keyboard.press('Control+z')
    expect(button('Apply blend')).to_be_disabled()
    page.keyboard.press('Control+y')
    button('Apply blend').click()
    painted=png()
    assert gap(painted,256)<=2
    assert painted.getpixel((288,256))==before.getpixel((144,240))
    assert painted.getpixel((288,350))==before.getpixel((288,350))
    with page.expect_download() as save:page.keyboard.press('Control+s')
    raw=save.value.path().read_bytes()
    check_glb(raw,uv,painted)
    assert list(read_glb(raw)[0][0])==['emissiveMap']
    page.keyboard.press('Control+z')
    assert png().tobytes()==before.tobytes()
    page.keyboard.press('Control+y')
    assert png().tobytes()==painted.tobytes()
    print('Texture picker, Emission-only painting, GLB and undo/redo passed',flush=True)
    # Three LODs reference one base-color map. Local edits detach only LOD 2.
    # An optional FBX made from the same GLB exercises the flipped map and
    # captures a real compiler request for native-loader verification.
    models=[{'name':'Brush_LODs.glb','mimeType':'model/gltf-binary','buffer':painted_panel(3)[0]}]
    if len(sys.argv)>3:models.append(Path(sys.argv[3]).resolve())
    for model in models:
        name=model['name'] if isinstance(model,dict) else model.name
        page.locator('main > input[type=file]').set_input_files(model)
        page.get_by_text(name,exact=True).wait_for()
        page.locator('.filmstrip img').first.wait_for()
        button('Texture').click()
        page.keyboard.press('Escape')
        lod=page.get_by_role('combobox',name='Level of detail edit')
        before=png()
        button('Feather brush').click()
        shared=page.get_by_role('switch',name='All 3 linked meshes')
        expect(shared).not_to_be_checked()
        page.mouse.click(286,571)
        button('Apply blend').click()
        local=png()
        assert gap(local,256)<=2
        lod.select_option('0')
        assert png().tobytes()==before.tobytes()
        lod.select_option('2')
        page.keyboard.press('Control+z')
        expect(page.get_by_role('switch',name='All 3 linked meshes')).to_be_visible()
        button('Feather brush').click()
        shared.check()
        page.mouse.click(286,571)
        if name.endswith('.fbx'):
            capture('linked')
            expect(button('Cancel')).to_be_in_viewport(ratio=1)
        button('Apply blend').click()
        lod.select_option('0')
        assert png().tobytes()==local.tobytes()
        print(name,'isolated and shared texture edits passed',flush=True)
        if name.endswith('.fbx'):
            button('LOD Compare').click()
            if page.locator('.export-action button').is_disabled():
                page.get_by_role('switch',name='Approximate PBR').check()
            page.locator('.export-action button').click()
            page.wait_for_function('window.exportJob != null')
            assert page.evaluate('Object.keys(window.exportJob.files).length')==3
            if shots:(shots/'feather-export.json').write_text(page.evaluate('JSON.stringify(window.exportJob)'))
            button('Texture').click()
    # Check the larger image path. Make two flat fields on a 2048 px atlas.
    large=Image.new('RGB',(2048,2048),(100,140,170))
    large.paste((124,145,170),(1024,0,2048,2048))
    page.locator('main > input[type=file]').set_input_files({
        'name':'Large.glb','mimeType':'model/gltf-binary','buffer':encode_panel(large)[0]})
    page.get_by_text('Large.glb',exact=True).wait_for()
    page.locator('.scrim').wait_for(state='hidden')
    page.keyboard.press('Escape')
    sample()
    page.evaluate('''() => {
        window.costs=[]
        document.querySelector('.viewport canvas').addEventListener('pointermove',event=>{
            if(event.buttons)window.costs.push(performance.now()-event.timeStamp)
        })
    }''')
    drag()
    expect(button('Apply blend')).to_be_enabled()
    print('2048 px median pointer latency (ms)',page.evaluate('costs.sort((a,b)=>a-b)[Math.floor(costs.length/2)]'),flush=True)
    page.keyboard.down('Alt')
    page.mouse.move(160,510)
    page.mouse.down()
    page.mouse.move(180,530,steps=4)
    page.mouse.up()
    page.keyboard.up('Alt')
    button('Apply blend').click()
    result=png()
    assert result.size==(2048,2048)
    assert abs(result.getpixel((895,1024))[0]-result.getpixel((1152,1024))[0])<=2
    # Check that all controls fit at the supported minimum size.
    page.set_viewport_size({'width':960,'height':660})
    button('Feather brush').click()
    expect(button('Edge')).to_have_attribute('aria-pressed','true')
    expect(button('Cancel')).to_be_in_viewport(ratio=1)
    capture('edge-compact')
    button('Two regions').click()
    expect(button('Apply blend')).to_be_in_viewport(ratio=1)
    expect(button('Cancel')).to_be_in_viewport(ratio=1)
    capture('compact')
    assert page.locator('.inspector').evaluate('el=>el.scrollWidth===el.clientWidth')
    button('Pick color').click()
    pick_pixel(512,960,image=result)
    capture('compact-color')
    expect(button('Cancel')).to_be_in_viewport(ratio=1)
    assert page.locator('.inspector').evaluate('el=>el.scrollWidth===el.clientWidth')
    assert not errors,errors
    browser.close()
