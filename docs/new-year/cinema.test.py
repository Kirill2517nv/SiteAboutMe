"""Run with Python Playwright and Chromium. Uses an isolated context on file://."""
from pathlib import Path

from playwright.sync_api import sync_playwright


def check_tv(page):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(4000)
    page.emulate_media(reduced_motion="reduce")
    page.add_init_script("Date.now=()=>Date.UTC(2026,11,15,16,59,59)")
    page.goto(Path(__file__).with_name("index.html").resolve().as_uri() + "#tv")
    expected_ads = {
        "ads/coca-cola-1999.mp4", "ads/mms-2005.mp4", "ads/coca-cola-2004.mp4",
        "ads/pepsi-2003.mp4", "ads/kinder-2009.mp4", "ads/milky-way-1999.mp4",
        "ads/coca-cola-2008.mp4", "ads/whiskas-snegopad.mp4", "ads/mts-2005.mp4",
        "ads/lays-2009.mp4", "ads/megafon-2002.mp4", "ads/eldorado-2006.mp4",
    }
    ads = page.evaluate("tvCommercials")
    assert set(ads) == expected_ads and len(ads) == len(expected_ads)
    assert all((Path(__file__).with_name("ads") / ad.removeprefix("ads/")).is_file() for ad in ads)
    assert page.evaluate("""tvFilms.every(f => f.questions.length===10 &&
        new Set(f.questions.map(q=>q[0])).size===10 &&
        f.questions.every(q=>[4,5].includes(q.length) && new Set(q.slice(1,4)).size===3))""")
    assert page.evaluate("new Set(tvFilms.map(f=>f.id)).size===tvFilms.length")

    def press(action):
        page.locator(f'[data-tv="{action}"]:visible').first.click()

    def data():
        return page.evaluate('JSON.parse(localStorage["winter-tv-v1-preview"])')

    def answer(correct):
        value = 0 if correct else 1
        page.locator(f'[data-tv="answer"][data-value="{value}"]').click()
        press("next")

    def finish_ad(after="quiz"):
        assert page.locator(".ad-card").is_visible()
        assert "РЕКЛАМА" in page.locator(".ad-card").inner_text()
        assert page.locator(".ad-stage video").count() == 0
        assert page.locator(".crt button").count() == 0
        assert page.locator('[data-tv="skip"]').count() == 0
        page.wait_for_selector(".ad-stage video", timeout=10000)
        page.wait_for_function("""() => { const v=document.querySelector('.ad-stage video');
            return v && v.readyState>=1 && Number.isFinite(v.duration) && v.duration>1; }""",
            timeout=15000)
        info = page.evaluate("""() => { const v=document.querySelector('.ad-stage video');
            return {paused:v.paused, duration:v.duration,
                    listed:tvCommercials.some(s=>v.currentSrc.endsWith('/'+s))}; }""")
        assert info["listed"] and not info["paused"]
        assert page.locator(".crt button").count() == 0
        assert page.locator('[data-tv="skip"]').count() == 0
        page.evaluate("""() => { const v=document.querySelector('.ad-stage video');
            v.currentTime=v.duration-0.15; }""")
        page.wait_for_function("document.querySelector('.crt').dataset.view === '" + after + "'",
                               timeout=10000)
        return info

    def play(points):
        watched = 0
        for i in range(10):
            answer(i < points)
            if page.locator('[data-view="ad"]').count():
                assert data()["run"]["adAt"] == i + 1
                watched += 1
                finish_ad("quiz")
                assert len(data()["run"]["answers"]) == i + 1
        assert watched == int(bool(data()["run"]["adAt"]))
        assert page.locator('[data-view="result"]').count()
        assert data()["stats"][data()["run"]["id"]]["last"] == points

    guide = page.locator('.tv-side [data-tv="guide"]')
    press("preview-guide")
    press("advert")
    finish_ad("guide")
    assert page.locator(".tv-list").is_visible()
    press("guide")
    assert guide.is_disabled()
    assert "НГ ТВ" in page.locator(".on-air").inner_text()
    first = data()["run"]["id"]
    play(8)
    assert not page.locator(".crt details").count()
    assert "По всем каналам" in page.locator(".crt").inner_text()
    press("retry")
    assert data()["run"]["id"] == first
    play(9)
    press("off")
    page.click("#demoTV")
    assert data()["run"]["id"] == first
    play(10)
    assert data()["stats"][first]["wins"] == 2
    assert guide.is_disabled()
    # Cross midnight in Novosibirsk. Every new run in this test gets an ad.
    page.evaluate("Math.random=()=>0.2")
    played = {first}
    for index, points in enumerate([10, 9]):
        page.evaluate(f"Date.now=()=>Date.UTC(2026,11,{15+index},17)")
        press("retry")
        assert data()["run"]["id"] not in played
        played.add(data()["run"]["id"])
        play(points)
        assert guide.is_enabled() == (index == 1)
    press("guide")
    assert page.locator(".tv-list button").count() >= 6
    assert sum(1 for s in data()["stats"].values() if s["wins"]) == 3
    page.set_viewport_size({"width": 360, "height": 640})
    page.locator(".tv-list button").last.click()
    page.locator('[data-tv="answer"]').first.click()
    assert data()["run"]["id"] == page.evaluate("tvFilms.at(-1).id")
    saved = data()
    page.reload()
    assert data() == saved
    press("next")
    press("advert")
    press("off")
    page.click("#demoTV")
    # Browser autoplay restrictions must not trap a pupil in an ad break.
    page.evaluate('''() => {
        window.savedPlay = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = () => Promise.reject(new Error('blocked'));
    }''')
    page.evaluate("document.querySelector('[data-tv=advert]').click()")
    page.wait_for_selector('.bumper')
    page.wait_for_selector('.tv-options', timeout=7000)
    page.evaluate("() => { HTMLMediaElement.prototype.play = window.savedPlay; }")
    press("off")
    # In the student room the TV arrives with the tenth solution.
    page.add_init_script("window.prizePreview={count:10,animate:false}")
    page.goto(Path(__file__).with_name("index.html").resolve().as_uri() + "?preview=10#student")
    pack = Path(__file__).resolve().parents[2] / "themes/static/themes/aplus"
    for css in ("tokens.css", "room.css"):
        page.add_style_tag(path=pack / css)
    page.evaluate("document.body.classList.add('theme-aplus')")
    page.click('#room [data-go="film"]')
    assert guide.is_disabled() and not page.locator(".tv-debug").is_visible()
    assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        check_tv(browser.new_page())
        browser.close()
        print("Cinema OK")
