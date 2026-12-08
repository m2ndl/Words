# Student walkthrough of the Arabic reading course

8 December 2026

## Fixes in curriculum 3.1.0

Audio exercises wait for the recording or device voice to finish before accepting an answer. If playback fails, the student can replay the word or defer it. Returning to deferred questions keeps the answers already given. Failed quizzes now open a review of the lesson’s missed questions.

Quizzes assess the sound or spelling of unfamiliar words. Short quizzes have five items, so four correct answers meet the default pass mark. The opening examples now expose both sounds in `book` and `moon` and the other spelling contrasts identified below. The endings lessons explain how to use the last sound of the base word to choose the pronunciation.

A corrected repeat in practice keeps its own record. A student who initially answered five of six questions correctly sees 83% first-attempt accuracy. Older practice records lack a retry marker and are excluded from this statistic. Saved lesson progress and previous quiz results carry forward.

Daily review shows the batch size and the actual number due. With 196 questions due, completing ten leaves 186 on both the result and home screens. The course map shows all six units with their lock states. Opening the menu with a keyboard focuses its first action, including with reduced motion enabled.

The updated mobile Chromium walkthrough completed all 29 lessons and exercised all 403 distinct questions. It covered an incorrect answer, a failed quiz, a retry, and returning to the completed course after reload. Separate checks covered audio failure and recovery, the device voice fallback, importing an older progress file, and playing a cached recording offline. Physical iPhone Safari remains unverified.

## Original walkthrough of curriculum 3.0.0

A fresh student profile completed all six units and 29 lessons through the normal lesson buttons. The automated walkthrough answered all 395 distinct practice and quiz questions. It deliberately made mistakes, repeated questions, failed a quiz, retried it, and continued through the last unit. The walkthrough tested the learning flow and scoring. Measuring how easily students hear the contrasts requires a listening test with learners.

### Findings from the original walkthrough

1. **A silent question still counts against the student.** In the first listening exercise, I simulated an unavailable recording and an unavailable device speech voice. I tapped replay. No word played, the screen still said «استمع، ثم اختر الكلمة التي سمعتها», and all three answers remained active. Choosing `bet` produced an error for missing `bit`. Tell the student when playback fails, offer replay, and let them continue without a score for an unheard question.

2. **Translation can block a student who reads the spelling correctly.** The four-question `ph` quiz asks for the Arabic meanings of both `pharmacy` and `elephant`. Neither word appears in the preceding lessons or in this lesson’s explanation and practice. Across the course, 31 of the 51 translation questions in quizzes use a target word absent from earlier course material along the standard path. Unfamiliar words make good decoding questions. Ask students to match the printed word to a recording or identify the sound, and give the meaning in the feedback. If vocabulary is the learning objective, introduce its meaning before grading it.

3. **The first examples can hide half the lesson.** The opening audio buttons for the two sounds of `oo` are `moon`, `food`, `room`, and `soon`. The `book` sound appears inside «الشرح كاملاً». The `ck / ng / nk` lesson opens with `back`, `neck`, `sick`, and `duck`. The `ai / ay / oa / ow` lesson initially shows only the A sound. Give each contrast at least one visible, playable example. The opening `bit / bet` lesson already shows how to do this.

4. **The endings quiz asks for a rule the lesson leaves implicit.** Students hear `cats` and `bags`, then must choose س or ز for new words such as `desks` and `pens`. The explanation says both sounds occur. It never tells the student how to choose between them. Demonstrate how the final sound of the base word governs the ending. The same gap appears with ت and د in regular past-tense verbs.

### Scores and returning students

- **A four-question quiz requires perfection.** On the `wh` quiz I received «3 من 4 ✓ — تحتاج 4 للنجاح». Eight lessons have four-question quizzes under the default 80% pass mark. Five items would allow one mistake while preserving the stated threshold. This matters particularly when half the `ph` quiz asks about unfamiliar vocabulary.
- **The practice result and dashboard disagree.** I answered five of six first attempts correctly, then corrected the missed item when it reappeared. The result showed 5/6. «أجبت صحيحاً من أول محاولة» on the dashboard showed 86% (6/7). Count the repeated item separately from the first-attempt statistic.
- **The daily review count and its ending are misleading.** After advancing the test clock one day, 196 saved questions were due. Home showed 99. After a ten-question session, «أنهيت المراجعة» appeared, home still showed 99, and the exported progress file confirmed 186 were still due. Show the session size and remaining total separately. In a separate fresh profile, failing the first quiz also left daily review empty. Offering the missed questions directly from the result would give that student somewhere useful to go.
- **The course map hides advanced units.** Opening «كل الوحدات» in a fresh profile showed only units one and two. The later vowel and spelling units became visible through progression. Showing all six titles with their lock states would let an experienced student see what the course offers.
- **Opening the menu by keyboard can lose focus.** In desktop Chromium with reduced motion, pressing Enter on «القائمة» opened the drawer and left focus on the document body. The next Tab landed on the drawer’s close button. Move focus to a visible menu control when the drawer opens.

### What worked

Both `bit` and `bet` started distinct recorded clips. Practice brought back a missed item. Quiz retry, unit unlocking, the unit skip test, course completion after reload, and exporting and restoring progress to a fresh profile all worked. A previously downloaded `bit` recording played after reloading offline.

The full question walkthrough used Chromium at a 375-pixel phone width. All 395 question screens fit horizontally. At 320 pixels, 390 pixels, and in phone landscape, the sampled lesson kept its action button on screen. The home page also fit at tablet and desktop widths. Physical iPhone Safari, VoiceOver, and speaker intelligibility on actual hardware remain unverified.
