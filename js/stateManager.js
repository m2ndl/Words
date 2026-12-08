'use strict';

const PROGRESS_KEY = 'wordsProgressV2';
const RESPONSES_KEY = 'wordsResponsesV2';
const REVIEW_KEY = 'wordsReviewV2';
const SETTINGS_KEY = 'wordsSettingsV2';
const HINTS_KEY = 'wordsHintsV2';
const UNLOCK_KEY = 'phonicsUnlockAll';
const THEME_KEY = 'phonics-theme';
const OLD_PROGRESS_KEY = 'phonicsProgressV1';
const MAX_RESPONSES = 3000;
// Days until an item comes back for review, by box (Leitner-style spacing).
const REVIEW_INTERVALS = [1, 3, 7, 14, 30];
const DAY = 24 * 60 * 60 * 1000;
const STEPS = ['learn', 'drill', 'quiz'];
// Saved placement numbers refer to the original course order, including units since retired.
const PLACEMENT_ORDER = [
  'u0_sounds', 'u1_short', 'u2_digraphs', 'u3_blends', 'u4_endings',
  'u5_silent_e', 'u6_teams', 'u7_r_vowels', 'u8_more_vowels', 'u9_longer'
];
// Progress files ("save a copy of your progress") carry this tag and format number.
const EXPORT_APP = 'words';
const EXPORT_FORMAT = 1;

const sharedFields = new Map([
  [PROGRESS_KEY, 'userProgress'], [RESPONSES_KEY, 'responses'], [REVIEW_KEY, 'reviewDeck'],
  [SETTINGS_KEY, 'difficultySettings'], [HINTS_KEY, 'hints'], [UNLOCK_KEY, 'unlockAll']
]);

function emptyProgress() {
  return {
    points: 0,
    streak: 0,
    lastActiveDate: null,
    techniques: {},
    scores: {},
    placementUnit: 0
  };
}

function techniqueProgress(progress, id) {
  if (!progress.techniques[id]) progress.techniques[id] = { mastered: false, subSkills: {} };
  return progress.techniques[id];
}

export class StateManager {
  constructor(onSaveError = () => {}) {
    this.onSaveError = onSaveError;
    this.pendingChanges = new Map();
    this.writing = null;
    this.userProgress = emptyProgress();
    this.currentTechniqueId = null;
    this.activitySession = {};
    this.sessionStartTime = null;
    this.migratedFromV1 = false;

    this.difficultySettings = { questionsPerSession: 10, passingScore: 0.8, autoAdvance: false };
    // Opens every unit (navigation only), e.g. after moving to a new device.
    this.unlockAll = false;

    this.responses = [];
    this.reviewDeck = {};
    this.hints = {};

    this.ready = this.openStore();
  }

  loadLegacyRecords() {
    this.loadProgress();
    this.loadDifficultySettings();
    this.loadUnlockAll();
    this.responses = this._loadJson(RESPONSES_KEY, []);
    this.reviewDeck = this._loadJson(REVIEW_KEY, {});
    this.hints = this._loadJson(HINTS_KEY, {});
  }

