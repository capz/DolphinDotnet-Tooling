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
    import {archive,stage,gx} from './tests/ninjaFixtures.js'
    const encode = bytes => Buffer.from(bytes).toString('base64')
    console.log(JSON.stringify({'demo.bml':encode(archive()),'map.rel':encode(stage()),'map.gvr':encode(gx())}))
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
    page.set_default_timeout(60000)
    expect.set_options(timeout=60000)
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
    assert not errors, errors
    browser.close()
