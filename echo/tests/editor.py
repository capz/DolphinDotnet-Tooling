"""Run with Playwright and Chromium after npm run build:echo."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from playwright.sync_api import sync_playwright, expect

HERE = Path(__file__).resolve().parents[1]
DIST = HERE / 'dist'
SDK = Path(os.environ.get('DND_SDK', HERE.parents[1] / 'DolphinDotNet'))
ORIGIN = 'https://echo.local/'


def serve(route):
    path = (DIST / route.request.url.removeprefix(ORIGIN)).resolve()
    assert path.is_relative_to(DIST)
    route.fulfill(path=path)


with tempfile.TemporaryDirectory() as data, sync_playwright() as pw:
    folder = Path(data)
    subprocess.run(['python3', SDK / 'tests/generate_audio_fixtures.py', folder], check=True)
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'))
    page = browser.new_page(viewport={'width': 960, 'height': 660})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda message: print(message.text) if message.type == 'error' else None)
    page.on('requestfailed', lambda r: print(r.url, r.failure))
    page.on('dialog', lambda d: d.accept())
    page.route(ORIGIN + '**', serve)
    page.goto(ORIGIN + 'index.html')

    def click(text):
        page.get_by_role('button', name=text, exact=True).click()

    def save(text, name):
        with page.expect_download() as downloaded:
            click(text)
        assert downloaded.value.suggested_filename == name
        downloaded.value.save_as(folder / name)

    def open_files(*names):
        page.locator('input[type=file]').set_input_files([folder / name for name in names])

    assert page.title() == 'Echo'
    open_files('tone.adx')
    expect(page.locator('tbody tr')).to_have_count(4)
    click('Sample frames')
    expect(page.get_by_label('start', exact=True)).to_have_value('3')
    expect(page.get_by_label('end', exact=True)).to_have_value('40')
    page.get_by_label('Sample name').fill('Plaza')
    page.get_by_label('Sample name').press('Enter')
    click('Undo (Ctrl+Z)')
    expect(page.locator('tbody')).not_to_contain_text('Plaza')
    click('Redo (Ctrl+Y)')
    save('Save project', 'tone.echoproj')
    open_files('tone.dsp')
    expect(page.locator('.filename')).to_have_text('tone.dsp')
    open_files('tone.echoproj', 'tone.adx')
    expect(page.locator('tbody')).to_contain_text('Plaza')
    click('Export')
    save('Export file', 'tone.dndsound')
    open_files('tone.dndsound')
    expect(page.locator('.filename')).to_have_text('tone.dndsound')
    click('Arrangement')
    click('Play / pause (Space)')
    expect(page.locator('.trace')).to_contain_text('Infinite')
    expect(page.locator('.node.playing')).to_contain_text('Plaza')
    click('Exit loop')
    expect(page.locator('footer')).to_contain_text('Ready')
    click('New arrangement')
    page.locator('.card').first.drag_to(page.locator('.graph'), target_position={'x': 80, 'y': 110})
    socket = page.locator('.node .pin .socket').first.bounding_box()
    page.mouse.move(socket['x'] + 6, socket['y'] + 6)
    page.mouse.down()
    page.mouse.move(socket['x'] + 160, socket['y'] + 10, steps=10)
    page.mouse.up()
    click('End')
    expect(page.locator('.wires path')).to_have_count(1)
    click('Samples')
    open_files('encrypted.adx')
    expect(page.get_by_role('status')).to_contain_text('could not read')
    expect(page.locator('.filename')).to_contain_text('tone.dndsound')
    browser.close()
    assert not errors, errors
    print('Echo project, ADX bank, loop, graph wiring and failed import checks passed.')
