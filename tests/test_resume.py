"""Exercise browser-only playback positions without a Plex server."""
from pathlib import Path
import unittest

from playwright.sync_api import sync_playwright


PLAYER = (Path(__file__).resolve().parents[1] / "player.js").read_text(encoding="utf-8")
KEY = "plex-lan-sync:resume:42"


class ResumeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        driver = sync_playwright().start()
        cls.addClassCleanup(driver.stop)
        cls.browser = driver.chromium.launch()
        cls.addClassCleanup(cls.browser.close)

    def start(self, *, position=0, enabled=True):
        p = self.browser.new_page()
        self.addCleanup(p.close)
        p.route("**/*", lambda r: r.fulfill(content_type="text/html", body="<video></video>"))
        p.goto("https://plex.example.com/web/")
        p.evaluate("""pos => {
            window.v = document.querySelector('video');
            Object.defineProperties(v, {
                readyState:{value:4}, duration:{value:1200}, currentTime:{writable:true,value:pos}
            });
            window.report = () => {};
            window.PerformanceObserver = class {
                constructor(callback) {
                    window.report = (id=42, status=204, duration=1200) => {
                        const query = new URLSearchParams({ratingKey:id, key:'/library/metadata/'+id,
                            state:'playing', time:v.currentTime*1000, duration:duration*1000});
                        const name = location.origin+'/:/timeline?'+query;
                        callback({getEntries:()=>[{name, responseStatus:status}]});
                    };
                }
                observe() {}
            };
        }""", position)
        p.add_script_tag(content=PLAYER.replace("const browserResume = false;",
                                                "const browserResume = true;") if enabled else PLAYER)
        return p

    def test_restore_once_per_item_and_clear_at_end(self):
        p = self.start()
        p.evaluate("report(); v.currentTime=310.5; v.dispatchEvent(new Event('pause'))")
        self.assertEqual(p.evaluate("k=>JSON.parse(localStorage[k])", KEY), {"duration": 1200, "pos": 310})
        p.evaluate("v.currentTime=0; report(43)")
        self.assertEqual(p.evaluate("v.currentTime"), 0)
        p.evaluate("report()")
        self.assertEqual(p.evaluate("v.currentTime"), 310)
        p.evaluate("v.currentTime=0; report()")
        self.assertEqual(p.evaluate("v.currentTime"), 0)
        p.evaluate("v.currentTime=1199; v.dispatchEvent(new Event('ended'))")
        self.assertIsNone(p.evaluate("k=>localStorage.getItem(k)", KEY))

    def test_skip_existing_position_other_cut_and_native_reporting(self):
        for enabled, start, status, duration in ((True, 22, 204, 1200), (True, 0, 204, 800),
                                                 (True, 0, 200, 1200), (False, 0, 204, 1200)):
            with self.subTest(enabled=enabled, start=start, status=status, duration=duration):
                p = self.start(position=start, enabled=enabled)
                p.evaluate("k=>localStorage[k]=JSON.stringify({duration:1200,pos:500})", KEY)
                p.evaluate("args=>report(42,...args)", [status, duration])
                self.assertEqual(p.evaluate("v.currentTime"), start)

    def test_no_storage_or_invalid_data_does_not_interrupt_playback(self):
        p = self.start()
        p.evaluate("k=>localStorage[k]='invalid'", KEY)
        p.evaluate("report(); Object.defineProperty(window,'localStorage',{get(){throw Error()}})")
        p.evaluate("report(43); v.currentTime=23; v.dispatchEvent(new Event('timeupdate'))")
        self.assertEqual(p.evaluate("v.currentTime"), 23)
