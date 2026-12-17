from playwright.sync_api import sync_playwright
from pathlib import Path
import sys
doc=Path(__file__).parent.parent/'docs'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
 p=b.new_page(viewport={'width':1487,'height':1058},device_scale_factor=1)
 p.on('console', lambda m: print(m.type,m.text[:350]) if m.type in ['error','warning'] else None)
 p.on('pageerror',lambda e: print(e.stack))
 p.goto('http://127.0.0.1:4173',wait_until='networkidle',timeout=90000)
 p.wait_for_timeout(1450)
 print(p.locator('body').inner_text()[:750])
 p.screenshot(path=doc/'compare.png')
 if 'all' in sys.argv:
  for tab,name in [('Texture','texture'),('UV Editor','uv')]:
   p.get_by_role('button',name=tab,exact=True).click()
   p.wait_for_timeout(650)
   if name=='uv':
    rect=p.locator('.atlas canvas').bounding_box()
    p.mouse.click(rect['x']+rect['width']*.4,rect['y']+rect['height']*.4)
    p.wait_for_timeout(300)
   p.screenshot(path=doc/(name+'.png'))
  p.get_by_text('LOD Compare',exact=True).click()
  p.set_viewport_size(dict(width=1120,height=720));p.wait_for_timeout(1000)
  p.screenshot(path=doc/'compact.png')
 b.close()
