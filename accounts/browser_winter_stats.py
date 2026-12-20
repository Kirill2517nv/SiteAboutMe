"""Browser regression: manage.py test accounts.browser_winter_stats."""
import asyncio
from unittest.mock import patch

from django.conf import settings
from django.contrib.auth.models import User
from django.contrib.staticfiles.testing import StaticLiveServerTestCase
from django.urls import reverse
from django.test import override_settings
from playwright.sync_api import sync_playwright

from .models import Profile, WinterRoomStats


@override_settings(STORAGES={
    **settings.STORAGES,
    'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
})
class SharedStatsBrowser(StaticLiveServerTestCase):
    host = '127.0.0.1'

    def test_admin_tv_guide(self):
        admin = User.objects.create_superuser('tv-admin')
        self.client.force_login(admin)
        cookie = self.client.cookies[settings.SESSION_COOKIE_NAME].value
        if hasattr(asyncio, 'ProactorEventLoop'):
            self.enterContext(patch('asyncio.new_event_loop', asyncio.ProactorEventLoop))
        with sync_playwright() as p:
            browser = p.chromium.launch()
            page = browser.new_page(viewport={'width': 390, 'height': 844})
            page.context.add_cookies([dict(name=settings.SESSION_COOKIE_NAME,
                                           value=cookie, url=self.live_server_url)])
            page.goto(self.live_server_url + reverse('accounts:room_statistics'))
            page.click('a[href*="tv=1"]')
            page.wait_for_selector('.tv-list button')
            self.assertEqual(page.locator('.tv-list button').count(), 13)
            page.locator('.tv-list button').last.click()
            page.locator('.tv-options button').first.click()
            page.click('[data-tv=guide]')
            page.wait_for_selector('.tv-list button')
            self.assertEqual(page.evaluate('localStorage.length'), 0)
            browser.close()
        self.assertFalse(WinterRoomStats.objects.filter(user=admin).exists())

    @override_settings(DEBUG=False)
    def test_student_tv_media(self):
        user = User.objects.create_user('tv-viewer')
        Profile.objects.create(user=user)
        self.client.force_login(user)
        cookie = self.client.cookies[settings.SESSION_COOKIE_NAME].value
        if hasattr(asyncio, 'ProactorEventLoop'):
            self.enterContext(patch('asyncio.new_event_loop', asyncio.ProactorEventLoop))
        with sync_playwright() as p:
            browser = p.chromium.launch()
            page = browser.new_page()
            page.context.add_cookies([dict(name=settings.SESSION_COOKIE_NAME,
                                           value=cookie, url=self.live_server_url)])
            page.goto(self.live_server_url + reverse('accounts:room'))
            self.assertFalse(page.evaluate('Boolean(window.mountPrizePreview)'))
            self.assertEqual(page.evaluate('tvFilms.length'), 13)
            self.assertTrue(page.evaluate('tvFilms.every(f => f.questions.length === 10)'))
            media = page.evaluate('tvFilms.flatMap(f => f.questions.map(q => q[4]).filter(Boolean))')
            self.assertEqual(len({item['src'] for item in media}), 65)
            errors = page.evaluate('''async items => {
                const failed = [];
                async function check({src, type}) {
                    const el = document.createElement(type === 'image' ? 'img' : type);
                    const ok = await new Promise(resolve => {
                        const timeout = setTimeout(() => resolve(false), 10000);
                        const finish = value => { clearTimeout(timeout); resolve(value); };
                        el.onload = () => finish(el.naturalWidth > 0);
                        el.onloadeddata = () => finish(el.duration > 0);
                        el.onerror = () => finish(false);
                        el.preload = 'auto';
                        el.src = src;
                    });
                    if (!ok) failed.push(src);
                }
                for (let i = 0; i < items.length; i += 4)
                    await Promise.all(items.slice(i, i + 4).map(check));
                return failed;
            }''', media)
            self.assertEqual(errors, [])
            browser.close()

    def test_shared_stats(self):
        host = User.objects.create_user('host', first_name='Марина', last_name='Орлова')
        Profile.objects.create(user=host, theme_pack='aplus')
        viewer = User.objects.create_user('viewer')
        WinterRoomStats.objects.create(user=viewer, device='212a4d70-14ee-4ff2-8748-f1fe790784ad',
                                       counters={'races2':5}, solved=['P01'])
        admin = User.objects.create_superuser('admin', first_name='Скрытый')
        WinterRoomStats.objects.create(user=admin, device='212a4d70-14ee-4ff2-8748-f1fe790784ad',
                                       counters={'races2':99}, solved=['P01'])
        cookies = []
        for user in (host, viewer):
            self.client.force_login(user)
            cookies.append(dict(name=settings.SESSION_COOKIE_NAME,
                                value=self.client.cookies[settings.SESSION_COOKIE_NAME].value,
                                url=self.live_server_url))
            self.client = self.client_class()
        # Playwright starts a subprocess. Windows selector loops cannot do that.
        if hasattr(asyncio, 'ProactorEventLoop'):
            self.enterContext(patch('asyncio.new_event_loop', asyncio.ProactorEventLoop))
        with sync_playwright() as p:
            browser = p.chromium.launch()
            for index, width in enumerate((1180,390)):
                page = browser.new_page(viewport={'width':width,'height':820}, reduced_motion='reduce')
                page.context.add_cookies([cookies[index]])
                errors = []
                page.on('pageerror', lambda e: errors.append(str(e)))
                page.set_default_timeout(5000)
                if index == 0:
                    page.goto(self.live_server_url+reverse('accounts:room'))
                    page.click('#memoryNote button')
                    page.wait_for_selector('.calendar.corrected')
                    page.evaluate("""() => {
                        const state={stage:'opened',solved:paperTasks.map(t=>t.id)};
                        for(const g of Rewards.all.filter(g=>g.step<=90))state[g.key]=g.game?'installed':'opened';
                        roomStore.setItem('intro-2007-v1',JSON.stringify(state));
                        roomStore.setItem('pc-answers-v1',JSON.stringify({P02:{values:['ywzx'],correct:true}}));
                        roomStore.setItem('family-pc-v1',JSON.stringify({records:{snake:12}}));
                        RoomStats.add({sausage:2,catSausage:3,races2:1});
                    }""")
                    page.reload()
                    page.click('#room .spot[data-go="computer"]')
                    page.click('.desk [data-pc=stats]')
                    page.get_by_text('Все участники', exact=True).click()
                else:
                    page.goto(self.live_server_url+reverse('accounts:room_statistics'))
                self.assertFalse(errors,errors)
                page.wait_for_selector('.statGrid tbody tr')
                self.assertEqual(page.locator('.statGrid tbody tr').count(),2)
                self.assertNotIn('Санки', page.inner_text('.statGrid'))
                self.assertNotIn('Скрытый', page.inner_text('.statGrid'))
                self.assertIn('Марина Орлова', page.inner_text('.statGrid'))
                page.fill('.statSearch input','орлова')
                self.assertEqual(page.locator('.statGrid tbody tr').count(),1)
                self.assertEqual(page.locator('.statGrid tbody td').nth(1).inner_text(),'5')
                page.click('.statGrid tbody button')
                self.assertIn('5 из 100',page.inner_text('.statBody'))
                page.get_by_text('На улице',exact=True).click()
                self.assertNotIn('Санки', page.inner_text('.statBody'))
                page.get_by_text('За столом',exact=True).click()
                self.assertEqual(page.locator('.statBody section').first.locator('dd').all_text_contents(),['2','3'])
                page.get_by_text('Игры',exact=True).click()
                self.assertIn('12',page.inner_text('.statBody'))
                page.get_by_text('← К таблице',exact=True).click()
                self.assertEqual(page.input_value('.statSearch input'),'орлова')
                page.fill('.statSearch input','')
                self.assertNotIn('Гонки', page.inner_text('.statGrid thead'))
                for label in ('Биатлон · обычная', 'Биатлон · нечестная', 'НГ ТВ'):
                    page.get_by_text(label, exact=True).click()
                    expected = 'descending' if label == 'НГ ТВ' else 'ascending'
                    self.assertEqual(page.locator('.statGrid th', has_text=label).get_attribute('aria-sort'), expected)
                self.assertTrue(page.eval_on_selector('.stats .pane','el=>el.scrollWidth<=el.clientWidth'))
                self.assertFalse(errors,errors)
                page.close()
            browser.close()

    def test_student_quest(self):
        import re
        from .winter_bank import tasks
        bank = list(tasks().values())
        if hasattr(asyncio, 'ProactorEventLoop'):
            self.enterContext(patch('asyncio.new_event_loop', asyncio.ProactorEventLoop))
        sessions = {}
        for width in (1280, 390):
            user = User.objects.create_user(f'student-{width}')
            Profile.objects.create(user=user)
            self.client.force_login(user)
            sessions[width] = self.client.cookies[settings.SESSION_COOKIE_NAME].value
            self.client = self.client_class()
        with sync_playwright() as p:
            browser = p.chromium.launch()
            for width, cookie in sessions.items():
                page = browser.new_page(viewport={'width': width, 'height': 850}, reduced_motion='reduce')
                page.context.add_cookies([dict(name=settings.SESSION_COOKIE_NAME,
                    value=cookie, url=self.live_server_url)])
                page.route('**/*', lambda r: r.continue_() if r.request.url.startswith(self.live_server_url) else r.abort())
                errors = []
                page.on('pageerror', lambda e: errors.append(str(e)))
                page.on('response', lambda r: errors.append(r.url) if r.status >= 400 else None)
                page.set_default_timeout(7000)
                page.goto(self.live_server_url)
                page.click('#my-room')
                page.click('#memoryNote button')
                page.wait_for_selector('.calendar.corrected')
                page.click('#letter')
                for i, values in enumerate([['12', '6'], ['21'], ['31'], ['28']]):
                    page.click(f'.road[data-page="{i}"]')
                    inputs = page.locator('#answerArea input')
                    for field, value in zip(inputs.all(), values, strict=True):
                        field.fill(value)
                    if not i:
                        inputs.first.fill('0')
                        page.click('#answerArea .gold')
                        page.wait_for_selector('.seal.wrong')
                        inputs.first.fill('12')
                    page.click('#answerArea .gold')
                    page.wait_for_selector('.seal.right')
                    page.click('#answerArea .gold')
                page.click('#out')
                page.click('#my-room')
                page.click('#parcel')
                page.click('#sit')
                page.click('.desk [data-pc=quests]')
                page.wait_for_selector('.bookList')
                self.assertIn('4 из 100', page.inner_text('.variantHeader'))
                task = page.locator('.bookList button:not(.finished)').first
                index = int(task.get_attribute('data-task'))
                task.click()
                inputs = page.locator('#family input[name=answer]')
                answer = bank[index]['answer']
                values = [answer] if inputs.count() == 1 else answer.split()
                for field, value in zip(inputs.all(), values, strict=True):
                    field.fill(value)
                page.click('.checkAnswer')
                page.wait_for_selector('.checkAnswer', state='hidden')
                # Jump over the intermediate gifts, then collect the star as a student.
                answers = {t['id']: re.sub(r'(?:19|20|21) – ', '', t['answer'])
                           for t in bank if not t['paper']}
                page.evaluate('''answers => {
                    const state = JSON.parse(roomStore.getItem('intro-2007-v1'));
                    for (const gift of Rewards.all) {
                        state[gift.key] = gift.step === 100 ? 'gift' : gift.game ? 'installed' : 'opened';
                    }
                    roomStore.setItem('intro-2007-v1', JSON.stringify(state));
                    roomStore.setItem('pc-answers-v1', JSON.stringify(Object.fromEntries(
                        Object.entries(answers).map(([id, value]) => [id, {values:[value], correct:true}])
                    )));
                }''', answers)
                page.reload()
                page.click('#parcel')
                page.wait_for_selector('#memoryEnd')
                page.wait_for_selector('#squareFriends i')
                expected = 1 if width == 1280 else 2
                self.assertEqual(page.locator('#squareFriends i').count(), expected)
                self.assertIn(str(expected), page.inner_text('#squareCount'))
                result = page.evaluate("async () => (await fetch('square/')).json()")
                self.assertEqual(result['position'], expected)
                self.assertFalse(errors, errors)
                page.close()
            browser.close()
