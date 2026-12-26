"""Exercise editor loading, projects, playback, GLB and the SDK bridge.
Run after npm run build. Optionally pass the path to DolphinDotNet.Assets.
"""
import base64
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile

from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
web = (root / 'dist').resolve()
fixtures = json.loads(subprocess.check_output([
    'node', '--input-type=module', '-e', """
    import {archive,stage,gx,gj} from './tests/ninjaFixtures.js'
    const encode = bytes => Buffer.from(bytes).toString('base64')
    console.log(JSON.stringify({'demo.bml':encode(archive()),'map.rel':encode(stage()),'map.gvr':encode(gx()),'part.gj':encode(gj())}))
    """
], cwd=root))


def file(name, data=None):
    return {'name': name, 'mimeType': 'application/octet-stream',
            'buffer': data if data is not None else base64.b64decode(fixtures[name])}


def metadata(data):
    assert data[:4] == b'glTF'
    return json.loads(data[20:20+struct.unpack_from('<I',data,12)[0]])


with sync_playwright() as pw, tempfile.TemporaryDirectory() as work:
    browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM', '/usr/bin/chromium'),
                                 args=['--enable-unsafe-swiftshader','--disable-dev-shm-usage',
                                       '--use-gl=angle','--use-angle=swiftshader'])
    page = browser.new_page(viewport={'width': 1200, 'height': 820})
    page.set_default_timeout(120000)
    expect.set_options(timeout=120000)
    errors = []
    page.on('pageerror', lambda e: (errors.append(e.stack),print(e,flush=True)))
    page.on('dialog', lambda d: d.accept())
    page.add_init_script("""window.chrome??={};window.chrome.webview=Object.assign(new EventTarget(),{postMessage(data){
      window.job=data;this.dispatchEvent(new MessageEvent('message',{data:{message:"Captured"}}))}})""")

    def serve(route):
        path = (web / route.request.url.removeprefix('https://texeldolphin.local/')).resolve()
        assert path.is_relative_to(web)
        route.fulfill(path=path)

    page.route('https://texeldolphin.local/**', serve)
    page.goto('https://texeldolphin.local/index.html')
    expect(page.locator('.filename')).to_contain_text('Radio')
    picker = page.locator('main > input[type=file]').first
    for files, name, clip in [([file('demo.bml')], 'demo.gj', 'demo.njm'),
                              ([file('map.rel'),file('map.gvr')], 'map.rel', 'Stage')]:
        picker.set_input_files(files)
        expect(page.locator('.filename')).to_contain_text(name)
        expect(page.locator('.tabs .current')).to_have_text('Assets')
        page.keyboard.press('Escape')
        page.locator('.tabs').get_by_text('Animation',exact=True).click()
        expect(page.get_by_label('Animation clip')).to_contain_text(clip)
        page.get_by_title('Next frame').click()
        expect(page.locator('.transport output')).to_contain_text('0.03')
        with page.expect_download() as save:
            page.keyboard.press('Control+Shift+s')
        picker.set_input_files(file('again.tdproj',save.value.path().read_bytes()))
        expect(page.locator('.toast')).to_contain_text('Project opened')
        page.keyboard.press('Escape')
        expect(page.locator('.transport output')).to_contain_text('0.03')
        with page.expect_download() as save:
            page.keyboard.press('Control+s')
        exported = metadata(save.value.path().read_bytes())
        assert exported['animations'][0]['name'] == clip and exported['images']
        page.keyboard.press('Escape')
        page.evaluate('window.job=null')
        page.keyboard.press('Control+e')
        page.locator('.export-action button').click()
        page.wait_for_function('window.job?.files')
        job = page.evaluate('window.job')
        [(target, data)] = job['files'].items()
        assert target.endswith('.dndmodel') and not job['preparationErrors']
        source = Path(work) / 'source.glb'
        source.write_bytes(base64.b64decode(data))
        assert metadata(source.read_bytes())['animations'][0]['name'] == clip
        if len(sys.argv)>1:
            subprocess.run([sys.argv[1],'model',source,Path(work)/target,
                            '--texture-limit',str(job['limit']),'--mip-levels',str(job['mips'])],check=True)
            assert (Path(work)/target).stat().st_size>128
        print(name,clip,target,flush=True)
    def button(name):
        return page.get_by_role('button',name=name,exact=True)

    def dropdown(name):
        return page.get_by_role('combobox',name=name,exact=True)

    picker.set_input_files(file('demo.bml'))
    expect(page.locator('.filename')).to_contain_text('demo.gj')
    page.locator('.asset-inspector input[type=file]').first.set_input_files(file('part.gj'))
    button('Part').click()
    dropdown('Add part').select_option(label='part.gj')
    dropdown('Attach part.gj to').select_option(label='Node_0')
    page.get_by_title('Hide part.gj').click()
    page.get_by_title('Show part.gj').click()
    dropdown('FPS').select_option('60')
    expect(page.locator('.transport output')).to_contain_text('0.50')
    with page.expect_download() as save:
        page.keyboard.press('Control+Shift+s')
    picker.set_input_files(file('assembly.tdproj',save.value.path().read_bytes()))
    expect(page.locator('.toast')).to_contain_text('Project opened')
    page.keyboard.press('Escape')
    expect(dropdown('Attach part.gj to')).to_have_value('Node_0')
    expect(dropdown('FPS')).to_have_value('60')
    button('Batch export').click()
    dropdown('Output').select_option('parts')
    button('Current').click()
    page.evaluate('window.job=null')
    button('Export 2 files').click()
    page.wait_for_function('window.job?.files')
    assert len(page.evaluate('window.job.files'))==2
    page.keyboard.press('Escape')
    button('Batch export').click()
    page.locator('.asset-batch').get_by_text('Textures',exact=True).click()
    page.evaluate('window.job=null')
    button('Export 1 file').click()
    page.wait_for_function('window.job?.files')
    [(target,data)]=page.evaluate('window.job.files').items()
    assert target.endswith('.dndtex')
    image=Path(work)/'texture.png'
    image.write_bytes(base64.b64decode(data))
    assert image.read_bytes().startswith(b'\x89PNG')
    if len(sys.argv)>1:
        subprocess.run([sys.argv[1],'texture',image,Path(work)/target,'--mipmaps'],check=True)
        assert (Path(work)/target).read_bytes()[:4]==b'DNTX'
    page.keyboard.press('Escape')
    button('part.gj').click()
    button('Open in editor').click()
    expect(page.locator('.tabs .current')).to_have_text('Texture')
    expect(page.locator('.filename')).to_contain_text('part.gj')
    print('Assembly, bindings, project restore and batch export passed',flush=True)
    # The hidden SDK limit must not resize GLB textures.
    wide = b'GVRT' + struct.pack('<I',8+512*4*4) + struct.pack('>IHH',6,512,4) + bytes([255])*512*4*4
    picker.set_input_files([file('wide.gj',base64.b64decode(fixtures['part.gj'])),file('wide.gvr',wide)])
    expect(page.locator('.filename')).to_contain_text('wide.gj')
    button('Batch export').click()
    dropdown('Format').select_option('glb')
    with page.expect_download() as save:
        button('Export 1 file').click()
    glb = save.value.path().read_bytes()
    doc = metadata(glb)
    view = doc['bufferViews'][doc['images'][0]['bufferView']]
    png = 28 + struct.unpack_from('<I',glb,12)[0] + view.get('byteOffset',0)
    assert glb[png:png+4] == b'\x89PNG'
    assert struct.unpack_from('>II',glb,png+16) == (512,4)
    print('Batch GLB retained the original texture resolution',flush=True)
    page.keyboard.press('Escape')
    # Two RGBA8 images, the first with an additional 4x4 level.
    bank = b'GVMH' + struct.pack('<I',8) + struct.pack('>HHHH',0,2,0,1)
    bank += b'GVRT' + struct.pack('<I',328) + struct.pack('>IHH',0x106,8,8) + bytes([255])*320
    bank += b'GVRT' + struct.pack('<I',136) + struct.pack('>IHH',6,4,8) + bytes([255])*128
    picker.set_input_files([file('tiles.gvm',bank),file('part.gj')])
    expect(page.locator('.filename')).to_contain_text('part.gj')
    labels = page.locator('.texture-sizes span')
    button('tiles.gvm').click()
    expect(labels).to_have_text(['8 × 8','4 × 8'])
    expect(labels.first).to_be_visible()
    dropdown('Image').select_option('0')
    dropdown('Mip level').select_option('1')
    expect(labels).to_have_text(['4 × 4'])
    dropdown('Image').select_option('all')
    expect(labels).to_have_text(['8 × 8','4 × 8'])
    button('part.gj').click()
    expect(labels).to_have_count(0)
    print('Texture grid dimensions follow mip and model selection',flush=True)
    assert not errors, errors
    browser.close()
