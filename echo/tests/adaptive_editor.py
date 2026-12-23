"""Exercise the production web assets and real AudioWorklet. Optional capture directory in argv[1]."""

import json
from pathlib import Path
import shutil
import sys
import tempfile
from playwright.sync_api import sync_playwright, expect
from forest import forest

dist = Path(__file__).resolve().parents[1] / 'dist'
origin = 'https://echo.local/'
captures = Path(sys.argv[1]) if len(sys.argv) > 1 else None
if captures:
    captures.mkdir(parents=True, exist_ok=True)

with tempfile.TemporaryDirectory() as work, sync_playwright() as pw:
    folder = Path(work)
    forest(folder)
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'))
    page = browser.new_page(viewport=dict(width=1560, height=950))
    page.set_default_timeout(6500)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('dialog', lambda d: d.accept())
    page.route(
        origin + '**', lambda route: route.fulfill(path=dist / route.request.url.removeprefix(origin))
    )
    page.goto(origin + 'index.html')

    def snap(name):
        if captures:
            page.screenshot(path=captures / (name + '.png'), animations='disabled')

    def button(name):
        return page.get_by_role('button', name=name, exact=True)

    def click(name):
        button(name).click()

    def field(name):
        return page.get_by_label(name, exact=True)

    def load(*names):
        page.locator('input[type=file]').first.set_input_files([folder / n for n in names])

    def save(action, name):
        with page.expect_download() as dl:
            click(action)
        dl.value.save_as(folder / name)

    def connect(source, target):
        a, b = source.bounding_box(), target.bounding_box()
        page.mouse.move(a['x'] + a['width'] / 2, a['y'] + a['height'] / 2)
        page.mouse.down()
        page.mouse.move(b['x'] + b['width'] / 2, b['y'] + b['height'] / 2, steps=12)
        page.mouse.up()

    load('Forest.echoproj', 'Forest.wav')
    expect(page.locator('.filename')).to_have_text('Forest.wav')
    position = field('Jump to time')

    def jump(text):
        position.fill(text)
        position.press('Enter')

    def scrub(name):
        bounds = field(name).bounding_box()
        y = bounds['y'] + bounds['height'] / 2
        page.mouse.move(bounds['x'] + bounds['width'] * 0.25, y)
        page.mouse.down()
        page.mouse.move(bounds['x'] + bounds['width'] * 0.75, y, steps=8)
        page.mouse.up()

    click('Play / pause (Space)')
    expect(page.locator('footer')).to_contain_text('Playing')
    click('Play / pause (Space)')
    expect(page.locator('footer')).to_contain_text('Paused')
    jump('0:02.500')
    expect(field('Seek sample')).to_have_value('80000')
    expect(position).to_have_value('0:02.500')
    jump('40001f')
    expect(field('Seek sample')).to_have_value('40001')
    ruler = page.locator('.seek-ruler')
    r = ruler.bounding_box()
    page.mouse.move(r['x'] + 10, r['y'] + 5)
    page.mouse.down()
    page.mouse.move(r['x'] + r['width'] / 6, r['y'] + 5, steps=6)
    page.mouse.up()
    page.wait_for_function("Math.abs(document.querySelector('.scrubber').value - 64000) < 500")
    expect(page.locator('.brush')).to_have_count(0)
    snap('seek-sample')
    scrub('Seek sample')
    page.wait_for_function("document.querySelector('.scrubber').value > 90000")
    click('Play / pause (Space)')
    page.wait_for_function("document.querySelector('.scrubber').value > 97000")
    click('Stop')
    click('Arrangement')
    tray = page.locator('.variable-list')
    expect(tray.locator('.variable-item')).to_have_count(4)
    boxes = page.locator('.trays > div').evaluate_all('(xs)=>xs.map(x=>x.offsetWidth)')
    assert boxes[0] == boxes[1]
    page.locator('.node.set .nodehead').click()
    click('Play / pause (Space)')
    expect(page.locator('.playing')).to_contain_text('Exploration')
    page.locator('.node.input [role=switch]').click()
    expect(page.locator('.pending')).to_contain_text('Battle')
    snap('pending')
    expect(page.locator('.playing')).to_contain_text('Battle')
    tray.get_by_text('Intensity').click()
    expect(page.get_by_role('radio', name='Battle')).to_be_checked()
    expect(field('Default Intensity')).to_have_value('calm')
    snap('set')
    click('Play / pause (Space)')
    expect(page.locator('footer')).to_contain_text('Paused')
    jump('1.250')
    expect(field('Seek arrangement')).to_have_value('40000')
    expect(page.locator('.playing')).to_contain_text('Exploration')
    expect(page.get_by_role('radio', name='Calm')).to_be_checked()
    jump('0:02.500')
    expect(page.locator('.playing')).to_contain_text('Battle')
    expect(page.get_by_role('radio', name='Battle')).to_be_checked()
    clip = field('Seek playing clip')
    expect(clip).to_have_value('80000')
    clip.click(position=dict(x=clip.bounding_box()['width'] / 4, y=12))
    page.wait_for_function("document.querySelector('.trace .scrubber').value < 38000")
    expect(position).to_have_value('0:02.500')
    expect(page.locator('footer')).to_contain_text('Paused')
    snap('seek-arrangement')
    click('Play / pause (Space)')
    scrub('Seek arrangement')
    page.wait_for_function("document.querySelector('.scrubber').value > 1280000")
    jump('0:12.000')
    page.wait_for_function(
        "() => {const f = document.querySelector('.scrubber').value; return f > 384000 && f < 416000}"
    )
    expect(page.locator('.playing')).to_contain_text('Battle')
    click('Reset live values')
    expect(page.locator('.playing')).to_contain_text('Exploration')
    click('Stop')
    field('Arrangement').select_option('cues')
    click('Play / pause (Space)')
    expect(page.locator('.playing')).to_contain_text('Exploration')
    tray.get_by_text('Intensity').click()
    page.locator('aside').get_by_role('radio', name='Alert').check()
    expect(page.locator('.pending')).to_contain_text('Custom cue')
    snap('segments')
    expect(page.locator('.playing')).to_contain_text('Alert')
    page.locator('.playing .nodehead').click()
    expect(field('Transition cue')).to_have_value('gate')
    snap('cues')
    click('Stop')
    save('Save project', 'phase.echoproj')
    click('Export')
    save('Export file', 'demo.dndsound')
    load('demo.dndsound')
    expect(page.locator('.filename')).to_have_text('demo.dndsound')
    click('Arrangement')
    expect(page.locator('.node.set')).to_have_count(1)
    click('Play / pause (Space)')
    expect(page.locator('.playing')).to_contain_text('Exploration')
    click('Stop')
    shutil.copyfile(folder / 'Forest.wav', folder / 'Second.wav')
    page.locator('.sample-tray input[type=file]').set_input_files(folder / 'Second.wav')
    expect(page.locator('.card')).to_have_count(4)
    click('Undo (Ctrl+Z)')
    expect(page.locator('.card')).to_have_count(3)
    click('Redo (Ctrl+Y)')
    save('Save project', 'multi.echoproj')
    load('multi.echoproj', 'demo.dndsound', 'Second.wav')
    expect(page.locator('.samples')).to_be_visible()
    click('Arrangement')
    expect(page.locator('.card')).to_have_count(4)
    load('phase.echoproj', 'Forest.wav')
    expect(page.locator('.filename')).to_have_text('Forest.wav')
    click('Arrangement')
    field('Arrangement').select_option('cues')
    click('New variable')
    field('Variable name').fill('Season')
    field('Variable type').select_option('enum')
    field('Option 1').fill('Summer')
    click('Add option')
    field('Option 2').fill('Winter')
    snap('create')
    click('Create variable')
    tray.get_by_text('Season').click()
    field('Variable name').fill('Weather')
    click('Apply changes')
    click('Delete Weather')
    expect(tray.get_by_text('Weather')).to_have_count(0)
    click('Undo (Ctrl+Z)')
    expect(tray.get_by_text('Weather')).to_have_count(1)
    click('Redo (Ctrl+Y)')
    click('Delete Intensity')
    expect(page.get_by_role('status')).to_contain_text('Disconnect')
    page.get_by_role('status').click()
    click('New arrangement')
    click('New variable')
    field('Variable name').fill('Shared')
    click('Create variable')
    click('New variable')
    field('Variable name').fill('Active')
    click('Create variable')
    graph = page.locator('.graph')
    tray.get_by_text('Active').drag_to(graph, target_position=dict(x=40, y=240))
    expect(page.locator('.node.input')).to_have_count(1)
    for x, y in [(380, 120), (400, 380)]:
        click('Add node')
        click('If')
        node = page.locator('.node.if').last
        head = node.locator('.nodehead').bounding_box()
        area = graph.bounding_box()
        page.mouse.move(head['x'] + 45, head['y'] + 20)
        page.mouse.down()
        page.mouse.move(area['x'] + x + 45, area['y'] + y + 20, steps=10)
        page.mouse.up()
        connect(page.locator('.outlet'), node.locator('[data-port=input]'))
        expect(field('Input')).to_have_value(
            field('Input').locator('option', has_text='Active').get_attribute('value')
        )
    expect(page.locator('.data-wire')).to_have_count(2)
    snap('fanout')
    page.set_viewport_size(dict(width=960, height=660))
    click('Fit all')
    snap('compact')
    click('New variable')
    field('Variable name').fill('Gates')
    field('Variable type').select_option('integer')
    field('Default Gates').fill('4')
    click('Create variable')
    save('Save project', 'edited.echoproj')
    saved = json.loads((folder / 'edited.echoproj').read_text())
    flow = saved['arrangements'][-1]
    assert len(set(n['input'] for n in flow['nodes'])) == 1
    assert flow['variables'][-1]['default'] == 4
    load('edited.echoproj', 'Forest.wav')
    expect(page.locator('.samples')).to_be_visible()
    click('Arrangement')
    expect(field('Arrangement')).to_have_value('forest')
    field('Arrangement').select_option(flow['id'])
    expect(page.locator('.data-wire')).to_have_count(2)

    # Author a Set and its destination from scratch and verify the first
    # rendered block reaches Play with the new value and unchanged default.
    page.set_viewport_size(dict(width=1560, height=950))
    click('New arrangement')
    click('New variable')
    field('Variable name').fill('Entered')
    click('Create variable')
    click('Add node')
    click('Set variable')
    field('Set value').select_option('true')
    page.locator('.card').first.drag_to(graph, target_position=dict(x=670, y=210))
    field('Playback mode').select_option('Looping segment')
    field('Decision destination').select_option(index=2)
    page.locator('.node.set .nodehead').click()
    field('Next destination').select_option(index=2)
    tray.get_by_text('Entered').click()
    click('Play / pause (Space)')
    expect(page.locator('.playing')).to_contain_text('Exploration')
    expect(page.get_by_role('switch', name='Preview Entered')).to_be_checked()
    expect(field('Default Entered')).to_have_value('false')
    snap('authored')
    click('Stop')
    expect(page.get_by_role('switch', name='Preview Entered')).not_to_be_checked()
    assert not errors, errors
    browser.close()
    print(
        'Sample and arrangement seeks, worklet playback, fan-out wiring, variable edits and reload passed.'
    )
