"""Offline browser test. Install playwright and its Chromium browser to run it."""
from pathlib import Path
import unittest

from playwright.sync_api import sync_playwright


PLAYER = Path(__file__).resolve().parents[1] / "player.js"
NOTICE = """
<div class="EmptyPage-content-test">
  <div class="EmptyPage-title-test">Home server is unclaimed and not secure</div>
  <a href="/claim">Claim it now</a>
  <button type="button">Don't show this again</button>
</div>
"""


class ClaimNoticeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        driver = sync_playwright().start()
        cls.addClassCleanup(driver.stop)
        cls.browser = driver.chromium.launch()
        cls.addClassCleanup(cls.browser.close)

    def check_notice(self, *, claimed=0, server="local", markup=NOTICE, saved=False, dismiss=False):
        page = self.browser.new_page()
        self.addCleanup(page.close)
        page.route("**/*", lambda route: route.fulfill(content_type="text/html", body="<body></body>"))
        page.route("**/identity", lambda route: route.fulfill(
            content_type="application/xml",
            body=f'<MediaContainer claimed="{claimed}" machineIdentifier="local"/>',
        ))
        page.goto(f"https://plex.example.com/web/index.html#!/server/{server}/details")
        page.evaluate("""saved => {
            if (saved) localStorage.deviceSettings = JSON.stringify({dismissedUnclaimedServers:{local:true}});
            window.events = [];
            for (const type of ['mousedown','mouseup','click']) {
                document.addEventListener(type, e => events.push([e.target.tagName, type]));
            }
        }""", saved)
        with page.expect_event("requestfinished", predicate=lambda req: req.url.endswith("/identity")):
            page.add_script_tag(path=PLAYER)
        page.evaluate("html => document.body.innerHTML = html", markup)
        if dismiss:
            page.wait_for_function("events.length >= 2", timeout=2000)
        page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => resolve(true)))")
        expected = [["BUTTON", "mousedown"], ["BUTTON", "mouseup"]] if dismiss else []
        self.assertEqual(page.evaluate("events"), expected)

    def test_dismiss_local_notice(self):
        self.check_notice(dismiss=True)

    def test_leave_other_prompts_alone(self):
        self.check_notice(claimed=1)
        self.check_notice(server="other")
        self.check_notice(saved=True)
        self.check_notice(markup=NOTICE.replace("unclaimed and not secure", "unavailable"))
        self.check_notice(markup=NOTICE.replace("Don't show this again", "Claim it now"))


if __name__ == "__main__":
    unittest.main()
