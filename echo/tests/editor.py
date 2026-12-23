"""Run with Playwright and Chromium after npm run build:echo."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import wave
from playwright.sync_api import sync_playwright, expect

HERE = Path(__file__).resolve().parents[1]
DIST = HERE / 'dist'
SDK = Path(os.environ.get('DND_SDK', HERE.parents[1] / 'DolphinDotNet'))
ORIGIN = 'https://echo.local/'


def serve(route):
    path = (DIST / route.request.url.removeprefix(ORIGIN)).resolve()
    assert path.is_relative_to(DIST)
    route.fulfill(path=path)


def live_project(folder):
    # Give each route a second of audio so the real worklet can play through
    # multiple decisions while Playwright interacts with the diagram.
    names = ['plaza', 'harbor', 'meadow', 'parade']
    rate = 32000
    frames = rate * len(names)
    with wave.open(str(folder / 'live.wav'), 'wb') as audio:
        audio.setparams((1, 2, rate, frames, 'NONE', 'not compressed'))
        audio.writeframes(bytes(frames * 2))
    samples = [dict(id=name, name=name, kind='range', start=i * rate, end=(i + 1) * rate)
               for i, name in enumerate(names)]
    variables = [dict(id=name, name=name, type='bool' if isinstance(value, bool) else 'number', default=value)
                 for name, value in [('passes', 30), ('leaving', False), ('festival', False), ('zone', 0)]]
    nodes = [
        dict(id='verse', type='loop', name='Verse', iterations={'variable': 'passes'},
             exitIf='leaving', body='event', done='end', x=0, y=70),
        dict(id='event', type='if', input='festival', op='==', value=True,
             yes='parade', no='check', x=240, y=80),
        dict(id='check', type='if', input='zone', op='>=', rhs='passes',
             yes='parade', no='area', x=470, y=80),
        dict(id='area', type='switch', input='zone', default='meadow', x=710, y=80,
             cases=[dict(value=0, next='plaza'), dict(value=1, next='harbor')]),
        *[dict(id=name, type='play', sample=name, next='back', x=950, y=i * 110)
          for i, name in enumerate(names)],
        dict(id='back', type='endPass', loop='verse', x=1140, y=160),
        dict(id='end', type='end', x=240, y=330),
    ]
    flow = dict(id='town', name='Town', start='verse', variables=variables, nodes=nodes)
    project = dict(version=1, source='live.wav', sampleRate=rate, frames=frames,
                   samples=samples, arrangements=[flow])
    (folder / 'live.echoproj').write_text(json.dumps(project))
    return flow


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
        page.locator('input[type=file]').first.set_input_files([folder / name for name in names])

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

    original = live_project(folder)
    page.set_viewport_size({'width': 1660, 'height': 1000})
    open_files('live.echoproj', 'live.wav')
    expect(page.locator('.filename')).to_have_text('live.wav')
    click('Arrangement')
    loop = page.locator('.node.loop')
    switch = page.locator('.node.switch')
    comparison = page.locator('[data-node="check"]')
    passes = loop.get_by_role('spinbutton', name='passes')
    leaving = loop.get_by_role('switch', name='leaving')
    festival = page.locator('.node.if').get_by_role('switch', name='festival')
    zone = switch.get_by_role('spinbutton', name='zone')
    harbor = switch.get_by_role('radio', name='harbor')
    default = switch.get_by_role('radio', name='meadow')
    playing = page.locator('.node.playing')
    click('Play / pause (Space)')
    expect(playing).to_contain_text('plaza')
    passes.fill('60')
    expect(page.locator('.trace')).to_contain_text(' of 60')
    expect(passes).to_be_focused()
    expect(comparison.get_by_role('spinbutton', name='passes')).to_have_value('60')
    passes.fill('-1')
    expect(passes).to_have_attribute('aria-invalid', 'true')
    expect(comparison.get_by_role('spinbutton', name='passes')).to_have_value('60')
    passes.blur()
    expect(passes).to_have_value('60')
    loop.get_by_role('button', name='Increase passes').click()
    expect(passes).to_have_value('61')
    loop.get_by_role('button', name='Decrease passes').click()
    expect(passes).to_have_value('60')

    # A new selection changes the input immediately, but the running sample
    # keeps its route until the next pass. Pause to avoid racing that boundary.
    click('Play / pause (Space)')
    expect(page.locator('footer')).to_contain_text('Paused')
    harbor.click()
    expect(harbor).to_be_checked()
    expect(zone).to_have_value('1')
    expect(comparison.get_by_role('spinbutton', name='zone')).to_have_value('1')
    expect(playing).to_contain_text('plaza')
    click('Play / pause (Space)')
    expect(playing).to_contain_text('harbor')
    default.click()
    expect(zone).to_have_value('2')
    expect(playing).to_contain_text('meadow')
    zone.fill('0.5')
    expect(default).to_be_checked()
    expect(comparison.get_by_role('spinbutton', name='zone')).to_have_value('0.5')
    expect(festival).to_have_text('Off')
    festival.press('Space')
    expect(festival).to_be_checked()
    expect(festival).to_have_text('On')
    expect(playing).to_contain_text('parade')
    leaving.click()
    expect(leaving).to_be_checked()
    expect(page.locator('footer')).to_contain_text('Ready')

    save('Save project', 'live.echoproj')
    assert json.loads((folder / 'live.echoproj').read_text())['arrangements'] == [original]
    click('Reset live values')
    expect(passes).to_have_value('30')
    expect(zone).to_have_value('0')
    expect(switch.get_by_role('radio', name='plaza')).to_be_checked()
    expect(festival).not_to_be_checked()
    expect(leaving).not_to_be_checked()
    page.keyboard.press('Control+e')
    expect(page.get_by_role('dialog')).to_be_visible()
    page.keyboard.press('Escape')
    passes.fill('1000')
    expect(comparison.locator('.node-subtitle')).to_have_text('>= passes')
    expect(comparison.get_by_role('spinbutton', name='passes')).to_have_value('1000')
    click('Reset live values')

    # Relink the Switch to a Boolean shared with If. Default is reachable
    # only until the user adds cases for both values.
    switch.locator('.nodehead').click()
    page.get_by_label('Input', exact=True).select_option('festival')
    click('Add case')
    case = switch.get_by_role('radio', name='true')
    case.check()
    expect(festival).to_be_checked()
    default.check()
    expect(festival).not_to_be_checked()
    click('Add case')
    expect(default).to_be_disabled()
    expect(switch.get_by_role('radio', name='false')).to_be_checked()
    click('festival Boolean')
    page.get_by_label('Default festival', exact=True).select_option('true')
    click('Apply changes')
    expect(festival).not_to_be_checked()
    click('Reset live values')
    expect(festival).to_be_checked()
    expect(case).to_be_checked()
    assert page.locator('.node').count() == len(original['nodes'])
    browser.close()
    assert not errors, errors
    print('Echo project, ADX bank, live controls, loop, graph wiring and failed import checks passed.')
