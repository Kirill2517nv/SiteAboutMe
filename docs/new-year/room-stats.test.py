"""Run the room in an isolated browser context, using a save with all food unlocked."""
from pathlib import Path
from playwright.sync_api import sync_playwright

url = Path(__file__).with_name('index.html').as_uri() + '#student'
with sync_playwright() as p:
    browser = p.chromium.launch()
    for width in [1150, 390]:
        page = browser.new_page(viewport={'width':width,'height':800}, reduced_motion='reduce')
        errors = []
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.set_default_timeout(2700)
        page.goto(url)
        page.click('#memoryNote button')
        page.wait_for_selector('.calendar.corrected')
        page.evaluate("""() => {
          const state = {stage:'opened', solved:paperTasks.map(t=>t.id)};
          for(const g of Rewards.all.filter(g=>g.step<=90))state[g.key]=g.game?'installed':'opened';
          roomStore.setItem('intro-2007-v1',JSON.stringify(state));
          roomStore.setItem('winter-ski-v1',JSON.stringify({'biathlon-2':{time:71.25,hits:9}}));
          roomStore.setItem('winter-tv-v1-student',JSON.stringify({stats:{[tvFilms[0].id]:{tries:3,wins:1,best:9,last:6}}}));
        }""")
        page.reload()
        page.evaluate("""async () => {
          const random = Math.random, button = document.createElement('button');
          try {
            Math.random = () => 0;
            await Sausage.take(buttonOnTable(),()=>{});
            for(let i=0;i<3;i++) Compote.drink(button,()=>{});
          } finally {Math.random = random}
          function buttonOnTable(){
            const el = document.createElement('button');
            el.hidden = true; document.body.append(el); return el;
          }
        }""")
        page.click('#room [data-go="ski"]')
        page.click('#skiMenu [data-action=start]')
        page.click('#pauseRace')
        page.click('#skiMenu [data-action=continue]')
        page.click('#leaveRace')
        if width == 390:
            # Прокручиваем вторую трассу до финиша с шагом симуляции 0,1 с.
            page.click('#room [data-go="ski"]')
            page.click('#skiMenu [data-level="3"]')
            page.evaluate("""() => {
              const original = window.requestAnimationFrame;
              let next;
              window.requestAnimationFrame = f => { next=f; return 0; };
              try {
                document.querySelector('#skiMenu [data-action=start]').click();
                let now = performance.now();
                for(let i=0; next && i<2000; i++){
                  const frame=next;
                  next=null;
                  frame(now+=100);
                  if(!document.querySelector('#rhythm').hidden)document.querySelector('#tap').click();
                }
              } finally {window.requestAnimationFrame=original}
            }""")
            assert page.evaluate("JSON.parse(roomStore.getItem('room-stats-v1')).finishes3") == 1
            page.click('#leaveRace')
        page.reload()
        page.click('#room .spot[data-go="computer"]')
        page.click('.desk [data-pc=snake]')
        page.click('[data-game=toggle]')
        page.click('[data-game=toggle]')
        page.click('[data-game=toggle]')
        page.click('[data-pc=close]')
        page.click('.desk [data-pc=stats]')
        tabs = page.locator('.statTabs button')
        assert tabs.count() == 5, errors
        assert 'Вариант 4' in page.inner_text('.statBody')
        for i in range(5):
            tabs.nth(i).click()
            text = page.inner_text('.statBody')
            if i == 1:
                assert page.locator('.statBody section').first.locator('dd').all_text_contents() == ['1','4'],text
                assert page.locator('.statBody section').nth(1).locator('dd').all_text_contents() == ['3','1','0']
            if i == 2:
                assert '1:11,25' in text and '9 из 10' in text, text
                assert page.locator('.statSummary dd').all_text_contents()[:2] == (
                    ['2','1'] if width == 390 else ['1','0']
                )
            if i == 3:
                assert page.locator('.statBody dd').first.inner_text() == '1'
            if i == 4:
                assert '9 из 10' in text and '6 из 10' in text, text
            assert page.eval_on_selector('.stats .pane','el=>el.scrollWidth<=el.clientWidth')
        assert not errors, errors
        print(width,'OK')
        page.close()
    browser.close()
