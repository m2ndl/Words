"""Exercise course updates with a real service worker and a warm mobile browser."""

import json
import re
import shutil
import threading
import unittest
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
FIRST, SECOND = 'a' * 40, 'b' * 40


class Pages(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        return super().translate_path(path.removeprefix('/Words'))

    def log_message(self, *args):
        pass

    def do_GET(self):
        path = urlsplit(self.path).path
        if self.server.broken and path == '/Words/styles.css':
            self.send_error(503)
            return
        if path == '/Words/release.txt':
            data = self.server.release.encode()
            content_type = 'text/plain'
        elif path == '/Words/curriculum.json':
            course = json.loads((ROOT / 'curriculum.json').read_text())
            course['techniques'][0]['name_ar'] = self.server.release
            data = json.dumps(course).encode()
            content_type = 'application/json'
        else:
            return super().do_GET()
        self.send_response(200)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)


class UpdateTests(unittest.TestCase):
    def setUp(self):
        self.server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Pages, directory=ROOT))
        self.server.release = FIRST
        self.server.broken = False
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        pw = sync_playwright().start()
        self.addCleanup(pw.stop)
        browser = pw.chromium.launch(executable_path=shutil.which('chromium'))
        self.addCleanup(browser.close)
        self.context = browser.new_context(is_mobile=True, viewport={'width': 390, 'height': 844})
        self.page = self.context.new_page()
        self.url = f'http://127.0.0.1:{self.server.server_port}/Words/'
        self.page.goto(self.url, wait_until='domcontentloaded')
        self.page.wait_for_function('navigator.serviceWorker.controller && performance.getEntriesByType("navigation")[0].type === "reload"')
        self.page.locator('#start-btn').click()
        expect(self.page.locator('.unit-name').first).to_have_text(FIRST)

    def check_for_release(self):
        self.page.evaluate("window.dispatchEvent(new Event('online'))")

    def test_update_waits_for_lesson_and_survives_offline(self):
        self.page.locator('.continue-card button').click()
        # The activity ignores double taps for the first 350 ms.
        self.page.wait_for_timeout(375)
        self.page.locator('#modal-action-btn').click()
        expect(self.page.locator('.q-option').first).to_be_visible()
        self.page.evaluate('window.sameLesson = true')
        self.server.release = SECOND
        self.check_for_release()
        self.page.wait_for_function('sha => navigator.serviceWorker.controller.scriptURL.endsWith(sha)', arg=SECOND)
        self.assertTrue(self.page.evaluate('window.sameLesson'))
        expect(self.page.locator('.q-option').first).to_be_visible()
        self.page.locator('#modal-close-btn').click()
        expect(self.page.locator('.unit-name').first).to_have_text(SECOND)
        self.assertIsNone(self.page.evaluate('window.sameLesson'))
        expect(self.page.locator('.continue-card button')).to_have_attribute('data-go', re.compile('drill'))
        self.context.set_offline(True)
        self.page.reload(wait_until='domcontentloaded')
        expect(self.page.locator('.unit-name').first).to_have_text(SECOND)

    def test_incomplete_release_leaves_old_course_available_and_retries(self):
        self.server.release = SECOND
        self.server.broken = True
        with self.page.expect_response('**/release.txt?*'):
            self.check_for_release()
        self.page.wait_for_function("""async sha => {
          const pending = await caches.has('words-shell-' + sha);
          const reg = await navigator.serviceWorker.getRegistration();
          return pending && !reg.installing && !reg.waiting;
        }""", arg=SECOND)
        self.assertTrue(self.page.evaluate('navigator.serviceWorker.controller.scriptURL').endswith(FIRST))
        self.context.set_offline(True)
        self.page.reload(wait_until='domcontentloaded')
        expect(self.page.locator('.unit-name').first).to_have_text(FIRST)
        self.server.broken = False
        self.context.set_offline(False)
        self.check_for_release()
        expect(self.page.locator('.unit-name').first).to_have_text(SECOND, timeout=15000)
        self.assertFalse(self.page.evaluate("sha => caches.has('words-shell-' + sha)", FIRST))


if __name__ == '__main__':
    unittest.main()
