from pathlib import Path
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    browser=p.chromium.launch()
    for w,h in [(1080,600),(390,844)]:
        page=browser.new_page(viewport=dict(width=w,height=h))
        page.set_default_timeout(2500)
        errors=[]
        page.on('pageerror',lambda error: errors.append(error))
        page.goto(Path(__file__).with_name('index.html').resolve().as_uri()+'#student')
        def check_outline(item, pseudo=None):
            assert '255, 244, 171' not in page.eval_on_selector(item, '(el,p) => getComputedStyle(el,p).filter', pseudo)
            page.hover(item)
            assert '255, 244, 171' in page.eval_on_selector(item, '(el,p) => getComputedStyle(el,p).filter', pseudo)
        assert page.is_visible('#memoryNote') and not page.is_visible('#post')
        page.eval_on_selector('.squareScene','img=>img.decode()')
        assert not page.locator('#tree .bulb').count()
        assert not page.is_visible('#squareFriends')
        assert not page.is_visible('#skyShow')
        assert 'лучшего года по версии российского интернета' in page.inner_text('#memoryStart')
        assert not page.locator('.calendar.corrected').count()
        page.click('#memoryNote button')
        page.wait_for_selector('.calendar.corrected')
        page.wait_for_function("document.querySelector('#room').getAnimations().length === 0", timeout=5500)
        page.click('.calendar')
        assert not page.is_visible('#squareReplay')
        assert page.is_visible('#yearCard')
        page.click('[data-year="2027"]')
        assert page.inner_text('#yearQuestion') == 'Когда?'
        page.click('[data-year="2007"]')
        page.eval_on_selector('#yearCard', 'img => img.decode()')
        assert page.is_visible('#yearCard') and not page.is_visible('#yearQuestion')
        page.keyboard.press('Escape')
        page.reload()
        assert not page.is_visible('#memoryNote')
        page.click('.calendar.corrected')
        assert page.is_visible('#yearCard')
        page.click('[data-year="2027"]')
        assert page.is_visible('#yearQuestion') and not page.is_visible('#yearCard')
        page.click('#yearClose')
        page.reload()
        assert not page.locator('.calendar.corrected').count()  # 2027 выбран вручную
        page.evaluate("localStorage.removeItem('calendar-year')")
        page.reload()
        assert page.locator('.calendar.corrected').count() == 1
        check_outline('#letter')
        page.click('#letter')
        for i,a in enumerate(['12 6','21','31','28']):
            page.click(f'[data-page="{i}"]')
            assert page.locator('.roads line').count() == [16,19,16,17][i]
            assert page.locator('.roads line[marker-end]').count() == [16,19,0,17][i]
            page.click('.roadHint summary')
            assert ('Краскала' if i==2 else 'Дейкстры') in page.inner_text('.roadHint')
            page.click('.walkButtons button:first-child')
            assert page.inner_text('.walkButtons span').startswith('Шаг 1')
            page.click('.walkButtons button:last-child')
            assert page.locator('.walk circle').count() == 5
            assert ('5 м' if i==2 else '2 + 2 = 4') in page.inner_text('.walk p')
            for step in range(3, 6 if i==2 else 7):
                page.click('.walkButtons button:last-child')
                if i==2 and step==4:
                    assert page.locator('.walk .skipped').count() == 1
            assert ('15 м' if i==2 else 'А → В → Б → Г → Д') in page.inner_text('.walk p')
            assert page.locator('.walk .taken').count() == 4
            assert page.locator('.walkButtons button:last-child').is_disabled()
            page.click('.walkButtons button:nth-child(2)')
            assert ('Пропускаем' if i==2 else 'Обводим Д') in page.inner_text('.walk p')
            page.click('.roadHint summary')
            ink = page.locator('.marker-layer path')
            assert not ink.count()
            if not i:
                page.click('#penSwitch')
                page.locator('#post').evaluate('sheet => sheet.scrollTop = 0')
                graph = page.locator('.roads').bounding_box()
                x, y = graph['x'] + 30, graph['y'] + 45
                page.mouse.move(x, y)
                page.mouse.down()
                page.mouse.move(x+65, y+30, steps=5)
                page.mouse.up()
                assert ink.count() == 1
                page.click('#eraser')
                page.mouse.click(x, y)
                assert ink.count() == 2
                page.click('#undoInk')
                assert ink.count() == 1
                page.click('#returnNote')
                page.click('[data-page="1"]')
                assert not ink.count()
                page.click('#returnNote')
                page.click('[data-page="0"]')
                assert ink.count() == 1
                page.fill('#post input','126')
                page.locator('#post input').nth(1).fill('1')
                page.click('#post form button.gold')
                assert page.text_content('.seal') == 'Неверно'
            for field, value in zip(page.locator('#post input').all(), a.split(), strict=True):
                field.fill(value)
            page.click('#post form button.gold')
            assert page.text_content('.seal') == 'Верно'
            page.click('#post form button.gold')
        assert page.is_visible('#out')
        page.reload()
        assert not page.is_visible('#parcel')
        assert not page.is_visible('#letter')
        page.click('#out')
        page.click('#preview')
        wrap = page.get_attribute('#parcel','data-wrap')
        assert wrap in ('0','1','2','3')
        page.reload()
        assert page.get_attribute('#parcel','data-wrap') == wrap
        page.mouse.move(0, 0)
        check_outline('#parcel', '::before')
        page.click('#parcel')
        page.wait_for_selector('#unbox[open]')
        assert not page.is_visible('#letter')
        if w == 390:
            page.click('#unbox button')
        page.wait_for_selector('#sit', timeout=8000)
        assert not page.is_visible('#unbox') and page.is_visible('#pc')
        page.click('#sit')
        assert page.is_visible('#family')
        page.reload()
        assert page.is_visible('#pc') and not page.is_visible('#parcel')
        computer = '#room .spot[data-go="computer"]'
        page.mouse.move(0, 0)
        def pc_filter():
            return page.eval_on_selector('#pc', "el => getComputedStyle(el,'::after').filter")
        normal = pc_filter()
        page.hover(computer)
        assert pc_filter() != normal
        page.mouse.move(0, 0)
        assert pc_filter() == normal
        page.click(computer)
        assert page.is_visible('#family')
        shortcut = page.locator('#family .desk [data-pc=prizes]')
        assert shortcut.count() == 1 and shortcut.inner_text() == 'Карта призов'
        shortcut.click()
        assert '4 из 100' in page.inner_text('.prizeBanner')
        assert 'Компьютер' in page.inner_text('.prizeList li:first-child')
        assert page.inner_text('.upcoming b') == '5'
        rows = page.locator('.prizeList li')
        assert [int(n) for n in rows.locator('b').all_text_contents()] == [
            4,5,6,7,8,9,10,11,12,15,16,18,20,23,28,30,31,35,39,40,43,47,50,
            55,60,65,70,75,80,85,90,100]
        assert page.inner_text('.upcoming span') == 'Диск'
        assert 'Змейка' not in page.inner_text('.prizes')
        assert page.inner_text('.prizeList li:last-child span') == 'Звезда на ёлку'
        page.click('[data-pc=close]')
        page.click('.desk [data-pc=quests]')
        assert '4 из 100' in page.inner_text('.bookHead')
        assert page.locator('.variants progress[value="1"]').count() == 4
        seen = set()
        for variant in [1,2,3,0]:
            page.click(f'[data-variant="{variant}"]')
            assert page.locator('.bookList button').count() == 25
            assert page.locator('.bookList b').all_text_contents() == [
                '№ '+str(n) for n in [*range(1,19),'19–21',*range(22,28)]]
            seen.update(page.locator('.bookList button').evaluate_all('rows=>rows.map(b=>b.dataset.task)'))
        assert len(seen) == 100
        page.click('.bookList [data-task="4"]')
        page.fill('.quests input','wxyz')
        page.click('.checkAnswer')
        assert 'Неверно' in page.inner_text('.quests [role=status]')
        page.keyboard.press('Escape')
        page.click('.bookList [data-task="4"]')
        assert page.input_value('.quests input') == 'wxyz'
        page.fill('.quests input','ywzx')
        page.click('.checkAnswer')
        assert 'Верно' in page.inner_text('.quests [role=status]')
        assert page.is_visible('#out') and not page.is_visible('#parcel')
        if w == 390:
            page.click('#closeNote')
            page.click('[data-pc=close]')
            shortcut.click()
            assert page.inner_text('.prizeList li[value="5"] span') == 'Диск'
            page.click('.chin [data-pc=off]')
            page.click('#roomExit')
        else:
            page.click('#out')
        page.click('#preview')
        assert page.is_visible('#parcel') and page.is_visible('#pc')
        assert page.get_attribute('#parcel','data-wrap') != wrap
        page.reload()
        page.click('#parcel')
        if w == 390:
            page.click('#unbox button')
        page.wait_for_selector('#insertDisc', timeout=8000)
        assert page.is_visible('#gameDisc')
        if w == 390:
            page.reload()
            page.click('#gameDisc')
        else:
            page.click('#insertDisc')
        page.click('[data-pc=install]')
        page.wait_for_selector('.snake .board')
        page.click('[data-game=toggle]')
        page.keyboard.press('ArrowDown')
        page.keyboard.press('Escape')
        assert page.is_visible('.desk [data-pc=snake]')
        shortcut.click()
        assert 'Змейка за мандаринами' in page.inner_text('.prizeList li[value="5"]')
        assert 'Получено' in page.inner_text('.prizeList li[value="5"]')
        page.reload()
        assert not page.is_visible('#parcel') and not page.is_visible('#out')
        page.click(computer)
        assert page.is_visible('.desk [data-pc=snake]')
        page.click('.desk [data-pc=quests]')
        assert '5 из 100' in page.inner_text('.bookHead')
        assert '2 из 25' in page.inner_text('[data-variant="0"]')
        assert page.locator('.variants progress[value="1"]').count() == 3
        assert not page.is_visible('.tableEdge') and not page.is_visible('.treeEdge')
        page.click('[data-variant="0"]')
        page.click('.bookList [data-task="32"]')
        assert page.locator('.statement a').get_attribute('href').endswith('b05_garlands.ods')
        page.click('.pythonToggle')
        page.click('.CodeMirror')
        page.keyboard.insert_text('with open(')
        page.click('.pyFile')
        page.keyboard.insert_text(') as f:')
        page.keyboard.press('Enter')
        page.keyboard.insert_text('print(f.readline())')
        page.click('.pyInput')
        page.fill('.pythonDesk > textarea','41')
        page.click('[data-list]')
        page.click('.bookList [data-task="32"]')
        page.click('.pythonToggle')
        assert page.input_value('.pythonDesk > textarea') == '41'
        assert 'b05_garlands.ods' in page.inner_text('.CodeMirror')
        page.select_option('.pyTools select', 'cpp')
        page.keyboard.insert_text('int main() {}')
        assert not page.input_value('.pythonDesk > textarea')
        page.select_option('.pyTools select', 'python')
        assert page.input_value('.pythonDesk > textarea') == '41'
        assert 'b05_garlands.ods' in page.inner_text('.CodeMirror')
        page.select_option('.pyTools select', 'cpp')
        assert 'int main()' in page.inner_text('.CodeMirror')
        page.click('[data-list]')
        page.click('[data-variant="0"]')
        page.click('.bookList [data-task="72"]')
        for field, value in zip(page.locator('.quests input').all(), ['24','44','45','42'], strict=True):
            field.fill(value)
        page.click('.checkAnswer')
        assert 'Верно' in page.inner_text('.quests [role=status]')
        assert page.is_visible('#out') and not page.is_visible('#parcel')
        page.click('#closeNote')
        page.click('[data-pc=close]')
        page.click('.taskbar [data-pc=start]')
        assert page.locator('#family [data-pc=quests]').count() == 1
        page.keyboard.press('Escape')
        page.click('.desk [data-pc=quests]')
        assert '6 из 100' in page.inner_text('.bookHead')
        page.keyboard.press('Escape')
        shortcut.click()
        assert '6 из 100' in page.inner_text('.prizeBanner')
        assert page.inner_text('.upcoming b') == '7'
        assert page.inner_text('.upcoming span') == 'Подарок'
        assert 'Змейка за мандаринами' in page.inner_text('.prizeList li[value="5"]')
        assert 'Мандарины' not in page.inner_text('.prizes')
        page.click('.chin [data-pc=off]')
        page.click('#roomExit')
        page.click('#preview')
        assert page.is_visible('#parcel') and not page.is_visible('.tableEdge')
        page.click('#parcel')
        page.click('#unbox button')
        page.click('#closeNote')
        assert not page.is_visible('.treeEdge')
        fruit = '#deskFood [data-bite="10"]'
        assert page.is_visible(fruit)
        assert page.locator(fruit+' .whole').count() == 3
        page.click(fruit)
        assert page.locator(fruit+' .segment').count() == 8
        assert page.locator(fruit+' .whole').count() == 2
        page.click(fruit)
        page.reload()
        assert page.locator(fruit+' .segment').count() == 7
        page.hover('.tableEdge path')
        assert page.locator('.tableEdge path').evaluate('el=>getComputedStyle(el).stroke') != 'none'
        page.click('.tableEdge path')
        for _ in range(7):
            page.click('#supper [data-bite="10"]')
        page.click('#supper .food-actions button:first-child')
        assert page.locator('#supper .citrus .whole').count() == 2
        assert not page.locator('#supper .citrus .rind').count()
        for remaining in (1,0):
            page.click('#supper [data-bite="10"]')
            assert page.locator('#supper .citrus .whole').count() == remaining
            assert page.locator(fruit+' .whole').count() == remaining
            for _ in range(8):
                page.click('#supper [data-bite="10"]')
            page.click('#supper .food-actions button:last-child')
        # The next batch must not reset peels that were left on the table.
        assert page.locator(fruit+' .whole').count() == 3
        for _ in range(9):
            page.click('#supper [data-bite="10"]')
        assert 'Сутки без мандаринов' in page.inner_text('#supper .remark')
        page.evaluate('''() => {
            const key='winter-mandarin-v1';
            const state=JSON.parse(roomStore.getItem(key));
            state.until=Date.now()-1;
            roomStore.setItem(key,JSON.stringify(state));
            Mandarin.refresh();
        }''')
        assert page.locator('#supper .whole').count() == 3
        assert not page.locator('#supper .rind').count()
        page.click('#supper [data-close]')
        page.click(computer)
        shortcut.click()
        assert 'Мандарины' in page.inner_text('.prizeList li[value="6"]')
        page.click('[data-pc=close]')
        page.click('.desk [data-pc=quests]')
        for index,answer in [(5,'5'),(6,'0010')]:
            page.click(f'[data-variant="{index-4}"]')
            page.click(f'.bookList [data-task="{index}"]')
            page.fill('.quests input',answer)
            page.click('.checkAnswer')
            if index==5:
                assert page.is_visible('#out') and not page.is_visible('.sled')
                page.click('#out')
                page.click('#preview')
                assert page.is_visible('#parcel') and not page.is_visible('.sled')
                page.click('#parcel')
                page.click('#unbox button')
                assert page.inner_text('#postTitle') == 'Санки'
                page.click('#closeNote')
                page.click('.sled')
                assert page.is_visible('#slide')
                page.click('#homeSled')
                page.reload()
                assert page.is_visible('.sled') and not page.is_visible('#parcel')
                page.click(computer)
                shortcut.click()
                assert 'Санки' in page.inner_text('.prizeList li[value="7"]')
                page.click('[data-pc=close]')
                page.click('.desk [data-pc=quests]')
        page.click('#out')
        page.click('#preview')
        page.click('#parcel')
        page.click('#unbox button')
        page.click('#closeNote')
        page.hover('.treeEdge path')
        assert page.locator('.treeEdge path').evaluate('el=>getComputedStyle(el).stroke') != 'none'
        page.click('.treeEdge path')
        assert page.is_visible('#workshop .hook svg')
        page.click('#workshop [data-x]')
        page.reload()
        assert not page.is_visible('#parcel')
        assert page.is_visible('.treeEdge') and page.is_visible('.tableEdge')
        # Полученные ранее призы. Проверяем уборку в обоих видах стола.
        page.evaluate("""() => {
            const s = JSON.parse(roomStore.getItem('intro-2007-v1'));
            for (const g of Rewards.all.filter(g=>g.step<=80)) {
                s[g.key]=g.game?'installed':'opened';
            }
            roomStore.setItem('intro-2007-v1',JSON.stringify(s));
            Supper.placeDish(8);
        }""")
        page.reload()
        cake = '#deskFood [data-bite="8"]'
        piles = page.locator('#deskCrumbs button[data-pile]')
        page.hover(cake)
        assert 'drop-shadow' in page.locator(cake).evaluate('el=>getComputedStyle(el).filter')
        assert page.locator('.tableEdge path').evaluate('el=>getComputedStyle(el).stroke') == 'none'
        page.click(cake)
        page.wait_for_timeout(550)
        assert piles.count() == 2
        piles.first.click()
        assert piles.count() == 1
        for _ in range(3):
            page.click(cake)
        page.wait_for_timeout(550)
        assert piles.count() == 7
        page.click('.tableEdge path')
        close_piles = page.locator('#supper [data-pile]')
        assert close_piles.count() == 7
        close_piles.first.click()
        page.click('#supper [data-close]')
        page.reload()
        assert piles.count() == 6
        for _ in range(6):
            piles.first.click()
        assert piles.count() == 0
        page.click('.tableEdge path')
        assert close_piles.count() == 0
        # Последний подарок и повтор финала через календарь.
        page.evaluate("""() => {
            const s = JSON.parse(roomStore.getItem('intro-2007-v1'));
            for (const g of Rewards.all) s[g.key]=g.game?'installed':'opened';
            s.star='gift';
            roomStore.setItem('intro-2007-v1',JSON.stringify(s));
        }""")
        page.reload()
        assert not page.is_visible('#memoryEnd')
        page.click('#parcel')
        page.click('#unbox button')
        page.wait_for_selector('#memoryEnd')
        page.wait_for_selector('#squareFriends.ready')
        assert page.locator('#squareFriends i').count() == 100
        assert page.locator('#squareFriends .arriving').count() == 1
        assert page.is_visible('#skyShow') and not page.is_visible('#crowdControl')
        assert 'Квест прошли 100 человек' in page.inner_text('#squareCount')
        assert page.is_visible('#tree .ruby')
        assert page.locator('#tree .bulb').count()
        page.click('#memoryEnd button')
        page.wait_for_function("roomStore.getItem('square-seen')==='1'")
        page.reload()
        assert not page.is_visible('#memoryNote')
        page.click('.calendar')
        page.click('#squareReplay')
        page.wait_for_selector('#squareFriends.ready')
        assert page.is_visible('#memoryEnd')
        page.click('#memoryEnd button')

        # The A+ paper palette must not replace the games' own colours.
        pack = Path(__file__).resolve().parents[2] / 'themes/static/themes/aplus'
        for css in ('tokens.css', 'room.css'):
            page.add_style_tag(path=pack / css)
        for action, title, back in [('ski','#skiMenu h2','#leaveRace'),
                                    ('sled','#garage h2','#homeSled'),
                                    ('ice','#rink h2','#iceExit'),
                                    ('film','.crt h2','[data-tv="off"]')]:
            page.click(f'#room [data-go="{action}"]')
            page.mouse.move(0, 0)
            page.wait_for_selector(title)
            selectors = [title, back]
            if action == 'film':
                selectors.extend(['.tv-options button', '.tv-options button b'])
            for selector in selectors:
                assert page.eval_on_selector(selector, '''el=>{
                    const colors=()=>[getComputedStyle(el).color,getComputedStyle(el).backgroundColor].join();
                    document.body.classList.remove('theme-aplus');
                    const original=colors();
                    document.body.classList.add('theme-aplus');
                    return colors()===original;
                }'''), selector
            page.click(back)
        # В примерке призов вступления нет. Календарь уже исправлен.
        page.add_init_script('window.prizePreview={count:40,animate:false}')
        page.reload()
        assert page.locator('#room.has-ice .calendar.corrected').count() == 1
        assert not page.is_visible('#memoryNote')
        assert not errors, errors
        print(w,'OK')
