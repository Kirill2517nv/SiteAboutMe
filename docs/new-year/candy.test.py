"""Конфета в вазе: анимация разворачивания не должна подхватывать стили упаковки подарка (#unbox)."""
from pathlib import Path
from playwright.sync_api import sync_playwright

url = Path(__file__).with_name('index.html').resolve().as_uri()

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={'width': 1200, 'height': 900}, reduced_motion='no-preference')
    page.set_default_timeout(6000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(url + '#student')
    page.click('#memoryNote button')
    page.wait_for_selector('.calendar.corrected')
    page.evaluate('''() => {
      const state = {stage:'opened', solved:paperTasks.map(t=>t.id)};
      for(const g of Rewards.all.filter(g=>g.step<=90))state[g.key]=g.game?'installed':'opened';
      roomStore.setItem('intro-2007-v1', JSON.stringify(state));
    }''')
    page.reload()
    page.evaluate("Supper.open(100, 'dish4')")
    page.click('[data-place="8"]')
    page.click('[data-food="4"]')
    page.click('[data-finish]')
    def open_candy(random):
        page.evaluate(f'Math.random=()=>{random}')
        page.click('#supper [data-bite="4"]')
        page.wait_for_selector('#sweet[open]')
        page.wait_for_selector('#sweet .package')
    open_candy(0)
    assert page.get_attribute('#sweet', 'class') == 'unwrapping'
    assert page.inner_text('#sweetTitle') == 'Разворачиваем…'
    styles = page.evaluate('''() => {
      const bg = sel => getComputedStyle(document.querySelector(sel)).backgroundImage;
      return {paper:bg('#sweet .paper-inside'), praline:bg('#sweet .praline'), fold:bg('#sweet .fold.left')};
    }''')
    assert 'parcels' not in styles['paper'] and 'repeating-linear-gradient' in styles['paper'], styles
    assert 'parcels' not in styles['praline'] and 'linear-gradient' in styles['praline'], styles
    assert 'parcels' not in styles['fold'] and 'linear-gradient' in styles['fold'], styles
    animations = page.evaluate('''() => document.getAnimations().map(a => a.animationName).filter(Boolean)''')
    for name in ('unroll', 'unfold', 'loosen'):
        assert name in animations, (name, animations)
    page.wait_for_function("document.querySelector('#sweetTitle').textContent === 'Шоколадная!'")
    page.click('#sweetClose')
    assert not page.is_visible('#sweet')
    open_candy(0.99)
    assert page.inner_text('#sweetTitle') == 'Разворачиваем…'
    assert page.locator('#sweet .crumpled').count() == 1
    page.wait_for_function("document.querySelector('#sweetTitle').textContent === 'Ещё один фантик!'")
    page.click('#sweetClose')
    assert not errors, errors
    browser.close()
print('Candy OK')