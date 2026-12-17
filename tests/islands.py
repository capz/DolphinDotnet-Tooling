"""Drive the packaged editor and check geometry exported after a live island edit."""
import json
import math
from pathlib import Path
import struct
import sys
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
web = root / 'release/TexelDolphin/web'
if len(sys.argv)>2:
    web = Path(sys.argv[2]).resolve()
captures = Path(sys.argv[1]) if len(sys.argv)>1 else None
if captures:
    captures.mkdir(parents=True, exist_ok=True)

def center(element):
    box = element.bounding_box()
    return box['x'] + box['width']/2, box['y'] + box['height']/2

def save_attributes(page):
    with page.expect_download() as job:
        page.keyboard.press('Control+s')
    data = job.value.path().read_bytes()
    end = 20 + struct.unpack_from('<I', data, 12)[0]
    doc = json.loads(data[20:end])
    assert len(doc['meshes']) == 12 and doc['images']
    def read(index):
        accessor = doc['accessors'][index]
        view = doc['bufferViews'][accessor['bufferView']]
        fmt = {'VEC3':'<fff','VEC2':'<ff'}[accessor['type']]
        assert accessor['componentType'] == 5126
        start = end + 8 + view.get('byteOffset', 0) + accessor.get('byteOffset', 0)
        stride = view.get('byteStride', struct.calcsize(fmt))
        return [struct.unpack_from(fmt, data, start + i*stride) for i in range(accessor['count'])]
    return [{key: read(index) for key,index in mesh['primitives'][0]['attributes'].items()
             if key in ['POSITION','TEXCOORD_0']} for mesh in doc['meshes']]

def check_attributes(before, after, scale, degrees):
    changed = []
    for old,new in zip(before, after, strict=True):
        assert old['POSITION'] == new['POSITION']
        changed.extend((a,b) for a,b in zip(old['TEXCOORD_0'],new['TEXCOORD_0'],strict=True) if a != b)
    # The radio grille consists of 66 vertices, including two pivot vertices.
    assert 64 <= len(changed) <= 66, len(changed)
    u,v = zip(*(a for a,b in changed))
    cx,cy = (min(u)+max(u))/2, (min(v)+max(v))/2
    rot = scale * complex(math.cos(math.radians(degrees)),math.sin(math.radians(degrees)))
    for a,b in changed:
        pivot = complex(cx,cy)
        expected = pivot + (complex(*a)-pivot) * rot
        assert abs(complex(*b)-expected) < 1e-6

def check_translation(before,after,count):
    deltas=[]
    for a,b in zip(before,after,strict=True):
        assert a['POSITION']==b['POSITION']
        for (u,v),(x,y) in zip(a['TEXCOORD_0'],b['TEXCOORD_0'],strict=True):
            if (u,v)!=(x,y):
                deltas.append((x-u,y-v))
    assert len(deltas)==count,len(deltas)
    assert all(math.dist(delta,deltas[0])<1e-6 for delta in deltas)
    return deltas[0]

