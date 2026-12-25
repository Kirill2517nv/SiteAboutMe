"""Local acceptance checks. Run with Python Playwright and Chromium."""
from pathlib import Path
from playwright.sync_api import sync_playwright

url = Path(__file__).with_name('index.html').resolve().as_uri()
screenshots = Path(__file__).resolve().parents[2] / '.run_tmp' / 'new-year'


def check(browser, width):
    page = browser.new_page(viewport={'width':width,'height':900 if width==1440 else 844},
                            reduced_motion='reduce', has_touch=width==390)
    errors = []
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.set_default_timeout(3500)
    page.goto(url+'#pc-demo')
    def pc(action):
        el = page.locator(f'#family [data-pc="{action}"]:visible').first
        el.tap() if width==390 else el.click()
    def shot(name):
        screenshots.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(screenshots / f'pc-{name}-{width}.png'))
    def saved():
        return page.evaluate('JSON.parse(localStorage["family-pc-v1"])')
    def game(action):
        page.click(f'[data-game="{action}"]')
    def trip(action):
        page.click(f'[data-trip="{action}"]')
        return page.inner_text('#family .trip')
    def esc():
        page.keyboard.press('Escape')
    def level(n):
        page.locator('#slider').evaluate('(el,n)=>{el.value=n;el.dispatchEvent(new Event("input"))}',n)
    def monitor():
        page.click('.spot[data-go=computer]')
    def visible(selector):
        assert page.is_visible(selector),selector
    shot('desktop')
    pc('off')
    level(19)
    monitor()
    assert '20. Компьютер' in page.inner_text('#popup')
    esc()
    level(20)
    monitor()
    pc('study')
    pc('atlas')
    assert '20' in trip('r1')
    assert '27' in trip(5)
    esc()
    visible('.window.study')
    esc()
    visible('#family[open]')
    esc()
    level(67)
    # A bowl sits on the middle of the notebook in the furnished demo.
    notebook = page.locator('.notebook')
    box = notebook.bounding_box()
    notebook.click(position={'x': box['width'] * .28, 'y': box['height'] * .53})
    page.click('[data-go=pick67]')
    page.click('[data-go=place6]')
    assert 'Лыжня' in page.inner_text('.trip')
    pc('close')
    pc('disc')
    # Exercise all entries through the same handlers as a click.
    titles = page.evaluate("""()=>{
      const all=[],click=k=>document.querySelector('#family .pane [data-pc="'+k+'"]').click();
      for(let i=0;i<10;i++){
        click('page'+i);
        for(let j=i*10;j<i*10+10;j++){
          const name=document.querySelector('[data-pc=pick'+j+']').childNodes[1].textContent;
          click('pick'+j);
          all.push([name,!!document.querySelector('.window.setup')]);
          if(j<2)document.querySelector('.titlebar [data-pc=back]').click();
          else click('back');
        }
      }
      return all;
    }""")
    assert len(set(t for t,_ in titles))==100 and sum(ok for _,ok in titles)==2
    pc('pick99')
    visible('.window.error')
    pc('back')
    visible('[data-pc=pick99]')
    pc('page0')
    pc('pick0')
    shot('setup')
    pc('install')
    page.wait_for_selector('.snake .board')
    page.keyboard.press('ArrowRight')
    page.wait_for_selector('.snake .tail:nth-child(68)')
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    head=page.eval_on_selector('.head','el=>Array.from(el.parentNode.children).indexOf(el)')
    page.wait_for_timeout(400)
    assert head==page.eval_on_selector('.head','el=>Array.from(el.parentNode.children).indexOf(el)')
    assert saved()['records']['snake']==1
    pc('expand')
    visible('#family.full')
    pc('expand')
    game('toggle')
    page.wait_for_function("document.querySelector('#family .status').textContent.includes('Столкновение')")
    game('new')
    if width==390:
        box=page.locator('#family .board').bounding_box()
        cdp=page.context.new_cdp_session(page)
        for kind,offset in [('touchStart',110),('touchMove',40),('touchEnd',None)]:
            points=[] if offset is None else [{'x':box['x']+80,'y':box['y']+offset}]
            cdp.send('Input.dispatchTouchEvent',{'type':kind,'touchPoints':points})
            page.wait_for_timeout(80)
    else:
        page.keyboard.press('KeyW')
    page.wait_for_selector('.snake .head:nth-child(54)')
    game('new')
    # Drive the real step callback around a Hamiltonian cycle, placing fruit
    # on the next free square. No game data is written by the test.
    page.evaluate("""()=>{
      const loop=Array.from({length:12},(_,i)=>12*i);
      for(let y=11;y>=0;y--)for(let x=1;x<=11;x++)loop.push(y*12+(y%2?x:12-x));
      const set=window.setInterval,rand=Math.random;
      let step;
      window.setInterval=fn=>{step=fn;return 0};
      const snake=[65,64,63];
      let i=loop.indexOf(65);
      for(let turn=0;turn<143;turn++){
        const h=loop[++i%144],code=({1:'ArrowRight','-1':'ArrowLeft',12:'ArrowDown','-12':'ArrowUp'})[h-snake[0]];
        window.dispatchEvent(new KeyboardEvent('keydown',{code}));
        snake.unshift(h);
        if(turn<2)snake.pop();
        const free=Array.from({length:144},(_,n)=>n).filter(n=>!snake.includes(n));
        Math.random=()=>(free.indexOf(loop[(i+1)%144])+.5)/free.length;
        step();
      }
      window.setInterval=set;Math.random=rand;
    }""")
    assert 'Победа' in page.inner_text('#family .status')
    assert saved()['records']['snake']==141
    pc('close')
    pc('disc')
    pc('pick1')
    pc('install')
    page.wait_for_selector('.tiles .board')
    game('toggle')
    visible('.original')
    game('toggle')
    # Replay the inverse shuffle for a reproducible win.
    page.evaluate("""()=>{
      const random=Math.random;
      Math.random=()=>0;
      document.querySelector('[data-game=new]').click();
      Math.random=random;
      const path=[];
      let prev=-1,j=15;
      for(let i=0;i<36;i++){
        path.push(j);
        const k=Array.from({length:16},(_,n)=>n).find(n=>n!==prev&&
          Math.abs(n%4-j%4)+Math.abs((n>>2)-(j>>2))===1);
        prev=j;j=k;
      }
      for(const i of path.reverse())document.querySelector('[data-cell="'+i+'"]').click();
    }""")
    assert 'собран' in page.inner_text('#family .status')
    pc('close')
    pc('disc')
    pc('pick1')
    visible('.window.tiles')
    pc('close')
    pc('system')
    assert '64 из 256' in page.inner_text('#family .pane')
    pc('close')
    pc('lights')
    game('toggle')
    page.click('[data-cell="5"]')
    assert page.inner_text('[data-cell="5"]')=='⚑'
    game('toggle')
    page.evaluate("""()=>{
      const random=Math.random;
      Math.random=()=>0;
      document.querySelector('[data-cell="63"]').click();
      Math.random=random;
    }""")
    assert saved()['records']['lights']==56
    game('new')
    page.evaluate("""()=>{
      const random=Math.random;
      Math.random=()=>0;
      document.querySelector('[data-cell="1"]').click();
      Math.random=random;
      document.querySelector('[data-cell="0"]').click();
    }""")
    assert 'перегорела' in page.inner_text('#family .status')
    pc('close')
    pc('friends')
    pc('play')
    pc('close')
    pc('music')
    assert 'Стоп' in page.inner_text('.track')
    pc('close')
    pc('misc')
    pc('archive')
    pc('unpack')
    pc('apply')
    assert saved()['winter']
    pc('off')
    page.reload()
    assert saved()['installed']==['snake','tiles'] and saved()['winter']
    pc('music')
    assert 'Играть' in page.inner_text('.track')
    pc('close')
    pc('photos')
    pc('wall')
    pc('apply')
    pc('study')
    pc('atlas')
    page.mouse.move(0,0)
    shot('map')
    page.emulate_media(reduced_motion='no-preference')
    page.focus('[data-trip="r0"]')
    page.keyboard.press('Enter')
    page.wait_for_function("document.querySelector('.trip').textContent.includes('34')")
    page.emulate_media(reduced_motion='reduce')
    for i,n in enumerate([34,67,47]):
        assert str(n) in trip('r'+str(i))
    for i in [4,10,18]:
        trip(i)
        assert 'пуст' in trip(i)
    assert len(saved()['found'])==3 and 'мышь' in trip('fish')
    assert '80' in trip('ski')
    pc('off')
    level(100)
    monitor()
    pc('start')
    pc('test')
    for part in ['cpu','gpu','wide','ram','audio']:
        page.check(f'#family [data-part={part}]')
    pc('close')
    visible('.player canvas')
    visible('#family.wide')
    pc('system')
    assert '2 ГБ' in page.inner_text('#family .pane')
    pc('model')
    assert not page.is_visible('#family.wide')
    pc('model')
    pc('close')
    pc('lights')
    game('mode')
    assert page.locator('[data-cell]').count()==144
    pc('close')
    pc('snake')
    game('mode')
    game('toggle')
    page.wait_for_function('JSON.parse(localStorage["family-pc-v1"]).records.snakePlus===1')
    pc('close')
    pc('study')
    pc('atlas')
    assert 'пунктир' in trip('ski')
    for i in [1,2,5,8,9,11,12,15,16,19]:
        assert 'Откроется' not in trip(i)
    pc('off')
    level(19)
    level(20)
    monitor()
    visible('#family .desk [data-pc=tiles]')
    pc('start')
    pc('test')
    pc('reset')
    assert not any(saved()['parts'].values())
    pc('off')
    # The student room now starts with a letter. Resume after the computer gift.
    page.evaluate('''() => {
        const state = {stage:'opened', solved:paperTasks.map(t => t.id)};
        for (const g of Rewards.all.filter(g => g.step < 100)) {
            state[g.key] = g.game ? 'installed' : 'opened';
        }
        roomStore.setItem('intro-2007-v1', JSON.stringify(state));
    }''')
    page.click('#preview')
    monitor()
    pc('start')
    assert not page.locator('#family [data-pc=test]').count()
    esc()
    esc()
    visible('body.student')
    for action,dialog in [('year','yearBook'),('map','popup'),('table','supper'),('film','cinema'),('ski','race'),('ice','rink'),('sled','slide')]:
        page.evaluate('a=>panel(a)',action)
        visible('#'+dialog+'[open]')
        page.evaluate('id=>document.getElementById(id).close()',dialog)
    assert not errors,errors
    page.close()
    print(width,'OK')


with sync_playwright() as p:
    browser=p.chromium.launch()
    for width in [1440,390]:
        check(browser,width)
    browser.close()
