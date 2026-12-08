"""Progress persistence regressions. Run with Python, Playwright and Chromium installed."""

import asyncio
import json
import shutil
import threading
import unittest
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.async_api import async_playwright, expect


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class ProgressTests(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls):
        root = Path(__file__).resolve().parents[1]
        cls.server = ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=str(root)))
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.url = f'http://127.0.0.1:{cls.server.server_port}/test-page'
        cls.addClassCleanup(cls.server.server_close)
        cls.addClassCleanup(cls.server.shutdown)

    async def asyncSetUp(self):
        playwright = await async_playwright().start()
        self.addAsyncCleanup(playwright.stop)
        browser = await playwright.chromium.launch(executable_path=shutil.which('chromium'))
        self.addAsyncCleanup(browser.close)
        self.context = await browser.new_context()
        await self.context.route(self.url, lambda route: route.fulfill(content_type='text/html', body='<title>Progress test</title>'))

    async def tab(self, legacy=None):
        page = await self.context.new_page()
        await page.goto(self.url)
        if legacy:
            await page.evaluate('raw => localStorage.setItem("wordsProgressV2", raw)', json.dumps(legacy))
        await page.evaluate("""async () => {
          const {StateManager} = await import('./js/stateManager.js');
          window.state = new StateManager(() => { window.saveFailed = true; });
          await state.ready;
        }""")
        return page

    async def test_legacy_migration_and_concurrent_tabs(self):
        a = await self.tab({'started': True, 'points': 15, 'techniques': {}})
        b = await self.tab()

        async def practice(page, prefix):
            await page.evaluate("""async prefix => {
              for (let i = 0; i < 12; i++) {
                const id = prefix + i;
                state.markStepComplete('unit', id, 'learn');
                state.logResponse({qid: id});
                state.addToReview([id]);
                await new Promise(resolve => setTimeout(resolve, 0));
              }
            }""", prefix)
            await page.wait_for_function('!state.writing && !state.pendingChanges.size')

        await asyncio.gather(practice(a, 'a'), practice(b, 'b'))
        fresh = await self.tab()
        backup = await fresh.evaluate('state.exportData()')
        self.assertEqual(backup['progress']['points'], 15)
        expected = {f'{prefix}{i}' for prefix in 'ab' for i in range(12)}
        self.assertEqual(backup['progress']['techniques']['unit']['subSkills'], {key: ['learn'] for key in expected})
        self.assertCountEqual([answer['qid'] for answer in backup['responses']], expected)
        self.assertEqual(set(backup['review']), expected)

    async def test_revised_course_preserves_placement_and_review(self):
        page = await self.tab({'started': True, 'placementUnit': 5, 'techniques': {
            'u2_digraphs': {'mastered': True, 'subSkills': {'u2_sh_ch': ['learn', 'drill', 'quiz']}},
        }})
        result = await page.evaluate("""async () => {
          const {DataManager, reviewKey} = await import('./js/dataManager.js');
          const data = new DataManager();
          await data.init();
          const units = data.getTechniques();
          const first = data.getTechnique('u2_digraphs');
          // A returning learner has retired items ahead of a still-active question from a split lesson.
          for (let i = 1; i <= 20; i++) {
            state.reviewDeck['u1_short|u1_heart|u1_heart-q' + i] = {due: 0, box: 0};
          }
          const key = 'u9_longer|u9_ph_silent|u9_ph_silent-q1';
          state.reviewDeck[key] = {due: 1, box: 2};
          const due = state.getDueReviewQuestions(data.reviewQuestions, 1);
          const question = due[0];
          return {
            placed: state.nextStep(units).tech.id,
            firstMastered: state.isTechniqueMastered(first),
            shComplete: state.isStepComplete(first.id, 'u2_sh_ch', 'quiz'),
            lesson: question?.subSkillId,
            sameReview: !!question && reviewKey(question.techniqueId, question.id) === key
          };
        }""")
        self.assertEqual(result, {
            'placed': 'u5_silent_e', 'firstMastered': False, 'shComplete': True,
            'lesson': 'u9_wr', 'sameReview': True,
        })

    async def test_unheard_questions_can_be_deferred_and_retried_without_a_grade(self):
        context = await self.context.browser.new_context(service_workers='block', reduced_motion='reduce')
        self.addAsyncCleanup(context.close)
        await context.route('https://**', lambda route: route.abort())
        await context.add_init_script("Object.defineProperty(window, 'speechSynthesis', {value: undefined})")
        await context.route('**/*.mp3*', lambda route: route.abort())
        page = await context.new_page()
        await page.goto(self.url.rsplit('/', 1)[0], wait_until='domcontentloaded')
        await page.locator('#start-btn').click()
        await page.locator('.continue-card button').click()
        await page.wait_for_timeout(375)
        await page.locator('#modal-action-btn').click()

        for _ in range(6):
            await expect(page.locator('.audio-defer')).to_be_visible()
            await expect(page.locator('.q-option').first).to_be_disabled()
            await page.locator('.audio-defer').click()
        await expect(page.locator('.result-title')).to_have_text('بقيت أسئلة مؤجّلة')
        self.assertEqual(await page.locator('.result-score').count(), 0)

        await context.unroute('**/*.mp3*')
        await page.wait_for_timeout(375)
        await page.locator('#modal-action-btn').click()
        option = page.locator('.q-option[data-value="bit"]')
        await expect(option).to_be_enabled()
        await option.click()
        await expect(page.locator('.feedback.ok')).to_be_visible()
        saved = await page.evaluate("""async () => {
          const {StateManager} = await import('./js/stateManager.js');
          const state = new StateManager();
          await state.ready;
          return { attempts: state.responses.length,
                   quizComplete: state.isStepComplete('u2_digraphs', 'u2_short_i_e', 'quiz') };
        }""")
        self.assertEqual(saved, {'attempts': 1, 'quizComplete': False})

    async def test_first_attempts_and_daily_review_totals(self):
        page = await self.tab()
        summary = await page.evaluate("""async () => {
          const {DataManager} = await import('./js/dataManager.js');
          const {TeacherDashboard} = await import('./js/teacherDashboard.js');
          const data = new DataManager();
          await data.init();
          const keys = Array.from(data.reviewQuestions.keys()).slice(0, 120);
          state.addToReview(keys, {dueNow: true});
          state.updateReview(keys[0], true);
          for (let i = 0; i < 6; i++) state.logResponse({
            step: 'drill', type: 'listen', sub: 'u2_short_i_e', firstAttempt: true, ok: i > 0
          });
          state.logResponse({step: 'drill', type: 'listen', sub: 'u2_short_i_e', firstAttempt: false, ok: true});
          const stats = new TeacherDashboard(data, state)._collectStats();
          return [stats.accuracy, stats.reviewDue];
        }""")
        self.assertEqual(summary, ['83%', 119])

    async def test_failed_write_and_atomic_restore(self):
        page = await self.tab()
        await page.wait_for_function('!state.writing')
        await page.evaluate("""() => {
          const transaction = IDBDatabase.prototype.transaction;
          IDBDatabase.prototype.transaction = function(store, mode, ...args) {
            const tx = transaction.call(this, store, mode, ...args);
            if (window.abortWrites && mode === 'readwrite') queueMicrotask(() => tx.abort());
            return tx;
          };
          window.abortWrites = true;
          state.markStepComplete('unit', 'lesson', 'learn');
        }""")
        await page.wait_for_function('window.saveFailed')
        backup = await page.evaluate('state.exportData()')
        self.assertEqual(backup['progress']['techniques']['unit']['subSkills']['lesson'], ['learn'])
        backup['progress']['points'] = 30
        backup['review'] = {'restored': {'box': 1, 'due': 0}}
        failed = await page.evaluate('data => state.importData(data).then(() => false, () => true)', backup)
        self.assertTrue(failed)
        other = await self.tab()
        original = await other.evaluate('state.exportData()')
        self.assertEqual(original['progress']['points'], 0)
        self.assertEqual(original['review'], {})

        await page.evaluate('window.abortWrites = false')
        self.assertTrue(await page.evaluate('data => state.importData(data)', backup))
        fresh = await self.tab()
        restored = await fresh.evaluate('state.exportData()')
        self.assertEqual(restored['progress'], backup['progress'])
        self.assertEqual(restored['review'], backup['review'])


if __name__ == '__main__':
    unittest.main()