def check_surface(page,before,capture,live_view):
    switch=page.get_by_role('switch',name='Drag texture in 3D')
    expect(switch).not_to_be_checked()
    box=page.locator('.island-box')
    # Start on a different mesh. A single click must resolve the new UVs.
    page.get_by_role('combobox',name='Mesh',exact=True).select_option(index=1)
    switch.check()
    expect(page.locator('footer')).to_contain_text('Orbit (Alt + LMB)')
    grille=(154,590)
    page.mouse.click(*grille)
    page.get_by_text('66 vertices selected').wait_for()
    start=center(box)
    capture('drag-3d-before')
    original=live_view()
    def move():
        page.mouse.move(*grille)
        page.mouse.down()
        page.mouse.move(132,577,steps=4)
    move()
    shifted=center(box)
    assert shifted[0]>start[0]+10 and shifted[1]>start[1]+4
    assert live_view()!=original
    page.mouse.up()
    capture('drag-3d-after')
    page.keyboard.press('Control+z')
    assert math.dist(center(box),start)<.1
    assert live_view()==original
    page.keyboard.press('Control+y')
    assert math.dist(center(box),shifted)<.1
    du,dv=check_translation(before,save_attributes(page),66)
    assert du>0 and dv>0
    page.keyboard.press('Control+z')
    move()
    page.keyboard.press('Escape')
    page.mouse.up()
    assert math.dist(center(box),start)<.1
    assert save_attributes(page)==before
    page.keyboard.down('Shift')
    page.mouse.click(320,544)
    page.keyboard.up('Shift')
    page.get_by_text('122 vertices selected').wait_for()
    page.get_by_role('switch',name='Snap to pixels').check()
    move()
    page.mouse.up()
    delta=check_translation(before,save_attributes(page),122)
    assert all(abs(n*2048-round(n*2048))<.001 for n in delta)
    page.keyboard.press('Control+z')
    page.keyboard.down('Alt')
    move()
    page.mouse.up()
    page.keyboard.up('Alt')
    assert save_attributes(page)==before
    page.get_by_title('Frame model',exact=True).click()
    page.get_by_title('Orbit with left mouse').click()
    expect(switch).not_to_be_checked()
    page.get_by_role('switch',name='Snap to pixels').uncheck()
    print('Live 3D drag, cross-mesh pick, saved UVs, group snapping, undo, cancel and camera controls passed',flush=True)

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path='/usr/bin/chromium',
        args=['--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
    page = browser.new_page(viewport={'width':1487, 'height':1058},device_scale_factor=1)
    errors = []
    page.on('pageerror', lambda e: errors.append(e.stack))
    page.on('console', lambda m: errors.append(m.text[:300]) if m.type=='error' else None)
    page.on('dialog', lambda d: d.accept())
    def serve(route):
        path = (web / route.request.url.removeprefix('https://texeldolphin.local/')).resolve()
        assert path.is_relative_to(web)
        route.fulfill(path=path)
    def capture(name):
        if captures:
            page.keyboard.press("Escape")
            page.locator(".toast").wait_for(state="hidden")
            page.screenshot(path=captures/(name+'.png'))
    def enter(field,value):
        field.fill(str(value))
        field.press('Enter')
    def live_view():
        return page.locator('.viewport canvas').evaluate('el => el.toDataURL()')
    page.route('https://texeldolphin.local/**', serve)
    page.goto('https://texeldolphin.local/index.html',wait_until='networkidle')
    page.locator('.filmstrip img').first.wait_for()
    page.get_by_role('button',name='UV Editor',exact=True).click()
    scale = page.get_by_role('spinbutton',name='Uniform scale')
    angle = page.get_by_role('spinbutton',name='Rotation')
    expect(scale).to_be_disabled()
    atlas = page.locator('.atlas canvas')
    uv = atlas.bounding_box()
    page.mouse.click(uv['x']+uv['width']*.4, uv['y']+uv['height']*.4)
    page.get_by_text('66 vertices selected').wait_for()
    box = page.locator('.island-box')
    expect(box.locator('[data-handle="scale"]')).to_have_count(4)
    expect(scale).to_have_value('100')
    expect(angle).to_have_value('0')
    before = save_attributes(page)
    capture('uv')
    original = live_view()
    cx,cy = center(box)
    x,y = center(box.locator('.bottom.right'))
    page.mouse.move(x,y)
    page.mouse.down()
    page.mouse.move(cx+(x-cx)*.75, cy+(y-cy)*.75, steps=5)
    assert abs(float(scale.input_value())-75) < 1
    assert live_view() != original
    page.mouse.up()
    scaled = scale.input_value()
    page.keyboard.press('Control+z')
    expect(scale).to_have_value('100')
    page.keyboard.press('Control+y')
    expect(scale).to_have_value(scaled)
    print('Live scaling and single-step undo/redo passed', flush=True)
    enter(scale,75)
    x,y = center(box.locator('[data-handle="rotate"]'))
    page.mouse.move(x,y)
    page.mouse.down()
    page.keyboard.down('Shift')
    r = math.hypot(x-cx,y-cy)
    turn = math.radians(33)
    page.mouse.move(cx+r*math.sin(turn),cy-r*math.cos(turn),steps=5)
    expect(angle).to_have_value('30')
    assert math.dist((cx,cy),center(box))<.2
    page.mouse.up()
    page.keyboard.up('Shift')
    page.mouse.move(450,100)
    capture('uv-transformed')
    check_attributes(before, save_attributes(page), .75, 30)
    print('Rotation snap, shared pivot, unchanged geometry and exported GLB coordinates passed',flush=True)
    page.mouse.move(*center(box.locator('.top.left')))
    page.mouse.down()
    page.mouse.move(cx,cy)
    page.keyboard.press('Escape')
    page.mouse.up()
    expect(scale).to_have_value('75')
    page.keyboard.press('Control+z')
    expect(angle).to_have_value('0')
    enter(angle,-22.5)
    expect(angle).to_have_value('-22.5')
    enter(scale,-10)
    expect(scale).to_have_value('75')
    enter(scale,100)
    enter(angle,0)
    assert save_attributes(page)==before
    print('Cancel, numeric input, invalid scale rejection and exact reset passed',flush=True)
    # Add a second chart and move the pair by dragging the original one.
    page.keyboard.down('Shift')
    page.mouse.click(uv['x']+uv['width']*.7, uv['y']+uv['height']*.32)
    page.keyboard.up('Shift')
    assert box.bounding_box()['width']>uv['width']*.65
    pair = center(box)
    page.mouse.move(cx,cy)
    page.mouse.down()
    page.mouse.move(cx+12,cy-7,steps=3)
    page.mouse.up()
    assert math.dist((pair[0]+12,pair[1]-7),center(box))<.2
    enter(scale,80)
    enter(angle,15)
    assert math.dist((pair[0]+12,pair[1]-7),center(box))<.2
    for i in range(3):
        page.keyboard.press('Control+z')
    assert save_attributes(page)==before
    # Deselect first so that picking one chart again checks group isolation.
    page.mouse.click(uv['x']+3,uv['y']+3)
    expect(scale).to_be_disabled()
    page.mouse.click(cx,cy)
    page.get_by_text('66 vertices selected').wait_for()
    print('Shift selection, group pivot, history and re-selection passed',flush=True)
    check_surface(page,before,capture,live_view)
    page.set_viewport_size({'width':1120,'height':720})
    angle.scroll_into_view_if_needed()
    expect(angle).to_be_in_viewport()
    expect(scale).to_be_in_viewport()
    capture('uv-compact')
    page.get_by_role('button',name='Edge',exact=True).click()
    expect(page.get_by_role('switch',name='Drag texture in 3D')).to_have_count(0)
    expect(box).to_have_count(0)
    page.get_by_role('button',name='Vertex',exact=True).click()
    expect(box).to_have_count(0)
    print('Compact inspector and other selection modes passed',flush=True)
    assert not errors, errors
    browser.close()
