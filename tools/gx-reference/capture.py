"""Capture TexelDolphin's actual WebGL viewport at the reference size."""
import argparse
import base64
import shutil
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('model', type=Path)
parser.add_argument('output', type=Path)
parser.add_argument('--tint', help='Try an additional RGB hex color, e.g. #A292E6')
parser.add_argument('--strength', type=int, default=35)
args = parser.parse_args()
args.output.mkdir(exist_ok=True, parents=True)
web = Path(__file__).resolve().parents[2] / 'dist'
origin = 'https://texeldolphin.local/'


def serve(route):
    path = (web / route.request.url.removeprefix(origin)).resolve()
    assert path.is_relative_to(web)
    route.fulfill(path=path)


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'),
        args=['--enable-unsafe-swiftshader', '--disable-dev-shm-usage'])
    page = browser.new_page(viewport={'width': 1487, 'height': 1058})
    errors = []
    page.on('pageerror', lambda e: errors.append(e.stack))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.route(origin+'**', serve)
    page.goto(origin+'index.html', wait_until='networkidle')
    page.locator('.filmstrip img').first.wait_for()
    page.locator('main > input[type=file]').set_input_files(args.model)
    expect(page.locator('.toast')).to_contain_text('loaded')
    page.keyboard.press('Escape')

    def button(name):
        return page.get_by_role('button', name=name, exact=True)

    button('Tints').click()
    page.add_style_tag(content='.viewport{width:640px!important;height:480px!important}')
    canvas = page.locator('canvas[aria-label="3D view tints"]')
    mode = page.get_by_label('Preview mode tints')
    limit = page.get_by_label('Preview texture limit tints')

    def capture(name):
        # Wait for the React effect and ResizeObserver before reading the framebuffer.
        url = canvas.evaluate('''async el=>{
          for(let n=0;n<3;n++)await new Promise(requestAnimationFrame)
          if(el.width!==640||el.height!==480)throw Error('Unexpected framebuffer size')
          return el.toDataURL()
        }''')
        assert not errors, errors
        path = args.output / f'{args.model.stem}-{name}.png'
        path.write_bytes(base64.b64decode(url.split(',')[1]))
        return url

    original = capture('studio')
    for game in [0, 1]:
        mode.select_option('AnimalTown' if game else 'GameCube GX')
        if game:
            button('Game camera tints').click()
        else:
            limit.select_option('128')
        normal = capture(f'{game}-0')
        assert normal != original
        if args.tint:
            if not game:
                button('Add tint').click()
                page.get_by_label('Hex color').fill(args.tint)
                page.get_by_label('Strength (%)').fill(str(args.strength))
            else:
                page.get_by_text('Show original', exact=True).click()
            assert capture(f'{game}-2') != normal
            page.get_by_text('Show original', exact=True).click()
            assert capture(f'{game}-0') == normal
    # The far band must also be reachable with the longer initial distance
    # of the game camera. The frame button returns to the player distance.
    canvas.hover()
    for _ in range(4):
        page.mouse.wheel(0, 1000)
    expect(limit).to_contain_text('Auto · 32 px')
    page.get_by_title('Frame model', exact=True).click()
    expect(limit).to_contain_text('Auto · 128 px')
    mode.select_option('Studio')
    assert capture('studio') == original
    browser.close()
