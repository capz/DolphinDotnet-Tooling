"""Compare two resizes of the same embedded GLB in the packaged editor."""
from io import BytesIO
import json
from pathlib import Path
import struct
import sys
from PIL import Image
from playwright.sync_api import sync_playwright, expect

web = Path(__file__).resolve().parents[1] / 'release/TexelDolphin/web'
shots = Path(sys.argv[1]) if len(sys.argv)>1 else None
if len(sys.argv)>2:
    web = Path(sys.argv[2]).resolve()
if shots:
    shots.mkdir(parents=True,exist_ok=True)

# Two distinct UV charts on a single flat panel. Both borders have the same
# source color. High-frequency detail on opposite sides filters differently.
def test_model():
    png = BytesIO()
    image = Image.new('RGB',(512,512),(22,34,46))
    pixels = image.load()
    for y in range(64,448):
        for x in range(384):
            u = 32+x if x<192 else 96+x
            v = y-64
            d = min(x,383-x,v,383-v)
            color = (42+v//12,137+v//12,158+v//12)
            if d<14:
                color = (24,56,71)
            elif d<21:
                color = (130,208,211)
            elif 84<=v<100 or 108<=v<124:
                color = (243,209,127)
            elif 272<=v<312:  # an intentional two-tone stripe
                color = (252,169,61) if x<192 else (28,60,78)
            elif 184<=x<=190 or 193<=x<=199:
                color = tuple(c+(29 if x<192 else -29) for c in color)
            if (min(x,383-x)-40)**2+(min(v,383-v)-40)**2 < 11**2:
                color = (24,56,71)
            pixels[u,y] = color
    image.save(png,format='PNG')
    uv = [n/512 for n in (32,448,224,448,224,64,32,64,288,448,480,448,480,64,288,64)]
    pieces = [struct.pack('<24f', *[a for x in (-1,0) for a in (x,-1,0,x+1,-1,0,x+1,1,0,x,1,0)]),
              struct.pack('<16f',*uv),struct.pack('<12H',0,1,2,0,2,3,4,5,6,4,6,7),png.getvalue()]
    views = [{'buffer':0,'byteOffset':sum(map(len,pieces[:i])),'byteLength':len(p)} for i,p in enumerate(pieces)]
    data = b''.join(pieces)
    doc = {'asset':{'version':'2.0'},'scene':0,'scenes':[{'nodes':[0]}],'nodes':[{'mesh':0,'name':'Painted panel'}],
           'meshes':[{'primitives':[{'attributes':{'POSITION':0,'TEXCOORD_0':1},'indices':2,'material':0}]}],
           'materials':[{'pbrMetallicRoughness':{'metallicFactor':0,'baseColorTexture':{'index':0}}}],
           'textures':[{'source':0}],'images':[{'bufferView':3,'mimeType':'image/png'}],
           'buffers':[{'byteLength':len(data)}], 'bufferViews':views,
           'accessors':[{'bufferView':0,'componentType':5126,'count':8,'type':'VEC3','min':[-1,-1,0],'max':[1,1,0]},
                        {'bufferView':1,'componentType':5126,'count':8,'type':'VEC2'},
                        {'bufferView':2,'componentType':5123,'count':12,'type':'SCALAR'}]}
    def chunk(tag, b, pad):
        b += pad*((-len(b))%4)
        return struct.pack('<I4s',len(b),tag)+b
    body = chunk(b'JSON',json.dumps(doc).encode(),b' ')+chunk(b'BIN\0',data,b'\0')
    return struct.pack('<4sII',b'glTF',2,len(body)+12)+body, pieces[1]

def check_glb(data,uv,expected):
    end = 20 + struct.unpack_from('<I',data,12)[0]
    doc = json.loads(data[20:end])
    def view(index):
        v = doc['bufferViews'][index]
        start = end+8+v.get('byteOffset',0)
        return data[start:start+v['byteLength']]
    attrs = doc['meshes'][0]['primitives'][0]['attributes']
    assert view(doc['accessors'][attrs['TEXCOORD_0']]['bufferView']) == uv
    tex = Image.open(BytesIO(view(doc['images'][0]['bufferView']))).convert('RGBA')
    assert tex.size == expected.size and tex.tobytes() == expected.tobytes()

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path='/usr/bin/chromium',
        args=['--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
    page = browser.new_page(viewport={'width':1487,'height':1058})
    errors = []
    page.on('pageerror',lambda e: errors.append(e.stack))
    page.on('dialog',lambda d: d.accept())
    def serve(route):
        path = (web/route.request.url.removeprefix('https://texeldolphin.local/')).resolve()
        assert path.is_relative_to(web)
        route.fulfill(path=path)
    def click(label):
        page.get_by_role('button',name=label,exact=True).click()
    def capture(name):
        if shots:
            page.mouse.move(1,1)
            page.wait_for_timeout(450)
            page.screenshot(path=shots/(name+'.png'))
    def resize():
        width.fill('64')
        click('Apply resize')
        page.locator('.caption').filter(has_text='64 × 64 px').wait_for()
        page.wait_for_timeout(400)
    def undo():
        page.keyboard.press('Control+z')
        expect(width).to_have_value('512')
    def png():
        with page.expect_download() as job:
            click('Save PNG')
        return Image.open(job.value.path()).convert('RGBA')
    def gap(im,y):
        return max(abs(a-b) for a,b in zip(im.getpixel((27,y)),im.getpixel((36,y))))
    page.route('https://texeldolphin.local/**',serve)
    page.goto('https://texeldolphin.local/index.html',wait_until='networkidle')
    page.locator('.filmstrip img').first.wait_for()
    click('Texture')
    width=page.get_by_label('Width',exact=True)
    smart=page.get_by_role('switch',name='Smart seam correction')
    expect(smart).to_be_checked()
    width.fill('512')
    capture('texture')
    model,uv = test_model()
    page.locator('main > input[type=file]').set_input_files(
        {'name':'Painted_panel.glb','mimeType':'model/gltf-binary','buffer':model})
    page.get_by_text('Painted_panel.glb',exact=True).wait_for()
    page.locator('.scrim').wait_for(state='hidden')
    if not smart.count():
        click('Texture')
    expect(smart).to_be_checked()
    page.get_by_label('Filter').select_option('Nearest')
    expect(smart).to_have_count(0)
    page.get_by_label('Filter').select_option('Smooth')
    smart.uncheck()
    resize()
    capture('seam-before')
    before = png()
    undo()
    smart.check()
    resize()
    expect(page.locator('.toast')).to_contain_text('1 UV edge pair corrected')
    capture('seam-after')
    after = png()
    assert gap(before,32)>20 and gap(after,32)==0, (gap(before,32),gap(after,32))
    assert gap(before,44)>100 and gap(before,44)==gap(after,44)
    assert after.getpixel((18,32))==before.getpixel((18,32))
    assert after.getpixel((28,32))==after.getpixel((27,32))  # final padding
    print('Max RGB difference, middle border:',gap(before,32),'to',gap(after,32),
          'painted stripe:',gap(before,44),'to',gap(after,44),flush=True)
    undo()
    page.keyboard.press('Control+y')
    expect(width).to_have_value('64')
    assert png().tobytes()==after.tobytes()
    with page.expect_download() as save:
        page.keyboard.press('Control+s')
    check_glb(save.value.path().read_bytes(),uv,after)
    undo()
    page.get_by_role('switch',name='Seam padding').uncheck()
    resize()
    assert gap(png(),32)==0
    assert not errors,errors
    print('Undo, redo, PNG, embedded GLB, original UV bytes and independent padding passed.')
    browser.close()