  // On the first open, seed the database with the existing browser records.
  // A single IndexedDB read/write transaction then owns each read-modify-write,
  // including when two Safari tabs finish lessons at the same time.
  async openStore() {
    try {
      this.db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('words-progress', 1);
        request.onupgradeneeded = () => {
          this.loadLegacyRecords();
          const records = request.result.createObjectStore('records');
          for (const [key, field] of sharedFields) records.put(this[field], key);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('Progress storage is blocked'));
      });
      await this.refreshRecords();
      const refresh = () => this.refreshRecords().catch(() => this.onSaveError());
      window.addEventListener('storage', event => {
        if (event.key === 'words-progress-changed' && !document.hidden) refresh();
      });
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) refresh();
      });
    } catch {
      this.loadLegacyRecords();
      this.onSaveError();
    }
    this._updateStreak();
  }

  _loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch { return fallback; }
  }

  // A small notification lets other open tabs refresh. The database holds the data.
  notifyTabs() {
    try { localStorage.setItem('words-progress-changed', String(Math.random())); } catch {}
  }

  transaction(mode, work) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('records', mode);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      try {
        work(tx.objectStore('records'));
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  }

  async refreshRecords() {
    await this.transaction('readonly', records => {
      for (const [key, field] of sharedFields) {
        const read = records.get(key);
        read.onsuccess = () => {
          this[field] = this.applyChanges(read.result, this.pendingChanges.get(key));
        };
      }
    });
    this.onExternalChange?.();
  }

  applyChanges(value, changes = []) {
    for (const change of changes) {
      const replacement = change(value);
      if (replacement !== undefined) value = replacement;
    }
    return value;
  }

  change(key, apply) {
    const field = sharedFields.get(key);
    this[field] = this.applyChanges(this[field], [apply]);
    if (!this.db) return;
    if (!this.pendingChanges.has(key)) this.pendingChanges.set(key, []);
    this.pendingChanges.get(key).push(apply);
    if (!this.writing) this.flushChanges();
  }

  // Keep edits made on screen while a transaction was in flight.
  acceptWrites(committed) {
    for (const [key, { count, value }] of committed) {
      const remaining = this.pendingChanges.get(key) || [];
      remaining.splice(0, count);
      this[sharedFields.get(key)] = this.applyChanges(value, remaining);
      if (!remaining.length) this.pendingChanges.delete(key);
    }
  }

  flushChanges() {
    const committed = new Map();
    this.writing = this.transaction('readwrite', records => {
      for (const [key, changes] of this.pendingChanges) {
        const batch = changes.slice();
        const read = records.get(key);
        read.onsuccess = () => {
          const value = this.applyChanges(read.result, batch);
          records.put(value, key);
          committed.set(key, { count: batch.length, value });
        };
      }
    }).then(() => {
      this.acceptWrites(committed);
      this.writing = null;
      this.notifyTabs();
      if (this.pendingChanges.size) this.flushChanges();
    }, () => {
      this.writing = null;
      this.onSaveError();
    });
  }

  loadProgress() {
    try {
      const raw = localStorage.getItem(PROGRESS_KEY);
      if (raw) {
        this.userProgress = { ...this.userProgress, ...JSON.parse(raw) };
      } else {
        // The course was restructured: keep points and streak from the old version, not unit progress.
        const old = localStorage.getItem(OLD_PROGRESS_KEY);
        if (old) {
          const o = JSON.parse(old);
          this.userProgress.points = o.points || 0;
          this.userProgress.streak = o.streak || 0;
          this.userProgress.lastActiveDate = o.lastActiveDate || null;
          this.migratedFromV1 = true;
        }
      }
    } catch {}
  }

  // Nothing done yet: the start screen shows "start".
  isNewLearner() {
    const p = this.userProgress;
    const anyStep = Object.values(p.techniques || {}).some(t => Object.values(t.subSkills || {}).some(s => s.length));
    return !p.started && !p.placementDone && !anyStep && !this.migratedFromV1;
  }

  markStarted() {
    if (this.userProgress.started) return;
    this.change(PROGRESS_KEY, progress => { progress.started = true; });
  }

  setLastLesson(techId, subId) {
    this.change(PROGRESS_KEY, progress => { progress.lastLesson = { tech: techId, sub: subId }; });
  }

  loadDifficultySettings() {
    this.difficultySettings = { ...this.difficultySettings, ...this._loadJson(SETTINGS_KEY, {}) };
  }

  setDifficulty(name, value) {
    this.change(SETTINGS_KEY, settings => { settings[name] = value; });
  }

  loadUnlockAll() {
    try {
      const saved = localStorage.getItem(UNLOCK_KEY);
      this.unlockAll = saved ? JSON.parse(saved) : false;
    } catch {}
  }
  setUnlockAll(value) { this.change(UNLOCK_KEY, () => !!value); }
  toggleUnlockAll() { this.setUnlockAll(!this.unlockAll); }

  // Small "show this hint the first few times" counters.
  hintCount(name) { return this.hints[name] || 0; }
  bumpHint(name) {
    this.change(HINTS_KEY, hints => { hints[name] = (hints[name] || 0) + 1; });
  }

  // ------------ streak ------------
  _todayKey() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth()+1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  _updateStreak() {
    const today = this._todayKey();
    if (this.userProgress.lastActiveDate !== today) {
      // if yesterday, continue streak; else reset to 1
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const yKey = `${yesterday.getFullYear()}-${String(yesterday.getMonth()+1).padStart(2,'0')}-${String(yesterday.getDate()).padStart(2,'0')}`;
      this.change(PROGRESS_KEY, progress => {
        if (progress.lastActiveDate === today) return;
        progress.streak = progress.lastActiveDate === yKey ? (progress.streak || 0) + 1 : 1;
        progress.lastActiveDate = today;
      });
    }
  }

  // ------------ techniques & steps ------------
  getTechniqueProgress(techId) {
    return techniqueProgress(this.userProgress, techId);
  }

  isStepComplete(techId, subSkillId, step) {
    return (this.getTechniqueProgress(techId).subSkills[subSkillId] || []).includes(step);
  }

  markStepComplete(techId, subSkillId, step) {
    this.change(PROGRESS_KEY, progress => {
      const skills = techniqueProgress(progress, techId).subSkills;
      if (!skills[subSkillId]) skills[subSkillId] = [];
      const steps = skills[subSkillId];
      if (!steps.includes(step)) steps.push(step);
    });
    return this.getTechniqueProgress(techId);
  }

  // Keeps the latest drill score and the best quiz score (0–1, first attempts only).
  recordScore(subSkillId, step, score) {
    this.change(PROGRESS_KEY, progress => {
      if (!progress.scores[subSkillId]) progress.scores[subSkillId] = {};
      const scores = progress.scores[subSkillId];
      scores[step] = step === 'quiz' ? Math.max(scores.quiz || 0, score) : score;
    });
  }

  getScore(subSkillId, step) {
    return this.userProgress.scores[subSkillId]?.[step];
  }

  markTechniqueMastered(techId) {
    this.change(PROGRESS_KEY, progress => { techniqueProgress(progress, techId).mastered = true; });
  }

  placementIndex(techniques) {
    const placement = this.userProgress.placementUnit || 0;
    if (!placement) return 0;
    const index = techniques.findIndex(t => PLACEMENT_ORDER.indexOf(t.id) >= placement);
    return index < 0 ? techniques.length : index;
  }

  isTechniqueMastered(tech) {
    return tech.subSkills.every(sub => this.isStepComplete(tech.id, sub.id, 'quiz'));
  }

  isTechniqueUnlocked(techniqueIndex, techniques) {
    if (this.unlockAll || techniqueIndex === 0 || techniqueIndex <= this.placementIndex(techniques)) return true;
    const tech = techniques[techniqueIndex];
    const previous = techniques[techniqueIndex - 1];
    // Honour access earned before a unit was split or its predecessor was removed.
    const oldPrevious = PLACEMENT_ORDER[PLACEMENT_ORDER.indexOf(tech.id) - 1];
    const saved = this.userProgress.techniques;
    return !!(saved[tech.id]?.mastered || saved[oldPrevious]?.mastered ||
      saved[previous.id]?.mastered || this.isTechniqueMastered(previous));
  }

  // Units the learner can test out of: opened by "unlock all", or before the unit an earlier placement check suggested.
  isUnitFree(techniqueIndex, techniques) {
    return this.unlockAll || techniqueIndex < this.placementIndex(techniques);
  }

  // Learn is always open; practice after Learn, the test after practice (any step in a free unit).
  isStepAvailable(techniqueIndex, techniques, subSkillId, step) {
    if (!this.isTechniqueUnlocked(techniqueIndex, techniques)) return false;
    if (step === 'learn' || this.isUnitFree(techniqueIndex, techniques)) return true;
    const techId = techniques[techniqueIndex].id;
    return this.isStepComplete(techId, subSkillId, step === 'drill' ? 'learn' : 'drill');
  }

  // First step of a lesson that is not done yet (undefined when the lesson is complete).
  firstOpenStep(techId, subSkillId) {
    return STEPS.find(step => !this.isStepComplete(techId, subSkillId, step));
  }

  // The step to suggest next: the rest of the last lesson, then the rest of its unit,
  // then the open units after it, then anything left before it. null when everything is done.
  nextStep(techniques) {
    const found = (index, sub) => {
      const tech = techniques[index];
      const step = this.firstOpenStep(tech.id, sub.id);
      return step ? { tech, sub, step, index } : null;
    };
    const inUnit = index => {
      for (const sub of techniques[index].subSkills) {
        const hit = found(index, sub);
        if (hit) return hit;
      }
      return null;
    };
    let start = Math.min(this.placementIndex(techniques), techniques.length - 1);
    const last = this.userProgress.lastLesson;
    const lastIndex = last ? techniques.findIndex(t => t.id === last.tech) : -1;
    if (lastIndex !== -1) {
      const sub = techniques[lastIndex].subSkills.find(s => s.id === last.sub);
      const hit = sub && this.isTechniqueUnlocked(lastIndex, techniques) && found(lastIndex, sub);
      if (hit) return hit;
      start = lastIndex;
    }
    for (let i = start; i < techniques.length; i++) {
      if (!this.isTechniqueUnlocked(i, techniques)) break;
      const hit = inUnit(i);
      if (hit) return hit;
    }
    for (let i = 0; i < start; i++) {
      if (!this.isTechniqueUnlocked(i, techniques)) break;
      const hit = inUnit(i);
      if (hit) return hit;
    }
    return null;
  }

  // Words from every lesson whose test has been passed (targets, built words and heart words).
  countWordsLearned(techniques) {
    const words = new Set();
    techniques.forEach(tech => tech.subSkills.forEach(sub => {
      if (!this.isStepComplete(tech.id, sub.id, 'quiz')) return;
      (sub.heartWords || []).forEach(w => words.add(w.toLowerCase()));
      [...sub.drill.questions, ...sub.quiz.questions].forEach(q => {
        const w = ['say', 'sort', 'build'].includes(q.type) ? q.word : (q.type === 'sentence' || q.type === 'odd' ? null : q.answer);
        if (w) words.add(String(w).toLowerCase());
      });
    }));
    return words.size;
  }

  // ------------ responses (first attempts) ------------
  logResponse(entry) {
    const response = { t: Date.now(), ...entry };
    this.change(RESPONSES_KEY, responses => {
      responses.push(response);
      if (responses.length > MAX_RESPONSES) responses.splice(0, responses.length - MAX_RESPONSES);
    });
  }

  // ------------ spaced review ------------
  addToReview(keys, { dueNow = false } = {}) {
    const now = Date.now();
    this.change(REVIEW_KEY, deck => {
      for (const key of keys) {
        if (dueNow) deck[key] = { box: 0, due: now };
        else if (!deck[key]) deck[key] = { box: 0, due: now + REVIEW_INTERVALS[0] * DAY };
      }
    });
  }

  updateReview(key, correct) {
    const now = Date.now();
    this.change(REVIEW_KEY, deck => {
      const item = deck[key];
      if (!item) return;
      item.box = correct ? Math.min(item.box + 1, REVIEW_INTERVALS.length - 1) : 0;
      item.due = now + REVIEW_INTERVALS[item.box] * DAY;
    });
  }

  getDueReviewQuestions(questions, limit = Infinity) {
    const now = Date.now();
    return Object.entries(this.reviewDeck)
      .filter(([key, item]) => item.due <= now && questions.has(key))
      .sort((a, b) => a[1].due - b[1].due)
      .slice(0, limit)
      .map(([key]) => questions.get(key));
  }

  // ------------ session ------------
  startSession() {
    this.sessionStartTime = Date.now();
    this._updateStreak();
  }

  // ------------ moving progress to another device ------------
  exportData() {
    let theme = null;
    try { theme = localStorage.getItem(THEME_KEY); } catch {}
    return {
      app: EXPORT_APP,
      format: EXPORT_FORMAT,
      exported: new Date().toISOString(),
      progress: this.userProgress,
      review: this.reviewDeck,
      responses: this.responses,
      settings: this.difficultySettings,
      unlockAll: this.unlockAll,
      theme
    };
  }

  // Replaces the saved progress with a file made by exportData(). Returns false if the file is not one.
  async importData(data) {
    if (data?.app !== EXPORT_APP || !data.progress?.techniques || typeof data.progress.techniques !== 'object') return false;
    await this.ready;
    if (!this.db) throw new Error('Progress storage unavailable');
    while (this.writing) await this.writing;
    const entries = [
      [PROGRESS_KEY, { ...emptyProgress(), ...data.progress }],
      [REVIEW_KEY, data.review && typeof data.review === 'object' ? data.review : {}],
      [RESPONSES_KEY, Array.isArray(data.responses) ? data.responses.slice(-MAX_RESPONSES) : []],
      [UNLOCK_KEY, !!data.unlockAll]
    ];
    if (data.settings && typeof data.settings === 'object') entries.push([SETTINGS_KEY, { ...this.difficultySettings, ...data.settings }]);
    const committed = new Map();
    this.writing = this.transaction('readwrite', records => {
      for (const [key, value] of entries) {
        committed.set(key, { count: this.pendingChanges.get(key)?.length || 0, value });
        records.put(value, key);
      }
    });
    try {
      await this.writing;
      this.acceptWrites(committed);
    } finally {
      this.writing = null;
      if (this.pendingChanges.size) this.flushChanges();
    }
    this.notifyTabs();
    try { if (typeof data.theme === 'string') localStorage.setItem(THEME_KEY, data.theme); } catch {}
    return true;
  }
}
