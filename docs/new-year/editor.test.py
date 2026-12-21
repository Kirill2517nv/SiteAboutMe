"""Ленивый редактор комнаты: сначала бандл, CodeMirror — только по кнопке «Python / C++»."""
from pathlib import Path
from playwright.sync_api import sync_playwright

url = Path(__file__).with_name('index.html').resolve().as_uri()


def check(browser, width):
    page = browser.new_page(viewport={'width': width, 'height': 900 if width == 1440 else 844})
    page.set_default_timeout(10000)
    errors = []
    requests = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append('console:' + m.text) if m.type == 'error' else None)
    page.on('request', lambda r: requests.append(r.url))
    page.goto(url + '#pc', wait_until='load')
    assert page.is_visible('#family')
    assert not any('room.editor.bundle.js' in u for u in requests), 'редактор загрузился заранее'
    page.click('#family [data-pc="quests"]')
    page.wait_for_selector('.variantHeader')
    page.click('.bookList [data-task="4"]')
    page.wait_for_selector('.pythonToggle')
    assert page.locator('.CodeMirror').count() == 0
    page.click('.pythonToggle')
    page.wait_for_selector('.pythonDesk .CodeMirror')
    assert page.get_attribute('.pythonToggle', 'aria-expanded') == 'true'
    assert sum('room.editor.bundle.js' in u for u in requests) == 1
    state = page.evaluate('''() => { const cm = document.querySelector('.pythonDesk .CodeMirror').CodeMirror;
        return { mode: cm.getOption('mode'), lines: cm.getOption('lineNumbers'), value: cm.getValue() }; }''')
    assert state == {'mode': 'python', 'lines': True, 'value': ''}
    page.evaluate('''() => document.querySelector('.pythonDesk .CodeMirror').CodeMirror.setValue('print(42)')''')
    page.wait_for_timeout(200)
    draft = page.evaluate('''() => localStorage.getItem('python-v1-P02')''')
    assert draft and 'print(42)' in draft
    page.select_option('.pythonDesk select', 'cpp')
    assert page.evaluate('''() => document.querySelector('.pythonDesk .CodeMirror').CodeMirror.getOption('mode')''') == 'text/x-c++src'
    page.click('.pythonToggle')
    assert page.evaluate('''() => document.querySelector('.pythonDesk').hidden''') is True
    page.click('.pythonToggle')
    assert page.locator('.pythonDesk .CodeMirror').count() == 1
    assert sum('room.editor.bundle.js' in u for u in requests) == 1, 'повторно скачался редактор'
    assert not errors, errors
    page.close()
    print(width, 'OK')


with sync_playwright() as p:
    browser = p.chromium.launch()
    for width in [1440, 390]:
        check(browser, width)
    browser.close()