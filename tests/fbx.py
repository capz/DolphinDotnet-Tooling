import sys
from pathlib import Path
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--enable-unsafe-swiftshader'])
 p=b.new_page()
 p.on('console', lambda m: print(m.type,m.text[:350]) if m.type in ['error','warning'] else None)
 p.on('pageerror',lambda e: print(e.stack))
 p.goto("http://127.0.0.1:4173",wait_until='networkidle')
 p.evaluate('''() => {let f=document.createElement("input"); f.type="file"; f.id="test";document.body.appendChild(f)}''')
 p.locator('#test').set_input_files(sys.argv[1])
 print(p.evaluate('''async()=>{try{const mod=await import("/src/assets.js");const a=await mod.readAsset([...document.querySelector("#test").files]);return a.variants.map(l=>l.list.map(m=>[m.name,m.material?.map?.image?.width]))}catch(e){return e.stack}}'''))
 b.close()
