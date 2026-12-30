"""Offline checks for the anonymous Plex Web profile. Requires Playwright."""
from pathlib import Path
import unittest

from playwright.sync_api import sync_playwright


PLAYER = Path(__file__).resolve().parents[1] / "player.js"


class QualityTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        driver = sync_playwright().start()
        cls.addClassCleanup(driver.stop)
        cls.browser = driver.chromium.launch()
        cls.addClassCleanup(cls.browser.close)

    def load(self, profile, *, opt_out=False):
        page = self.browser.new_page()
        self.addCleanup(page.close)
        page.route("**/*", lambda r: r.fulfill(content_type="text/html", body="<body></body>"))
        page.goto("https://plex.example.com/web/index.html")
        page.evaluate("data => { if (data) localStorage.users = JSON.stringify(data); }", profile)
        if opt_out:
            page.evaluate("localStorage.setItem('plex-lan-sync:quality', 'plex')")
        page.add_script_tag(path=PLAYER)
        return page.evaluate("JSON.parse(localStorage.users)")

    def test_clean_profile(self):
        guest = self.load(None)["users"][0]
        self.assertEqual(guest["id"], 0)
        self.assertEqual(guest["experienceSettings"], {
            "localQuality": 9, "remoteQuality": 9,
            "autoAdjustQuality": False, "useHomeStreamingRecommendedSettings": False,
        })

    def test_reset_to_maximum_keeps_other_preferences(self):
        signed_in = {"id": 12, "experienceSettings": {"localQuality": -1}}
        guest = {"id": 0, "experienceSettings": {
            "remoteQuality": 11, "localQuality": -1, "subtitleSize": 75,
            "useHomeStreamingRecommendedSettings": True,
        }}
        result = self.load({"users": [signed_in, guest]})["users"]
        self.assertEqual(result[0], signed_in)
        prefs = result[1]["experienceSettings"]
        self.assertEqual((prefs["localQuality"], prefs["remoteQuality"]), (9, 9))
        self.assertFalse(prefs["useHomeStreamingRecommendedSettings"])
        self.assertEqual(prefs["subtitleSize"], 75)

    def test_keep_explicit_bitrates(self):
        prefs = {"localQuality": 6, "remoteQuality": 4,
                 "useHomeStreamingRecommendedSettings": False, "autoAdjustQuality": False}
        data = {"users": [{"id": 0, "experienceSettings": prefs}]}
        self.assertEqual(self.load(data), data)

    def test_skip_other_storage_layouts(self):
        for data in ({"users": [{"id": 71}]}, {"other": True}):
            self.assertEqual(self.load(data), data)

    def test_browser_override_keeps_maximum_and_automatic_quality(self):
        prefs = {"localQuality": -1, "remoteQuality": 11, "autoAdjustQuality": True,
                 "useHomeStreamingRecommendedSettings": True}
        data = {"users": [{"id": 0, "experienceSettings": prefs}]}
        self.assertEqual(self.load(data, opt_out=True), data)
        self.assertNotEqual(self.load(data), data)

    def panel(self, *, enabled=True):
        page = self.browser.new_page(viewport={"width": 360, "height": 540})
        self.addCleanup(page.close)
        page.set_default_timeout(3000)
        html = """<div class="Player-fullPlayerContainer-test">
            <div class="AudioVideoFullPlayer-topBar-test" style="display:flex;justify-content:end">
                <div><button data-testid="fullscreenButton">FS</button></div>
            </div>
            <video></video>
            <script>
                Object.defineProperties(document.querySelector('video'), {
                    readyState: {value: 4}, duration: {value: 1200}
                });
            </script>
        </div>"""
        page.route("**/*", lambda r: r.fulfill(content_type="text/html", body=html))
        page.goto("https://plex.example.com/web/")
        script = PLAYER.read_text(encoding="utf-8")
        if not enabled:
            script = script.replace("const defaultQuality = 9;", "const defaultQuality = null;")
        page.add_script_tag(content=script)
        page.locator("#toggle").click()
        return page

    def test_panel_toggles_only_the_browser_override(self):
        page = self.panel()
        choice = page.get_by_role("checkbox", name="Use Plex quality settings")
        before = page.evaluate("localStorage.users")
        self.assertFalse(choice.is_checked())
        page.get_by_text("Use Plex quality settings").click()
        self.assertEqual(page.evaluate("localStorage['plex-lan-sync:quality']"), "plex")
        self.assertEqual(page.evaluate("localStorage.users"), before)
        page.locator("#toggle").click()
        page.locator("#toggle").click()
        self.assertTrue(choice.is_checked())
        choice.press("Space")
        self.assertIsNone(page.evaluate("localStorage.getItem('plex-lan-sync:quality')"))
        self.assertEqual(page.evaluate("localStorage.users"), before)

    def test_panel_handles_storage_errors_and_disabled_defaults(self):
        page = self.panel()
        page.evaluate("() => { Storage.prototype.setItem = () => { throw Error('blocked'); }; }")
        choice = page.get_by_role("checkbox")
        choice.click()
        self.assertFalse(choice.is_checked())
        self.assertIn("save the quality setting", page.get_by_role("alert").inner_text())
        self.assertFalse(self.panel(enabled=False).locator("#quality").is_visible())
