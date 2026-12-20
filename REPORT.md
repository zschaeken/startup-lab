# Project report

Running log of every change, newest first. One entry per commit or work session.

Format:
```
## YYYY-MM-DD: title
- What: ...
- Why: ...
- Files: ...
- Next: ...
```

---

## 2026-12-20: AI on the phone deployed and checked live, and files for search engines
- What: after Zjef's "continue and finish": `npx wrangler@4 d1 execute onefold-gsm --remote --file=worker/schema.sql` (only table `ai_days` was new, the two columns in `pairs` existed since step 1) and `npx wrangler@4 deploy`. The Worker now has the binding `AI`. The known cron error 10063 again.
- Seen live: service worker `onefold-gsm-10`, the privacy line about "AI gebruiken" on the page. A throw-away pairing of random bytes asked the real model four made-up sentences and ran the answers through the phone's own code: "ik moet vrijdag om half vier naar de tandarts" gives add, Friday, 15:30; "zet de training van morgen een uur later" gives move, tomorrow, 60 minutes; "hoe is het weer morgen" gives unknown; "can we push the coffee on thursday to 3pm" gave no usable answer this time (the safe miss; in the measurement it passed). 420 to 540 ms per sentence. Without a token the path answers 401. After unpairing the server holds only Zjef's own pairing; `ai_days` counts 4.
- Bing: Zjef reported that the site does not load on Bing. Found: the site answers 200 to a browser and to Bingbot, robots.txt (Cloudflare's own, comments only) blocks nothing. Missing were a sitemap, a canonical address and any link from another site, and the site was never submitted to Bing. Added `site/robots.txt`, `site/sitemap.xml`, and a canonical link plus `og:url` in `site/index.html`. Not deployed yet. Not verified: what Bing has in its index (its result page gave unrelated results in the tool browser).
- Not checked: Zjef's real phone.
- Files: `site/robots.txt`, `site/sitemap.xml` (new), `site/index.html`, `CLAUDE.md`, `REPORT.md`.
- Next: deploy the three site files with Zjef's yes. Zjef adds the site in Bing Webmaster Tools and submits the sitemap.

---

## 2026-12-17: Phone step 3, part 2: AI as an opt-in, built and measured (not deployed)
- What: on the phone a switch "AI gebruiken" (Instellingen, off by default, kept on the phone). With it on, a sentence the rules do not understand gets a button "Vraag het AI-model", and the sheet gets "Niet wat je bedoelt? Vraag het AI-model". One tap sends only that sentence to `POST /api/gsm/ai`. The Worker asks a small model of Workers AI (binding `AI`, no key), checks the answer and returns it. The phone checks it again, computes the date and the hour itself, finds the block in its own copy and shows the normal sheet with "Begrepen door het AI-model. Kijk het goed na.". Nothing goes to the PC without the tap on that sheet. Limits in D1: 20 sentences per phone per day, 300 per day in total, then "AI is op voor vandaag" and the rules keep working. The Worker stores and logs nothing of the sentence. No Rust change and no new PC build needed.
- Design that came out of the measuring: the model does not calculate. First it returned dates (wrong too often: "overmorgen" became the wrong day), then day words with hours as "15:30" ("half vier" became 16:30). Now it only points at the words of the sentence that say the name, the day and the hour, and the phone computes both (`dayOf` in `lib/phone/ai.ts`, new `lib/phone/hours.ts` for "half vier", "kwart over negen", "8pm", "10 in the morning", "van twee tot half vier"). Anything the model points at that is not in the sentence is refused (a typo may be corrected). So only the sentence leaves the phone, not the date.
- Why: plan `docs/product/phone-plan.md`, point 4.4, after Zjef's "begin".
- Measured with `scripts/eval-ai.mjs` (local Worker through `npx wrangler@3 dev`, made-up sentences that the rules misread, in `scripts/ai-sentences.json`). "Wrong" means a sheet with something wrong on it, "none" means the phone says it does not understand (the safe miss).
  - First design (the model returns dates), 35 practice sentences: granite-4.0-h-micro 49%, llama-3.2-3b 69%, llama-3.1-8b-fp8-fast 86%. llama-3.2-1b, qwen3-30b and llama-3.1-8b-awq are retired at Cloudflare (error 5028). glm-4.7-flash and gemma-4 think first and gave no answer within 220 tokens, for 15 to 20 Neurons and 6 to 8 s per sentence.
  - Second design (day words, hours from the model), 53 practice commands: 8B 91% (1 wrong), 3B 72% (7 wrong), granite 64% (13 wrong). Test list 1 (18 commands, run once): 8B 72%, 3B 83%, granite 56%. Test list 2 (run once): granite 83% (2 wrong), 8B 78% (3 wrong, all Dutch hour words), 3B 72% (4 wrong).
  - Final design (the model points, the phone computes), practice 71 commands and 7 "do nothing": 8B 64 of 71 (90%), 1 wrong, 6 none, 7 of 7 nothing. Test list 3 (20 fresh sentences, run once): **8B 15 of 18 (83%), 1 wrong, 2 none**; 3B 13 of 18 (72%), 2 wrong; granite 11 of 18 (61%), 2 wrong, one timeout. "Do nothing" 2 of 2 for all three.
  - Cost of the chosen model `@cf/meta/llama-3.1-8b-instruct-fp8-fast`: 1.108 tokens in and 39 out per sentence, 5,9 Neurons, about 0,5 s. The cap of 300 sentences is at most about 1.770 of the 10.000 free Neurons a day. The measuring today used about 6.600 to 7.000 Neurons (counted by the script from the tokens, not read at Cloudflare). Nothing was paid.
- To be honest about the numbers: the bar (80% of the commands on the test list, all "do nothing" sentences right) was my own choice. With 18 commands one sentence is 5,5 points, so 78% and 83% are one sentence apart. I wrote the sentences myself, knowing the code. Each test list was run once and then moved to practice; the very first trial of granite ran on test list 1 before that list was run properly. After test list 3 three small things were added that the list showed (a joining word such as "with" in a new title is allowed, an hour left in the day field is split off, the direction of "later" and "vroeger" comes from the sentence): they are tested with unit tests and not counted in the 83%.
- Checks: `npm test` 110 app tests and 16 Worker tests pass (new: the hour reader, `dayOf`, words must come from the sentence, the AI path with a fake model: only the sentence is passed on, nothing stored, limits per phone and in total, model errors, Worker and phone agree on valid answers). `npm run check` 0 errors. `npm run check:phone` 22 steps (new: with AI off there is no button and zero calls, switching on sends nothing, a sentence goes only after a tap as `{ zin }`, a change through AI, unknown and the daily maximum without the input card moving). `npm run check:demo` passes.
- Not checked: the real model behind the deployed Worker (the measurement ran through a local Worker against the same model), a real phone, real sentences of users.
- Files: `worker/ai.js` (new), `worker/gsm.js`, `worker/schema.sql` (table `ai_days`), `worker/test.mjs`, `worker/eval-dev.js` and `worker/eval.wrangler.jsonc` (new, local measuring only), `wrangler.jsonc` (binding `AI`), `src/app/src/lib/phone/ai.ts` and `hours.ts` (new), `lib/phone/change.ts` (`findChange`, a shift), `lib/quickadd.ts` (`quickFromParts`), `src/app/src/phone/` (`App`, `Compose`, `Confirm`, `Settings`, `api.ts`, `store.ts`, `public/sw.js` to `onefold-gsm-10`), `site/gsm/` (rebuilt), `site/index.html` (privacy line), `src/app/scripts/eval-ai.mjs` and `ai-sentences.json` (new), `test-grid.mjs`, `check-phone.mjs`, `docs/product/phone-plan.md`, `CLAUDE.md`, `REPORT.md`.
- Next: with Zjef's yes, add table `ai_days` to the real D1 and deploy, then one live AI call and the usual live check. Then Zjef tries it on his phone.

---

## 2026-12-17: New build installed (step 3 on the PC) and step 3 tried for real, live
- What: `npm run tauri build` after Zjef's yes (5 min 47 s, exe 6,38 MB, setup 2,51 MB, still version 0.2.1: a local build of branch `feat/ideas-1-2` at `ef31392`, no release), then `scripts\install-local.cmd` through `explorer.exe` after his yes. The log has no "LET OP", the installed program has the size and time of the build (13:11), the app started. His database goes to schema version 15 at that start; the copy from before is in `Documents\Onefold-backup`.
- Live end to end with `scripts/check-live.mjs`, now with real changes (test copy of the installed build with the test database, the live Worker, a headless Edge as the phone), 17 steps pass: pair, add "Onefoldtest", "verplaats Onefoldtest naar 18u" (sheet, one tap, on the PC after 55 s, the bar's "Ongedaan maken" puts the hour back through `phone_undo`), the phone gets the copy with the old hour again, "verwijder Onefoldtest morgen" (in the prullenbak on the PC, the phone says so), "Ongedaan maken" in the phone's list brings it back on the same hour, delete once more to clean up, a question, unpair.
- After the test: the test copy is stopped (Zjef's own app keeps running), the server holds only Zjef's own pairing of 2026-12-15 and 0 commands.
- Said wrong earlier and corrected to Zjef: the new build cannot be tried before installing, because starting `src\target\release\hub-app.exe` re-registers the task "Onefold bijwerken".
- Not checked: Zjef's real iPhone with his real agenda, a lesson from a linked agenda ("gaat niet door") in the real app (covered by the Rust tests and `check:phone`).
- Files: `src/app/scripts/check-live.mjs`, `CLAUDE.md`, `REPORT.md`.
- Next: Zjef tries it on his phone. Then part 2 (AI as an opt-in), which needs his choices first.

---

## 2026-12-17: Deployed: phone app with step 3, the home screen icon, the new page and the headers
- What: `npx wrangler@4 deploy` after Zjef's yes (commit `f97a6df`). The known cron error 10063 again, the rest went through.
- Seen live: service worker `onefold-gsm-9`, `/gsm/apple-touch-icon.png` and `/gsm/icon-maskable-512.png` answer 200, the Content-Security-Policy and the other headers are on `/gsm/` and on the page, the page has the card "Ook op je gsm".
- Live end to end with `scripts/check-live.mjs` (test copy of the installed 0.2.1 with the test database, the live Worker, a headless Edge as the phone): 11 steps pass. Pair, the copy arrives in 3 s, the test activity shows on the PC after 14 s and is undone, the phone shows "Staat in je agenda", a question is answered, unpair. New step in that script: "verwijder Onefoldtest morgen" on the phone. With the old PC the phone says "Werk Onefold op je pc bij ...", as meant. With a newer PC the step expects the sheet "Verwijderen?" and closes it without a tap.
- After the test the server holds 1 pairing and 1 copy, made on 2026-12-15: that is Zjef's own phone, not the test (0 commands waiting). The test copy of the app is stopped.
- Not done: no new PC build. Changing from the phone only works after a build and install of the new version (schema version 15). An iPhone keeps the old icon until Onefold is removed from the home screen, added again and paired again.
- Files: `src/app/scripts/check-live.mjs`, `CLAUDE.md`, `REPORT.md`.
- Next: Zjef's yes for the PC build (heavy) and install, then part 2 (AI).

---

## 2026-12-17: Phone step 3, part 1: move, delete and "gaat niet door" from the phone, with undo on both sides
- What (phone): a sentence that changes something ("verplaats training naar donderdag 20u", "move the movie to 18h", "cancel friday training", "verwijder tandarts morgen") is looked up in the phone's own copy of the agenda. One block fits: a sheet says what will happen ("Verplaatsen?" with Van and Naar, "Verwijderen?", "Gaat niet door?") and one tap sends it. More blocks fit: a list "Welke bedoel je?". The list "Vanaf je gsm" has "Ongedaan maken" on every entry the PC carried out. Nothing leaves the phone without a tap.
- What (PC): the PC checks every command again and only acts when the block is still what the phone saw (same key, same day, same start hour). Otherwise nothing changes and the phone hears why ("intussen veranderd op je pc" or "staat niet meer in je agenda"). Move, delete and cancel use the same store functions as the window (`move_item`, `trash_item`, `set_cancelled`). How to undo is kept per command (schema version 15, column `phone_commands.undo`), and a command can be undone once: by the phone (command kind `undo`) or by the bar "Van je gsm: ..." in the window (new command `phone_undo`).
- Rules chosen: "cancel/annuleer/gaat niet door" on a lesson from a linked agenda strikes it through, on an own activity it goes to the prullenbak. Delete only takes this one block, never the rest of a repeat. A move needs "naar" or "to"; a bare weekday means that day in the week of the block; without a new end hour the length stays. A deadline or a whole-day block cannot be moved from the phone, and a move over midnight is refused: the phone says to do it on the PC.
- The phone only offers a change when the PC lists that kind in its copy (`kinds`). With the installed 0.2.1 the phone says "Werk Onefold op je pc bij om vanaf je gsm ...", so the phone app can go live before the PC build.
- Why: step 3 of `docs/product/phone-plan.md` (Zjef: "after we will continue with step3"). Part 2 (the AI switch) is not started: it needs choices from Zjef.
- Check: `npm test` 104 and 10 pass (8 new: the three sentences of the plan, cancel versus delete, the list to choose from, what is missing, the sheet texts, the checks of a command), `npm run check` 0 errors, `check:phone` 17 steps pass (4 new, against a fake PC that keeps state: move, choose and cancel, delete and undo, "intussen veranderd"), `check:demo` 44 steps pass (1 new: `&phone=change`, a move arrives and the bar puts it back). The Rust (6 new tests in `phone.rs`, 1 in `store.rs`) was not compiled on the laptop but in the GitHub workflow "Mac build" (run 50043450464 on commit `f7f526b`): `cargo test -p hub-core` 256 passed and 0 failed, clippy clean, the app with `phone_undo` builds. The optional test with real sites (logos of links) failed there, as it may: it is not part of this change.
- Not live: no deploy and no new PC build yet (both need Zjef's yes). Service worker `onefold-gsm-9`.
- Files: `src/app/src/lib/phone/change.ts` (new), `lib/phone/command.ts`, `lib/phone/answer.ts`, `lib/quickadd.ts`, `lib/quickwords.ts`, `lib/types.ts`, `lib/dev/mock.ts`, `src/app/src/phone/App.svelte`, `Compose.svelte`, `Confirm.svelte`, `History.svelte`, `store.ts`, `public/sw.js`, `src/app/src/routes/+page.svelte`, `src/app/src-tauri/src/lib.rs`, `src/crates/hub-core/src/phone.rs`, `store.rs`, `scripts/test-grid.mjs`, `sentences.json`, `check-phone.mjs`, `check-demo.mjs`, `site/gsm/`, `docs/product/phone-plan.md`, `CLAUDE.md`, `REPORT.md`.
- Next: Zjef's yes for a deploy and for a PC build, then part 2 (AI).

---

## 2026-12-17: Full test round as a user, the iPhone home screen icon, and small fixes from it
- Zjef asked: test the app and the site like a user, check that things come through, improve what you find, fix the logo on an Apple home screen (wrong size), then go on with step 3.
- Tested, all pass: `npm test` (96 and 10), `npm run check` (0 errors), `check:phone` (13 steps), `check:demo` (43 steps, one new), `check-app.mjs` in a test copy of the installed 0.2.1 (Rust and WebView: activity, note, sjabloon, drags, saved after reload). Live site: every page and file 200, both downloads answer with the sizes of release v0.2.1, `/api/reis/zoek` answers, unknown and unauthorised `/api/gsm/` requests are refused.
- Live end to end (test copy of the installed app with the test database, the live Worker, a headless Edge as the phone on the real page): pair, the copy reaches the phone in 3 s, "Onefoldtest morgen 15u-16u" shows as "Van je gsm" on the PC after 52 s (the minute tick) and is in the database, undo removes it, the phone shows "Staat in je agenda", a question is answered from the copy, unpair, the phone is back on the pairing screen. That script is now `src/app/scripts/check-live.mjs`.
- Home screen icon (the bug): `icon-256.png` is a rounded tile with a see-through edge. iOS paints that edge black and cuts its own corners, so the orange tile looked too small. New `apple-touch-icon.png` (180 px) fills the whole square without own corners, made from `site/logo.svg` by `src/app/scripts/phone-icons.mjs`. Same for Android: `icon-maskable-512.png` with `"purpose": "maskable"` in the manifest (the number stays inside the safe circle of 80%). The download page got an `apple-touch-icon.png` too. Service worker `onefold-gsm-8`. An iPhone keeps the old picture: remove Onefold from the home screen, add it again and pair again to see the new one.
- Found by using it, and fixed:
  - Ctrl K: the row "Toevoegen" was cut off ("15:00 t..."), now it wraps. A question or a change ("wat heb ik morgen", "verwijder training") said "Niets gevonden.", now a line says what does work there.
  - Download page: the card "Van jou alleen" still said "geen server van ons", which is no longer true with the Openbaar vervoer card and the phone. Three new cards for what was built since 0.2: Ook op je gsm, Openbaar vervoer, Examens en blokken (nine cards, three rows).
  - Security headers for the files Cloudflare serves (`site/_headers`): `nosniff`, no framing, a referrer policy, and a Content-Security-Policy on `/gsm/` (only own files, only our own server). The phone app keeps the key of the pairing, so a script from elsewhere must not run there. `check:phone` reads the same file, serves the headers and fails on a blocked file.
- Found, not changed (Zjef decides): a quick add keeps the small first letter ("tandarts"); the PC does not answer questions in Ctrl K like the phone does; an unknown address on the site gives a bare "Niet gevonden"; no HSTS header.
- Not live yet: the icon, the page and the headers need a deploy (Zjef's yes). The Ctrl K fixes come with the next build of the app.
- Files: `src/app/scripts/phone-icons.mjs` (new), `check-live.mjs` (new), `check-phone.mjs`, `check-demo.mjs`, `src/app/src/phone/index.html`, `public/manifest.webmanifest`, `public/sw.js`, `public/apple-touch-icon.png`, `public/icon-maskable-512.png`, `src/app/src/lib/StartPage.svelte`, `site/index.html`, `site/_headers` (new), `site/apple-touch-icon.png`, `site/gsm/`, `CLAUDE.md`, `REPORT.md`.

---

## 2026-12-15: Phone questions: defects from Zjef's real test, plus a hunt with 90 sentences
- Zjef's test on his iPhone: "whats next" worked (he wants it as a quick option), "wat is mijn volgende activiteit" searched for "activiteit", and "verwijder data engineering van morgen" was offered as a new activity (he did not add it).
- Fixed:
  - Quick question chips under the input when the phone has an agenda: "Wat is het volgende?", "Morgen?", "Deze week?". A tap answers right away, nothing is sent.
  - Changing or removing (`isChange`, words in `CHANGE_WORDS`, `CHANGE_FIRST`, `CHANGE_PHRASES`): never an activity and never a question. The phone says it cannot change things yet (step 3) and to do it on the PC. Ctrl K on the PC also stops offering it (with the next build).
  - Generic words (activiteit, afspraak, event, ...) are no search words.
- Found with a list of 90 Dutch and English sentences against a made-up agenda, and fixed: "bij" and "how many hours" broke the search ("Je werkt niet"); "any deadlines this week", "deadlines deze week", "vrij zaterdag", "mijn planning", "agenda morgen", "morgen" alone and "volgende les" were not seen as questions; "gaat X morgen door" was an activity (now yes or no, without the deadline of that course); "vanavond", "vanmiddag", "vanochtend", "morgenavond" and "this afternoon" now show only that part of the day (and also work when adding: "tandarts vanmiddag 15u"); "de komende dagen" is 7 days; "ingediend" points to deadlines; "what's happening now" shows what is on now. New answers: "wat heb ik nu" (what is on, or what comes next), "nog" (only what is still coming), "hoe laat begin ik morgen" and "wanneer ben ik klaar", "wanneer ben ik vrij" (free days in two weeks). Titles say "Volgende les", "Volgend examen" instead of "Volgende: lessen".
- Check: `npm test` 96 and 10 pass (24 real-life sentences with their exact answer, change versus add), `npm run check` 0 errors, `check:phone` 13 steps pass (quick chips, "verwijder" gives the message and no sheet). Service worker `onefold-gsm-7`.
- Deployed after Zjef's yes: live service worker `onefold-gsm-7`, the new texts seen in the live script (the known cron error 10063 again). The Ctrl K part is in the code, not in the installed 0.2.1.
- Files: `src/app/src/lib/quickadd.ts`, `quickwords.ts`, `lib/phone/answer.ts`, `src/app/src/phone/Compose.svelte`, `public/sw.js`, `scripts/test-grid.mjs`, `scripts/check-phone.mjs`, `site/gsm/`, `CLAUDE.md`, `REPORT.md`.

---

## 2026-12-15: Release v0.2.1 published, installed and the phone app deployed (Zjef: "Yes, all of it")
- Phone app deployed: live service worker `onefold-gsm-6` (the known cron error 10063 again, the rest went through).
- Mac build of `main` 4098a7d (run 49511839496): tests, clippy and the dmg pass. Windows build here: exe 6.360.064 bytes, setup 2.505.462 bytes (2,39 MB).
- Installed with `scripts\install-local.cmd` through Explorer: log clean, product version 0.2.1, app running, task "Onefold bijwerken" points to `%LOCALAPPDATA%\Onefold\hub-app.exe`.
- GitHub release v0.2.1 "Onefold 0.2.1" from `main`, Latest, Dutch notes (questions on the phone, the copy, the overlap warning, the question fix, update the PC). Assets `Onefold-Windows-setup.exe` 2.505.462 and `Onefold-Mac.dmg` 6.210.219 bytes. `releases/latest/download/` gave the new files right away this time.
- Download page: "versie 0.2.1" in the Windows card (sizes stay 2,4 and 5,9 MB), deployed and seen live.
- Not checked: a real question on Zjef's own phone with his own agenda (the first copy with the agenda goes out at the next phone round of the installed app, within a minute while the window is open).
- Files: `site/index.html`, `CLAUDE.md`, `REPORT.md`.

---

## 2026-12-15: Version 0.2.1 (phone step 2 and the question fix), Zjef said "Yes, all of it"
- What: version 0.2.1 in `src/Cargo.toml`, `src/Cargo.lock` (hub-app, hub-core, hub-sync), `src/app/package.json`, `tauri.conf.json` and `scripts/install-local.cmd`. `main` fast-forwarded to this commit (starts the Mac build).
- Next: deploy, Windows build, install, release v0.2.1, download page.
- Files: the five version files, `REPORT.md`.

---

## 2026-12-15: Phone step 2: the phone answers questions about your agenda (Zjef said "Yes, build step 2")
- What: the PC now puts your agenda in the encrypted copy for the phone, and the phone answers questions from that copy by itself. The question never leaves the phone, not even to our server, so it also works without internet.
- PC (Rust, `hub-core/src/phone.rs`): `snapshot_core` adds `from`, `until` and `blocks`: every block and deadline from one week back to seven weeks ahead, built with `week::build_week` like the Agenda shows them (moved lessons, nothing from the trash, clean titles). Per block: key, title, date, start, end, kind, own, deadline, course, lesson type, place, off (cancelled, or done for a deadline). Never the description (notes), the link or the teacher. At most 200 kB: a fuller agenda drops the farthest weeks and `until` says how far the copy goes. The copy is still only sent when its hash changes. New test `the_copy_holds_blocks_and_deadlines_but_no_notes_teachers_or_links`.
- Phone: `lib/phone/answer.ts` (no DOM) reads the question with the same date words as adding (`questionParts` in `quickadd.ts`, with "do" in "what do I have" not read as Thursday) and new words in `quickwords.ts` (`ASK_TOPICS`, `ASK_RANGES`, `ASK_FIRST`, `ASK_STOP`). It knows a day ("morgen", "vrijdag", "14/12"), deze week, volgende week, dit weekend, deze maand, binnenkort, topics (deadlines, examens, werk with the hours added up, training, match, lessen, vrij), "het volgende", and search words ("wanneer is de verjaardag van oma" looks for "verjaardag oma"). Answer card `Answer.svelte` under the input: a title, one line with the answer, the blocks per day, and "Volgens je pc, vandaag om 14:02" (red when the copy is more than a day old). A PC older than step 2 sends no agenda: the phone then says to update Onefold on the PC. One of the two example chips is now "wat heb ik morgen?". The add sheet warns "Valt samen met Werk (13:00-17:00)." when the new block overlaps a block with hours (`clashes`), adding still works.
- `checkSnapshot` reads the agenda block by block: a broken block is dropped, the rest stays.
- Check: `npm test` 94 and 10 pass (answers against a made-up agenda, the examples from the plan, overlap), `npm run check` 0 errors, `npm run check:phone` 13 steps pass (questions answered, nothing sent, the input card does not move, the overlap warning, dark). Rust not compiled on the laptop: the Mac build on GitHub runs it (see below).
- Not built from the plan: `lib/intent.ts` (the question check already lives in `quickadd.ts`, so no second file). Not done yet: deploy of the phone app, the heavy build, install and a release: each needs Zjef's yes.
- Files: `src/crates/hub-core/src/phone.rs`, `src/app/src/lib/phone/answer.ts` (new), `command.ts`, `lib/quickadd.ts`, `lib/quickwords.ts`, `src/app/src/phone/Answer.svelte` (new), `Compose.svelte`, `Confirm.svelte`, `App.svelte`, `public/sw.js` (`onefold-gsm-6`), `scripts/test-grid.mjs`, `scripts/check-phone.mjs`, `site/gsm/`, `docs/product/phone-plan.md`, `CLAUDE.md`, `REPORT.md`.

---

## 2026-12-15: A question on the phone no longer becomes an activity (bug from Zjef)
- Bug: Zjef asked on the phone "wat heb ik morgen te doen". The phone has no answers yet (that is step 2 of the phone plan), and the parser read every sentence as something to add: here an activity "wat heb ik te doen" for tomorrow, all day. That activity reached his agenda.
- Fix: `isQuestion` in `lib/quickadd.ts`, with its words in `lib/quickwords.ts` (Dutch and English). A sentence is a question when it ends on "?", starts with a question word (wanneer, waar, wie, hoeveel, hoe, welke, what, when, where...), starts with "wat" plus a verb ("wat heb", "wat staat", but "wat drinken met Lisa" stays an activity), starts with a pair like "do I", "am I", "is there", or has "ik", "je" or "we" as its second word after a verb ("heb ik", "werk ik"; "zaterdag werk ik 9-17" stays an activity because a day comes first). `parseQuickAdd` gives null for a question, so neither the phone nor Ctrl K on the PC offer it as an activity. The phone shows a calm line: "Vragen over je agenda kan ik nog niet beantwoorden. Hier zet je iets in je agenda, bv. ..." and opens no sheet.
- Check: 13 questions and 2 "wat" activities in `scripts/sentences.json` (`npm test` 86 and 10 pass), a new step in `npm run check:phone` (three questions, no sheet, nothing sent; 13 steps pass), `npm run check` 0 errors. `check:demo` not run: no dev server, and the PC only uses the parser, which `npm test` covers.
- Live: the phone app (service worker `onefold-gsm-5`) after the deploy. The PC part (Ctrl K) is in the code, not in the installed 0.2.0: it comes with the next build.
- The wrong activity in Zjef's agenda: he removes it himself (click it, then the bin). Not touched from Claude (his real data).
- Files: `src/app/src/lib/quickadd.ts`, `quickwords.ts`, `src/app/src/phone/Compose.svelte`, `public/sw.js`, `src/app/scripts/sentences.json`, `check-phone.mjs`, `site/gsm/`, `CLAUDE.md`, `REPORT.md`.

---

## 2026-12-15: Release v0.2.0 published (Zjef said yes)
- What: `main` moved forward to the release commit 1b80890 (fast-forward of `feat/ideas-1-2`, nothing rewritten), which started the Mac build (run 49502481300: Rust tests, clippy and the universal .dmg all pass). Windows installer built here. GitHub release v0.2.0 "Onefold 0.2.0" from `main`, marked Latest, with Dutch notes (what is new since 0.1.0, how to install, unsigned warning) and the fixed asset names: `Onefold-Windows-setup.exe` 2.504.216 bytes, `Onefold-Mac.dmg` 6.208.340 bytes.
- Download page: version 0.2 and 0.2.0, sizes 2,4 MB (Windows) and 5,9 MB (Mac), "Jouw Start" and "Bouw je Start" are now "Home" like the app. Deployed (the known cron error 10063 again, the rest went through).
- GitHub's short link `releases/latest/download/<name>` still pointed to v0.1.0 for some minutes after publishing (a cache on GitHub's side). The API and the direct v0.2.0 links were right at once.
- 0.2.0 installed on Zjef's laptop with `scripts\install-local.cmd` (product version 0.2.0, task "Onefold bijwerken" points to the installed program).
- Not changed: the pictures on the download page (still the Home of 0.1.0), no card on the page that presents the phone (only the privacy text). Not tested by a human on a Mac.
- Files: `site/index.html`, `CLAUDE.md`, `REPORT.md`.

---

## 2026-12-15: Version 0.2.0 (Zjef said yes to a new public release)
- What: the version goes from 0.1.0 to 0.2.0 in `src/Cargo.toml` (workspace, so hub-core, hub-sync and hub-app), `src/Cargo.lock`, `src/app/package.json` and `tauri.conf.json`. `scripts/install-local.cmd` takes the version from one line (`VERSION`) now, because the setup carries it in its name.
- Why 0.2.0 and not 0.1.1: a lot is new since 0.1.0 of 2026-12-09 (feedback rounds, ideas rounds 1 to 3, Openbaar vervoer, Examens, the small window, dark mode, the phone), so it is more than a fix.
- Next: the Windows and Mac installers, GitHub release v0.2.0 from `main`, the download page.
- Files: `src/Cargo.toml`, `src/Cargo.lock`, `src/app/package.json`, `src/app/src-tauri/tauri.conf.json`, `scripts/install-local.cmd`, `REPORT.md`.

---

## 2026-12-14: Phone step 1 installed on the laptop and tried for real, end to end (Zjef said yes)
- What: release build made (`npm run tauri build`, Zjef's yes) and installed with `scripts\install-local.cmd` (log clean, the program on disk is the new one, Zjef's own copy runs again, task "Onefold bijwerken" still points to the installed program). Build of 2026-12-14, 21:58.
- Size: `hub-app.exe` 6.209.024 to 6.355.968 bytes (+147 kB, the crypto and QR crates and the phone code), the setup 2.447.441 to 2.503.316 bytes (+56 kB).
- Real test, no demo: a test copy of the installed app (own browser folder, the test database in the hidden MSIX folder, so not Zjef's data) against the live Worker, with a headless Edge as the phone on the real page. Passed: the window makes a real QR code, the pairing reaches the server, the link pairs the phone page with one tap and the secret leaves the address, the window sees "Gekoppeld" by itself, "onefoldproef morgen 16u" is checked and added on the phone, within the minute it stands in the agenda of the PC with the bar "Van je gsm: ..., di 15 dec 16:00", the phone shows "Staat in je agenda" by itself and got the copy of the PC, unpairing on the PC makes the phone fall back to the pairing screen. Afterwards: 0 rows in the three tables on the server, no phone left in the test copy, the test activity trashed, the test copy stopped and port 9335 closed.
- One red line in the test was the script itself: it waited for the phone before clicking "Ongedaan maken", and the bar is gone after 6 seconds. The activity was removed through `trash_item` instead. The undo click itself is only checked in the demo (`check:demo`).
- Not checked: a real iPhone and Android (camera scan of the QR code, home screen, dictation, flight mode, the keyboard), Zjef's own pairing, memory and start time of this build.
- Still open: the daily clean-up cron (needs the workers.dev subdomain, see the entry below).
- Files: `CLAUDE.md`, `REPORT.md`.

---

## 2026-12-14: Phone step 1 is live: D1 database made and the Worker deployed (Zjef said yes)
- What: D1 database `onefold-gsm` made in western Europe (`npx wrangler@4 d1 create onefold-gsm --location weur`), its id put in `wrangler.jsonc` (binding `DB`, the id is not a secret), `worker/schema.sql` applied (tables `pairs`, `snapshots`, `commands` and the index), and the Worker deployed with `npx wrangler@4 deploy`. Live now on onefold.zschaeken.com: the phone app at `/gsm/` (service worker `onefold-gsm-4`), the paths under `/api/gsm/`, and the download page with the privacy text for the phone.
- Live test with a throw-away pairing of random bytes (15 points, all pass): unknown pairing 404, the PC makes a pairing, the phone claims, a second device gets 409, a wrong PC token gets 401, a sealed command goes up, the PC fetches and opens it, the receipt and the copy go back and the phone opens them, unpairing, and after that 404. The database was empty again after the test (0 rows in the three tables).
- Not working: the daily clean-up (Cron Trigger at 03:17 UTC). Cloudflare refuses a cron while the account has no workers.dev subdomain (error 10063). The rest of the deploy went through. Until then nothing removes pairings that were never claimed, pairings of 90 days without use, or old commands. Unpairing still removes everything at once. Fix: Zjef opens the Workers page in the Cloudflare dashboard once (that makes the free subdomain), then one more deploy. Every deploy prints this error until then.
- Note: the download page now talks about the phone and the Openbaar vervoer card, while release v0.1.0 has neither.
- Not done: the heavy build (the installed PC app has no pairing window yet, so no real phone can pair), a test on a real iPhone and Android.
- Files: `wrangler.jsonc`, `CLAUDE.md`, `REPORT.md`.

---

## 2026-12-14: Phone app: headline "What's up?" (not deployed)
- Why: Zjef found "Hey, wat komt eraan?" cringe. It had to be more chill, and English was fine.
- What: the headline above the input on the phone is "What's up?". The rest of the app stays Dutch. Service worker `VERSION` is `onefold-gsm-4`.
- Check: `npm run check:phone` 12 steps pass, `npm run check` 0 errors. Not seen on a real phone.
- Files: `src/app/src/phone/Compose.svelte`, `public/sw.js`, `site/gsm/`, `REPORT.md`.

---

## 2026-12-14: Phone app: a casual headline on the home screen (not deployed)
- Why: Zjef did not want "Wat wil je toevoegen?" as the headline, but something loose like "what's up".
- What: the headline above the input is now "Hey, wat komt eraan?". The field keeps its plain name "Wat wil je toevoegen?" for a screen reader. Service worker `VERSION` is `onefold-gsm-3`.
- Check: `npm run check:phone` 12 steps pass, `npm run check` 0 errors. Not seen on a real phone.
- Files: `src/app/src/phone/Compose.svelte`, `public/sw.js`, `site/gsm/`, `REPORT.md`.

---

## 2026-12-14: Phone app: new home screen, the input field is the main thing (not deployed)
- Why: Zjef found the first screen wrong: the input sat small at the bottom and the list of added things took the page. He asked for the input in the middle as the main thing, and the list as a dropdown or tab.
- What: the home screen of the phone app is rebuilt. A small bar with the logo and the settings button. In the upper middle: today's date, the question "Wat wil je toevoegen?" and one big card with the text field (19 px), a line "Dicteren kan via je toetsenbord" and the round button. Under the card two example chips (with your own sjablonen when the PC sent them): a tap only fills the field. The list is gone from the page: at the bottom one row "Laatst toegevoegd" shows the last thing with its status and "Alle 2". A tap opens the sheet "Toegevoegd" (`History.svelte`) with everything of the last seven days.
- Details: the field has a fixed distance from the top, so it does not jump when the chips disappear while typing or when the "Geen internet" notice shows (the notice floats in the space above). The empty send button is plain grey (it was a dim orange in dark). The check sheet comes from the bottom, so the field lets go of the keyboard first, and "Aanpassen" puts the cursor back in the field. Under the field there is only one thing at a time: the error, the question "Wanneer?", or the examples.
- Check: `npm run check:phone` has 12 steps now, all pass. New: the field stays in the upper half (also with the notice), it does not move while typing, an example fills the field without opening the sheet, the home screen shows only the last thing and the sheet shows all, and opening the sheet sends nothing. `npm run check` 0 errors, `npm test` 86 and 10 pass. 12 screenshots light and dark.
- Not checked: a real phone. Above all where the field sits when the keyboard is open (measured for a screen of 844 and 667 px high, not seen), and whether the keyboard closes when the check sheet opens.
- Service worker `VERSION` is `onefold-gsm-2`.
- Files: `src/app/src/phone/App.svelte`, `Compose.svelte`, `History.svelte` (new), `public/sw.js`, `src/app/scripts/check-phone.mjs`, `site/gsm/`, `CLAUDE.md`, `REPORT.md`.

---

## 2026-12-14: Phone step 1, part 6: privacy text on the download page (not deployed)
- What: the privacy section of `site/index.html` follows plan section 7. "Gaat naar buiten" got the line about the Openbaar vervoer card (departure and destination go through our server to the route planner). New card "Alleen als je je gsm koppelt": what you type and a copy of your agenda go encrypted to our server at Cloudflare, only your PC and phone have the key; feed links and notes never go along; unpairing removes everything on the server at once, and 90 days without use does it by itself; a lost phone: unpair on the PC. "Bestaat niet" now says "Een server die je agenda kan lezen" instead of "Een server van Onefold" (that was no longer true). The AI line of section 7 is left out: AI is step 3. The cards are now two by two (`site/style.css`).
- Note: the text says "een kopie van je agenda". In step 1 the copy only holds the templates, the agenda comes in step 2. The text says more than leaves now, never less.
- Not checked by a lawyer (plan section 7): whether encrypted data without an account falls under the GDPR.
- Files: `site/index.html`, `site/style.css`, `REPORT.md`.

---

## 2026-12-14: Phone step 1, part 5: the phone app in site/gsm/ (not deployed)
- What: a web app for the phone's home screen, source in `src/app/src/phone/` (Svelte and Vite that were already there, no new package), built with `npm run build:phone` into `site/gsm/` (29 kB JavaScript and 5 kB CSS gzipped). Screens: pairing (with a link from the QR code in the browser: first the steps to put it on the home screen, for iPhone or Android, plus "Kopieer koppellink"; on the home screen a paste field), the list of what you added with its status ("Wacht op je pc", "Staat in je agenda", the reason when the PC said no, "Bewaard op je gsm" without internet), one input field at the bottom (dictation through the keyboard microphone works, 16 px so iOS does not zoom), a sheet from the bottom to check ("Klopt dit?" with day, hours, at most one other reading as a button) and a settings sheet (theme Automatisch, Licht, Donker; when the PC sent its copy; Ontkoppel dit toestel).
- How: the same parser as Ctrl K (`lib/quickadd.ts`), the same checks and sheet texts (`lib/phone/command.ts`, `sheet.ts`), the same crypto (`lib/phone/crypto.ts`) and the colours of `theme.css`. The key is stored in IndexedDB as a CryptoKey that the script cannot read out. The pairing secret is not stored: after the claim only the derived key, tokens and a device secret of 32 random bytes remain, and the secret is removed from the address. "Geen dag en geen uur" asks "Wanneer?" (Vandaag, Morgen, Kies een dag) instead of guessing. Without internet a command waits in an outbox on the phone, already sealed, and leaves by itself on "online", on opening, or on the 10-second poll that only runs while something waits, the app is visible, and at most 10 minutes after the last command. A send is single-flight, so "online" and the timer never send the same command twice. A 404 or 401 means unpaired elsewhere: the phone wipes its key and copy.
- PWA: `manifest.webmanifest` (standalone, icons from the logo, 256 and 512 px), `sw.js` keeps the app files so it opens without internet (navigation network first, never `/api/`). `noindex` and `no-referrer` on the page.
- Check: `npm run check:phone` builds and then runs `scripts/check-phone.mjs`: a small local server serves `site/gsm/` and sends `/api/gsm/` to the real `worker/gsm.js` with D1 in `node:sqlite` (the fake moved to `worker/fake-d1.mjs`, shared with `worker/test.mjs`). The script plays the PC with the same crypto as Rust, and drives a headless Edge with an iPhone screen. 11 steps pass: no question to the server without a pairing or from the link alone; claim with one tap; the copy arrives; "werk za 9-17" shows Werk, Zaterdag, 09:00 tot 17:00 and typing plus opening the sheet send nothing; Toevoegen sends one command the server cannot read; the PC applies it and the phone shows "Staat in je agenda"; "wednesday doomsdag movie 16h" and "movie" (Wanneer?) open the right sheet; offline (the browser's own offline mode) keeps it on the phone and sends it once when back online; dark follows the device; unpairing on the phone leaves nothing on the server; every command came from a tap, none twice. Screenshots light and dark.
- Package scripts: `dev:phone` (port 1430, without a Worker the app shows "Geen internet"), `build:phone`, `check:phone`.
- Not checked: a real iPhone and a real Android (home screen, whether the `#k=` link survives "Zet op beginscherm", dictation of twenty sentences, flight mode), the service worker on a real phone, the real Worker (not deployed).
- Files: `src/app/src/phone/` (`index.html`, `main.ts`, `phone.css`, `App.svelte`, `Pair.svelte`, `Compose.svelte`, `Confirm.svelte`, `Settings.svelte`, `store.ts`, `api.ts`, `public/`), `src/app/vite.phone.config.js`, `src/app/package.json`, `src/app/scripts/check-phone.mjs`, `site/gsm/`, `worker/fake-d1.mjs`, `worker/test.mjs`, `CLAUDE.md`, `REPORT.md`.
- Next: part 6, the privacy text.

---

## 2026-12-14: Phone step 1, part 4: the window on the PC (pairing, the minute round, "Van je gsm")
- What: `PhoneDialog.svelte` ("Onefold op je gsm"): two lines on what goes to the server, a button that makes the QR code (an SVG path from Rust, `shape-rendering: crispEdges` for cameras), three steps next to it, and a wait line. While the code is open the window asks `phone_status` every 3 seconds, at most 10 minutes (the time the code is valid), and only while the window is open. Then "Gekoppeld" and a name field (saved on blur). Per phone: last seen, the last five commands with a check or a cross, and Ontkoppelen with a second click. A tip about the screen lock and a lost phone. At most three phones.
- Instellingen > Algemeen has a group "Gsm" with the row "Onefold op je gsm" (Koppelen, or Beheren with the names), also found by the settings search. Ctrl K has "Gsm koppelen". New line icon `phone` in `icons.ts`.
- `+page.svelte`: the phones are loaded at start and one round runs then; after that a round rides on the existing minute tick (`refresh`), and only when a phone is paired, so without a phone the window does not even ask Rust. When something arrives: `agendaChanged()` and the existing undo bar "Van je gsm: Doomsdag movie, wo 16 dec 16:00" (or "... en nog 2"), with Ongedaan maken that puts the new items in the trash.
- Demo (`mock.ts`): pairing claims itself after two questions of the window (6 seconds), and the next round brings "Doomsdag movie" into the real demo agenda. `&phone=paired` shows a paired phone with three commands, `&phone=arrive` sends a command right at the start. A demo QR code looks like one but no camera reads it (the real one comes from Rust).
- Checks: `npm run check` 0 errors, `npm run check:demo` 42 steps pass (2 new: pairing through Ctrl K, claim, name, the row in Instellingen and unpairing; a command that arrives, stands in the agenda and goes away with undo). The Mac build of part 3 passed fully after the clippy fix (run 49360338092: 249 tests, clippy, app build).
- Files: `src/app/src/lib/PhoneDialog.svelte`, `SettingsPage.svelte`, `start.ts`, `types.ts`, `icons.ts`, `dev/mock.ts`, `src/app/src/routes/+page.svelte`, `src/app/scripts/check-demo.mjs`, `CLAUDE.md`, `REPORT.md`.
- Next: part 5, the phone app.

---

## 2026-12-14: Phone step 1, part 3: Rust side of the phone (pairing, the minute round, schema 14)
- What: `hub-core/src/crypto.rs` does the same HKDF-SHA256 and AES-256-GCM as `lib/phone/crypto.ts`. Its tests read `scripts/crypto-vectors.json`, so Rust and the phone must give the same bytes. `hub-core/src/phone.rs`: pairing (a new secret and pc token, only the id and two SHA-256 hashes go to the Worker, the QR code as one SVG path made with `qrcodegen`), at most three phones (a QR code that nobody scanned is removed first and does not count), renaming, unpairing (needs the server, unless the server already forgot the pair). The round per minute asks `GET /pc`, opens each command, checks it again with the same rules as `command.ts` (version, id, age, title, date, hours, template), adds it with `plan_activities` and `insert_activities`, and sends the sealed receipts and the agenda copy in one `POST /pc`. The copy (what the PC can do and the templates, no links, notes or other data) only goes when its hash changed. After an error the phone waits 15 minutes. A 404 means unpaired on the other side: the pair is removed here too and the window hears it.
- Never twice: every command is first "claimed" in table `phone_commands` (primary key phone plus id). If that row exists, it is not applied again, only its receipt goes once more. The last number only moves on after the receipts are with the Worker.
- Schema version 14: `phones` (secret and pc token never leave Rust, also not to the window) and `phone_commands` (receipt, sent, ok, a short summary for the window). Backups never hold a pairing: the copy forgets them (with `secure_delete`, so the secret is not left in free pages), and a restore forgets them too. The Tauri restore also asks the Worker to remove the old pairs (best effort).
- Tauri commands `load_phones`, `pair_phone`, `phone_status`, `rename_phone`, `unpair_phone`, `phone_sync`, all async and behind one lock. `hub-app --sync` does a phone round after the agenda update; a phone error never makes that update fail. Without a paired phone nothing at all goes out (a test guards it).
- Crates: `aes-gcm` (without its default features, so no `rand_core`), `hkdf` (brings `hmac`), `qrcodegen`, all approved. `sha2`, `getrandom` and `serde_json` became direct dependencies of hub-core: they were already in the app through Tauri.
- Checked: the Mac build on GitHub (run 49359739121): 249 tests pass, also the new crypto vectors and phone tests. Clippy found one needless lifetime in `phone.rs`, fixed in the next commit. Not compiled on the laptop (heavy).
- Files: `src/crates/hub-core/Cargo.toml`, `src/Cargo.lock`, `src/crates/hub-core/src/{crypto,phone,store,backup,lib}.rs`, `src/app/src-tauri/src/lib.rs`, `CLAUDE.md`, `REPORT.md`.
- Next: part 4, the window.

---

## 2026-12-14: Phone step 1, part 2: the Worker paths /api/gsm/ (not deployed)
- What: `worker/gsm.js` with the paths of plan section 1.2: `POST koppel` (pc), `POST claim` (phone, first device wins, link valid 10 minutes), `GET pc?na=` and `POST pc` (commands since a number, receipts and the agenda copy in one request), `GET toestel?versie=&na=` (copy when newer, receipts, waiting ids; `na` also tells which receipts the phone has, so those commands are deleted), `POST opdracht` (one sealed command, the same id twice gives one row), `DELETE koppeling` (pc or phone, everything gone at once). Who is who goes in the Authorization header: `<id>.<pc-token>` or `<id>.<phone-token>.<device-secret>`. The Worker keeps only SHA-256 hashes of tokens, writes the day of a visit only when the day changes, logs nothing, and answers `no-store`. Limits: command and receipt 4 kB, copy 300 kB, 50 waiting commands, 1.500 pairs, body 450 kB. `worker/schema.sql` has the three tables of section 1.3 plus an index on `(pair, seq)` for the minute question. `worker/index.js` sends `/api/gsm/` to `gsm.js` and has a `scheduled` handler for the daily clean-up (unclaimed after an hour, commands after 30 days, pairs idle 90 days, leftovers).
- Small change from the plan: a receipt number grows with the time (milliseconds times 100), not as `MAX + 1`. A counter like that starts small again after a clean-up and the phone would miss a receipt (a test guards it). PC "commands that may go" is not needed: the phone's `na` does it.
- `wrangler.jsonc`: the daily Cron Trigger (03:17 UTC, free). The D1 binding is a ready block in comments with the commands to create the database: a made-up database id would make every deploy fail, also the download page. Without a database `/api/gsm/` answers 503 and the Openbaar vervoer card keeps working.
- Tests: `worker/test.mjs` (10 tests) runs `gsm.js` in plain Node with the real `schema.sql` in `node:sqlite` and the real crypto of the app, including a check that no title, typed text or token is readable in the database. `npm test` now runs it too.
- Not done: creating the D1 database and the deploy (Zjef's yes at the moment itself), the smoke test against the real Worker, the CPU time per request (limit 10 ms).
- Files: `worker/gsm.js`, `worker/schema.sql`, `worker/index.js`, `worker/test.mjs`, `wrangler.jsonc`, `src/app/package.json`, `CLAUDE.md`, `REPORT.md`.
- Next: part 3, Rust.

---

## 2026-12-14: Phone step 1, part 1: one parser for PC and phone, English and dictated text, shared crypto
- What: the word lists of snelle invoer moved to `lib/quickwords.ts` (Dutch and English side by side). `lib/quickadd.ts` now reads English days, months and day words (today, tomorrow, tonight, day after tomorrow), am and pm ("4pm", "4:30 PM", "from 7 to 9 PM" is 19:00 to 21:00), "next week friday" and "volgende week vrijdag", the kind words work, shift, practice and game, "against" and "vs" for a match, and dictated text (capitals, a full stop or comma after a word, "4 PM" and "16 uur" as two words, "9 - 17", "December 15th", "16th of December"). The three pitfalls of the plan each have their own rule: a filler word ("van", "to", "the") only drops right before a day or an hour, so "back to the future" and "Van Gogh museum" keep their name; a short day ("do", "sun", "wed") is a plain word when a full day name, "tomorrow" or a date is in the sentence, except right before a date ("tue 15 dec"); "to" and "until" end a range like "tot".
- New, without DOM: `lib/phone/crypto.ts` (HKDF-SHA256, AES-256-GCM with the place of the blob in the check, base64url, the secret from a pairing link), `lib/phone/command.ts` (the add command, the checks with the reasons of the plan, receipts, the agenda copy), `lib/phone/sheet.ts` (the confirm sheet: name, day with the year when it is not this year, "al voorbij", one other reading as a button).
- Tests: `scripts/sentences.json` with 81 sentences, the RFC 5869 test values, and `scripts/crypto-vectors.json` (made-up secret) with the id, token, hash, key and a sealed blob that Rust must also produce. `npm test` 86 pass (was 72), `npm run check` 0 errors. Ctrl K on the PC uses the same parser, so it also understands English now.
- Why: one parser for PC and phone (decision 0019), and proof that both sides compute the same bytes before any Rust is written.
- Files: `src/app/src/lib/quickwords.ts`, `src/app/src/lib/quickadd.ts`, `src/app/src/lib/phone/crypto.ts`, `src/app/src/lib/phone/command.ts`, `src/app/src/lib/phone/sheet.ts`, `src/app/scripts/sentences.json`, `src/app/scripts/crypto-vectors.json`, `src/app/scripts/test-grid.mjs`, `CLAUDE.md`, `REPORT.md`.
- Not done yet: the twenty sentences that Zjef dictates on a real phone.
- Next: part 2, the Worker.

---

## 2026-12-14: Phone plan: everything stays free, so the AI becomes Workers AI
- Why: Zjef agreed with the plan and the proposals, but said everything must stay free, and asked whether a small AI of our own is possible.
- Answer: training an own model is not worth it (thousands of example sentences and GPU time for a worse result), a model in the phone's browser is a download of hundreds of MB plus a new package, a model on the PC is heavy. The free route that fits is Workers AI: small open models that Cloudflare runs, called from the Worker we already have through a binding, without a key.
- Checked on the Cloudflare pages today: 10.000 Neurons a day for free, also on the Workers Free plan, an error (not a bill) when they are used up, reset at 00:00 UTC. Neurons per million tokens for four small models (granite-4.0-h-micro, llama-3.2-3b, llama-3.1-8b-awq, llama-3.1-8b). JSON mode exists but Cloudflare says it cannot guarantee the schema, and of the four only llama-3.1-8b-instruct is on its list. No training on customer content and no retention for a plain request.
- Estimated, not measured: 2 to 28 Neurons per sentence, so about 350 to 4.000 sentences a day for all users together. Not known: how well these small models read Dutch. Step 3 measures that on the sentence list, and if none passes there is no AI.
- What changed in the plan: section 4.4 rewritten (Workers AI in place of the Claude API, the answer of the model is always checked like a command, cap of 20 per phone and 300 in total per day), the privacy text (no Anthropic anymore), step 3 (binding instead of a secret), "nothing that costs money" under what stays forbidden, and section 10 now lists Zjef's answers: yes to the crates `aes-gcm`, `hkdf`, `hmac` and `qrcodegen`, the phone follows the theme of the device, the built phone app is committed in `site/gsm/`. Still to ask when step 1 gets there: creating the D1 database, every deploy, the heavy build.
- Files: `docs/product/phone-plan.md`, `docs/decisions/0019-phone-app.md`, `CLAUDE.md`, `REPORT.md`.
- Next: step 1 (pairing and adding by text), in a new session.

---

## 2026-12-14: Plan for Onefold on the phone (decision 0019, nothing built)
- Why: Zjef wants a phone web app (PWA on the home screen) in which he types or dictates "wednesday doomsdag movie 16h" and it lands in the agenda on the PC, later also questions and changes. This session was the plan and the design only: no app code, no deploy, no secret, no D1 database.
- Zjef's choices (asked first, all three as advised): agenda data may go to the server end-to-end encrypted, rules first with AI as an opt-in in step 3, pick-up every minute while the window is on screen plus the hourly `--sync` task.
- What: `docs/product/phone-plan.md` (Dutch): the three parts (phone app in `site/gsm/`, Worker paths `/api/gsm/...` with three D1 tables, `hub-core/src/phone.rs`), pairing by QR code without accounts, the three secrets and who may do what, unpairing and a lost phone, the command model with examples and what happens when something is unclear, the parser (one `quickadd.ts` for PC and phone, English words, three pitfalls), where AI comes in and what it costs, voice, the free limits, the privacy text for the download page, three build steps with files, checks and what "done" means, what stays forbidden, and the open points.
- Checked today, with sources at the bottom of the plan: the Cloudflare limits (Workers and D1 pages), the Claude API prices (Haiku 5.5 $0.10 and $0.50 per million tokens, Sonnet 5.5 $2 and $10, Opus 5.5 $4 and $20), Anthropic's retention of API data (30 days), that speech recognition is not available in home screen web apps on iPhone (WebKit bug 225298, "RESOLVED LATER", last touched 2025-03-01), that the app has no AES today (`ureq` uses native-tls, `Cargo.lock` only has `sha2` and `getrandom`), that the crate `qrcodegen` has no dependencies, and that Node 24 on this laptop has `node:sqlite` for Worker tests without a new package.
- Not checked (listed in section 10 of the plan): whether an iPhone keeps the `#` part of the link on the home screen, how long home screen storage lives on iPhone, how dictation writes hours in Dutch, a rate limit on the pairing path, the token counts behind the AI cost (an estimate), what the GDPR asks.
- Corrected: in the question to Zjef I wrote "about 400 users" for the free limit. That counted only the PC. With the phone's own requests it is about 300 requests per user per day, so about 330 users. The plan has the right number.
- Needs Zjef's yes before step 1: crate `aes-gcm`, HKDF as crates or own code, QR code as crate `qrcodegen` or own code, creating the D1 database and deploying, the theme of the phone app, committing the built phone app in `site/gsm/`.
- Files: `docs/product/phone-plan.md`, `docs/decisions/0019-phone-app.md`, `docs/product/ideas-prompt.md` (a note that round 5 changed), `CLAUDE.md`, `REPORT.md`.
- Next: Zjef reads the plan and answers the six open points, then step 1.

---

## 2026-12-14: Long stop names are never cut on the Openbaar vervoer card (build of 18:07 installed)
- Why: Zjef asked to fix the cut stop name ("Geel Weg naar Thomas M...") on the card of 3 cells wide.
- What: the boarding row of a low, narrow card gives the stop two lines (hour and track stay on the first). In the timeline a stop name or direction wraps to as many lines as needed at every width (the list scrolls anyway), and a row grows with it (`min-height: auto`). "12 min" never breaks between the number and "min" (a hard space in `heading`, `travel.ts`).
- Checked: pictures at 3x2, 3x3, 3x4, 4x2 and 4x4 with a long stop and a long direction (nothing cut, nothing outside the card), `npm test` 72 pass, `npm run check` 0 errors, `check:demo` 40 steps (the smallest-size step now also puts in a long stop name). Built and installed (18:07). In a test copy of the installed program the real trip shows "Geel Weg naar Thomas More" in full on two lines.
- Seen: this build has exactly the same size as the one before, so the size check in `install-local.cmd` cannot tell whether the program was replaced. The installed file has the time of the new build, and the new rule was seen in the running program, so it was. The hash of the installed file differs from `target\release\hub-app.exe` even after a good install, so a hash check does not work either.
- Files: `lib/StartPage.svelte`, `lib/travel.ts`, `scripts/test-grid.mjs`, `scripts/check-demo.mjs`.

---

## 2026-12-14: Build of 17:40 installed (small travel card and theme icons)
- What: `npm run tauri build` (setup 2.34 MiB, program 6.209.024 bytes) and `scripts\install-local.cmd` through the Verkenner. The log shows the program was replaced, no warning. Zjef's app runs the new build.
- Checked in a test copy of the installed program (own browser folder, port 9335, test database, stopped by its own process id afterwards): a travel card of 3 by 2 with a real trip from the Worker (made-up places, four buses) fits, nothing sticks out, the pill sits under the hours. All five card heads have the line icon in the accent colour, none has a coloured square. The test layout and the empty trip were put back afterwards.
- Seen: a long stop name is still cut on a card of 3 wide ("Geel Weg naar Thomas M..."). The full name is in the tooltip.
- Files: `REPORT.md`, `CLAUDE.md`.

---

## 2026-12-14: Openbaar vervoer card fits at its smallest size, card icons follow the theme
- Why: Zjef saw the card at 3 by 2 cells in the installed app: the pill "over 21 min" stuck out of the card, texts were cut ("17:51 vanaf Ge...", "Eerstvolgend...") and the lines floated in an empty gap. He also did not like the coloured logo squares on the cards: they did not match the theme.
- Card, 3 cells wide (`narrow` in `StartPage.svelte`): the pill sits under the hours next to the travel time, the words "1 overstap" and "Eerstvolgende reis" are left out (the line badges and the pill already say it), a track shows only its number in the frame (`shortTrack` in `travel.ts`, the full word in the tooltip).
- Card, 2 rows high: the line badges get their own row and under it where you board, drawn like a row of the timeline (hour, stop, track in a frame). The arrows always sit at the bottom. At every width the pill wraps to its own line when it does not fit (a long "over 1 u 5 min").
- The scroll bar of the timeline only shows under the mouse.
- Icons: the small coloured square per card (blue, green, purple...) is gone. Every card head now has a line icon of the own set at 14 px in the accent colour, like the sidebar. On a Tint card the icon takes the colour of the card, on a Vol card the text colour. The tiles in "Kaart toevoegen" are a soft tint of the accent with the icon in the accent colour.
- Checked: pictures at 3x2, 3x3, 3x4, 4x2 and 4x4 (nothing outside the card), Home and "Kaart toevoegen" in light with a photo and in dark, `npm test` 72 pass, `npm run check` 0 errors, `check:demo` 40 steps (a new step shrinks the card to its smallest size and looks for anything that sticks out).
- Not checked: the installed app (it still has the build of 17:11, without this).
- Files: `lib/StartPage.svelte`, `lib/travel.ts`, `scripts/test-grid.mjs`, `scripts/check-demo.mjs`.

---

## 2026-12-14: Build of 17:11 installed and checked, with the numbers for the small window and the moving photo
- What: `npm run tauri build` (5 min 57 s, setup 2.33 MiB, program 6.208.512 bytes) and `scripts\install-local.cmd` through the Verkenner. The log shows the program was replaced, no warning. The installed app now has dark mode, the Openbaar vervoer card, the Examens card with study blocks, the small window and the trial switch.
- Checked in a test copy of the installed program (own browser folder, port 9335, the test database, stopped afterwards by its own process id): `scripts/check-app.mjs` all steps OK. Dark mode: the script in `app.html` runs under the real CSP (the theme is dark before the app loads, no CSP messages). Exam period: saved and read through Rust, "Studieblokken plannen" found with Ctrl K, 14 proposals, one added and undone, the Agenda says "Examenweek 1". Small window: opens at 300 by 380 on `/mini`, shows now, later and deadlines, a second request makes no second window, the cross closes it.
- Small window, memory: one extra WebView process. Working set of the whole app 519 MB without and 585 MB with it (about 66 MB more), back to 511 MB after closing. Its page loads 143 kB of script and styles. In 20 quiet seconds with the small window open the whole app used 0,42 s of processor time.
- Moving photo, numbers (screen of 144 Hz, each time after a fresh start, three runs of two seconds of mouse movement):
  - Frames: off 7,0 ms on average with one frame of 62 ms in the very first run, on 6,9 ms on average and no frame above 8,1 ms. So no stutter, also not on first use.
  - Idle: off 0,27 s and on 0,17 s of processor time in 20 quiet seconds. No cost when the mouse is still.
  - While the mouse moves: off 3,35 s and on 6,04 s of processor time for the same three runs. So the moving photo costs about 80% more processor time during mouse movement (roughly 0,45 of a core on this laptop at 144 Hz). The frame counter itself is part of both numbers.
  - My advice: leave it off or remove it. It looks nice and runs smooth, but it costs real processor time every time the mouse moves, on a laptop that slows down under load. Zjef decides.
- Not checked: the look of the small window on the real desktop by eye (the frame, the corners, staying on top of other programs), macOS, a real trip in the Openbaar vervoer card, Zjef's own data in the real app.
- Files: `REPORT.md`, `CLAUDE.md`.

---

## 2026-12-14: Trial: the photo moves with the mouse (ideas round 4, idea 17)
- What: Instellingen > Weergave has a switch "Foto beweegt mee (proef)", only with an own photo, off by default. On: the photo behind the app shifts at most 10 px against the mouse, so it looks further away.
- How: the photo layer sticks 16 px out of the window and gets a `transform` straight on the element (`lib/parallax.ts`, effect in `+page.svelte`). No loop: a frame is only asked when the mouse moves, nothing happens while a button is held (dragging), and it is off with reduced motion. The choice lives in the window's own storage (`onefold-bg-move`), not in the database: it is a trial.
- This breaks the rule that the photo layers never move, on purpose. It only stays if the numbers in the installed app are good (frames while moving, idle CPU) and Zjef says yes.
- Checked: `npm test` 71 pass, `npm run check` 0 errors, `check:demo` 39 steps (the photo moves with the switch on, stands still with it off).
- Not checked: the installed app. The numbers come after the build.
- Files: `lib/parallax.ts`, `routes/+page.svelte`, `SettingsPage.svelte`, `scripts/test-grid.mjs`, `scripts/check-demo.mjs`.

---

## 2026-12-14: Small window "Vandaag" that stays on top (ideas round 3, idea 15)
- What: Ctrl K > "Klein venster Vandaag" opens a second window of 300 by 380 that stays above other programs. It shows what is busy now ("nog 35 min"), what still comes today (at most three) and today's open deadlines. A cross closes it, and you drag it by its head.
- How: the window is made on request by the command `open_mini` (a second call brings it to the front), so it costs nothing for someone who never opens it. It has no system bar, no taskbar button, and closes together with the main window (`close_mini_with_main`). Its page is the own route `/mini` (`routes/mini/+page.svelte`): it only loads this week and the theme, nothing of Home or the Agenda. Logic in `lib/mini.ts` with a test. Permissions in `capabilities/mini.json`: only dragging and closing.
- One timer, only while the small window is open: once a minute for the clock, and the week is asked again every five minutes and when you click the window. The lightweight rule asks Zjef's OK for a timer that keeps running: this one is needed for a window that must stay right, say so if it should go.
- Checked: `npm test` 70 pass, `npm run check` 0 errors, `check:demo` 38 steps (the route in a browser, light and dark).
- Not checked: the real second window. Rust was not compiled here (the Mac build after the push does it), and the extra memory of the second WebView is not measured yet: that needs the installed build. Not remembered: the place of the window on the screen.
- Files: `src-tauri/src/lib.rs`, `src-tauri/capabilities/mini.json`, `routes/mini/+page.svelte`, `lib/mini.ts`, `lib/start.ts`, `routes/+page.svelte`, `dev/mock.ts`, `scripts/test-grid.mjs`, `scripts/check-demo.mjs`.

---

## 2026-12-14: Exam period and study blocks (ideas round 3, ideas 12 and 13)
- What: a card "Examens" on Home and two windows. In "Examenperiode" you fill in once the first and last exam day, optionally the first day of the blok, and between which hours you want to study. The card counts down to the next exam and says how many of those days are without work. The Agenda shows "Blokweek 2" or "Examenweek 1" next to the week number, the Drukte card shows the same name, and Je week gets a sentence about it in the last three weeks before the exams. "Studieblokken plannen" proposes study blocks in the free gaps of the week before each exam or deadline. You tick what you want, only that lands in the agenda, and an undo bar takes it back.
- Choices where the ideas list said to ask Zjef (he said to finish in this chat, so I chose and say it here): exams are found by the word "examen" in the title or in the Type of the lesson, only inside the period. An accepted block becomes a plain own activity "Studeren: <vak>" without a sjabloon. Proposals: at most 7 days before the exam, at most 2 blocks a day (blocks already in the agenda count), 15 minutes of room around lessons and shifts, never on the exam day itself, today only from now. Both are easy to change in `exams.ts` and `study.ts`.
- How: no new schema and no new command. The period is card data `exams` (`cards::CARD_NAMES`), blocks go through `add_activities`. Logic without DOM in `lib/exams.ts` and `lib/study.ts`, 9 new tests. The weeks up to the end of the period (at most 10) are only loaded while the Examens or Je week card is on Home or the study window is open.
- Both ideas are in one commit: they share the card, the period and the same weeks.
- Checked: `npm test` 69 pass, `npm run check` 0 errors, `check:demo` with three new steps, pictures in light and dark.
- Not checked: the Rust side (one line in `CARD_NAMES` and a field in `StartExtras`, the Mac build after the push), real Outlook data (whether Zjef's timetable says "examen"), the installed app.
- Files: `lib/exams.ts`, `lib/study.ts`, `ExamDialog.svelte`, `StudyDialog.svelte`, `StartPage.svelte`, `+page.svelte`, `lib/start.ts`, `lib/overview.ts`, `lib/icons.ts` (`cap`), `lib/types.ts`, `dev/mock.ts`, `hub-core/src/cards.rs`, `src-tauri/src/lib.rs`, `scripts/test-grid.mjs`, `scripts/check-demo.mjs`.

---

## 2026-12-14: Dark mode as a setting (ideas round 3, idea 14)
- What: Instellingen > Weergave has a row "Thema" with Licht and Donker. Light stays the default and the app does not follow Windows or macOS (Zjef's choice): you pick it yourself. Stored as preference `theme` (no new schema). The window remembers the last theme in its own storage, and `app.html` sets it before the app loads, so a dark window does not flash white at the start.
- How: the dark tokens were already in `theme.css` from the Figma variables. New: dark values for the seven other accent colours (lighter small text, the fill stays), dark glass for an own photo (both photo styles), a darker field border, and the orange button fill in dark is the same as in light (white text on the brighter orange only reached 2.6:1).
- Checked: every screen in dark in the demo with sharp pictures (Home with all cards, week, popover, Nieuwe activiteit, month, Instellingen, the guide, the welcome screen, photo Zacht and Duidelijk, accent blue). Contrast of the dark accent texts computed: 6.5:1 or more on a card. `npm run check` 0 errors, `npm test` 60 pass. The guide pictures stay light: they show Outlook and Canvas as they look.
- Not checked: the Rust side (Mac build after the push), the installed app, whether the script in `app.html` passes the CSP of the real app (if not, a dark window flashes light once at the start and nothing else breaks).
- Files: `hub-core/src/appearance.rs` (`Theme`), `store.rs`, `lib/types.ts`, `lib/accent.ts` (`THEME_KEY`), `app.html`, `+page.svelte`, `SettingsPage.svelte`, `theme.css`, `dev/mock.ts` (`&theme=dark`), `scripts/check-demo.mjs`.

---

## 2026-12-14: Openbaar vervoer card shows one trip, as a timeline
- What: the card no longer shows a list of five rows. It shows one trip at a time, the next one first. On top the departure and arrival in big digits, a pill with how long until you must leave ("over 6 min") and one quiet line (duration, transfers, delay in red). Under it the trip from top to bottom as a timeline: every stop with its hour, a yellow line for a bus and a blue one for a train, dots for walking and waiting, the line badge with the direction, and the platform or track in a frame on the right. Two arrow buttons at the bottom go to a later or earlier trip; at the end of what is loaded the arrow fetches more. A card of 2 rows high shows only the hours, the line badges and where you get on. The default size is 4 by 4 now.
- Why: Zjef found the list not clean: "take inspiration of google maps and nmbs together, it needs to be clearly displayed, maybe one trip on the card and with arrows you can see the next one". The big hours and the pill are the Google Maps part, the timeline with tracks is the NMBS part.
- How: `timeline()` in `lib/travel.ts` turns a trip into rows (stop, ride, walk) and tells each stop which line runs above and below it, so the card can draw the line per row and rows can shrink a little before the list scrolls (a trip with two transfers fits a 4 by 4 card without scrolling). `shownIndex()` keeps the same trip on screen when an earlier one departs. A walk under 2 minutes is left out. Leaving Home or changing the trip goes back to the next trip.
- Checked: `npm run check` 0 errors, `npm test` 60 pass (new: timeline rows, walking only, short walks, the shown trip, the countdown text), `check:demo` with a new step (arrows to later and earlier, fetching the sixth trip, trip back), looked at in the demo in the styles Glas, Tint and Vol, with a delay, with two transfers and as a small card. No Rust or Worker change.
- Not checked: the installed app, a real trip in the new look.
- Files: `lib/travel.ts`, `StartPage.svelte`, `start.ts` (default size), `dev/mock.ts`, `scripts/test-grid.mjs`, `scripts/check-demo.mjs`, `CLAUDE.md`.

---

## 2026-12-14: One card "Openbaar vervoer" that plans the trip itself
- What: the cards Trein, Bus and Route are one card now. You pick two places once ("Van" and "Naar": a stop, a station or an address), and the card plans the trip itself with bus, tram, metro, train and walking. Earliest first, with delay, line badges ("41 › IC"), duration and arrival. "Later" and "Vroeger" page through more options, a click on a trip shows its steps (where to get on, platform or track, where to get off), a button swaps to the trip back. Old Trein, Bus and Route cards on Home become this card at the same place.
- How: the planner is Transitous (free, volunteers, all of Europe, live times of De Lijn and NMBS). The app asks our Worker (`/api/reis/zoek`, `/api/reis/plan`, deployed as version a80602bd), the Worker asks Transitous. So Transitous never sees the user's IP address. The De Lijn routes are gone from the Worker.
- Why: Zjef: "I am here and want to get there by public transport", the app makes the route, earliest first, later options to choose. And the Trein and Bus cards should work as one.
- Condition: Transitous is only for open source and non-commercial apps. Zjef still has to say yes and pick a license for the repo (decision 0018). Until then it is prototype testing, which their terms allow.
- Checked: a real trip through the live Worker (Gasthuisberg to Hasselt: 5 trips, bus 41 or R81/R90 plus IC or L, platforms, cursor for later), `npm run check` 0 errors, `npm test` 57 pass (new: travel parsing, paging without doubles, departed trips drop out, old cards become the new one), `check:demo` with new steps (steps of a trip, Later, trip back, search and pick a place). Rust through the Mac build.
- Not checked: the installed app.
- Files: `worker/index.js`, `wrangler.jsonc`, `hub-core/src/travel.rs` (new), `train.rs` and `bus.rs` (removed), `cards.rs`, `lib.rs` (hub-core and app), `lib/travel.ts` (new), `train.ts`, `bus.ts`, `route.ts` (removed), `CardSetupDialog.svelte`, `StartPage.svelte`, `+page.svelte`, `start.ts`, `types.ts`, `icons.ts` (`swap`), `dev/mock.ts`, tests, decisions 0016, 0017, 0018, `CLAUDE.md`.

---

## 2026-12-14: Route card, bus and train together
- What: new Home card "Route": a fixed trip with bus and train (or train and bus), for example from the campus by bus to the station and then the train home. Each row: the first bus, the train you still catch after the transfer, the minutes to change and the arrival at the end. A button opens the same route in Google Maps. The Worker got `&naar=` on `/api/bus/vertrek`: the arrival of each bus at the second stop, by finding the same trip there (deployed, version 5c9fca0e). Setup window: fields can now be a stop with search and pick, or a choice. Dialogs now sit above the Home edit bar (that bar covered the bottom of a tall window).
- Why: Zjef wants the bus and train cards combined, like Google Maps. A free planner for any trip does not exist in the De Lijn product, so it is a fixed route (option A, Zjef's yes).
- Found live: at the last stop of a line De Lijn shows no arrivals (line 42 at Tienen Station), at a stop in the middle it does (line 43 Leuven Station to Gasthuisberg Kliniek, 12 to 14 min). So there is an optional ride time field.
- Checked: `npm run check` 0 errors, `npm test` 65 pass (combine, missed and cancelled trips, guessed arrival, train time after midnight, Maps link without stop numbers), `check:demo` all steps (new: route card and its window). Rust through the Mac build.
- Not checked: the installed app, a real trip from start to end with real trains.
- Files: `worker/index.js`, `hub-core/src/bus.rs`, `cards.rs` ("route"), `src-tauri/src/lib.rs`, `lib/route.ts` (new), `bus.ts`, `train.ts`, `CardSetupDialog.svelte`, `StartPage.svelte`, `+page.svelte`, `start.ts`, `types.ts`, `icons.ts` (icon `route`), `theme.css`, `dev/mock.ts`, tests, decision 0017, `CLAUDE.md`.

---

## 2026-12-14: Build with the bus card installed
- What: release build of commit 2437a03 (setup 2,32 MB, program 6,18 MB), installed with `scripts\install-local.cmd` through Explorer. Has the bus card and no GitHub card anymore.
- Checked: setup exit code 0, the installed program has the size of the build, no "LET OP" line, the app runs from `%LOCALAPPDATA%\Onefold\hub-app.exe`, the task "Onefold bijwerken" still points there. The app was not open, so taskkill found nothing (normal).
- Not checked: the bus card in the installed app itself (Zjef tries it).
- Why: Zjef asked to build and install.
- Files: `REPORT.md`, `CLAUDE.md`.

---

## 2026-12-14: Bus route live with the De Lijn key
- What: Zjef set the secret `DELIJN_KEY` himself (`wrangler secret put` in his terminal). The Worker is deployed (`npx wrangler@4 deploy`, the site files were the same as live, so only the bus route was new). Raw De Lijn answers read through `wrangler dev --remote` with a temporary script (deleted again): the shape of pydelijn is right. Fixes: the search gives no municipality (the stop list hides the empty part), 16 search hits instead of 8 (a big station has many platforms).
- Checked live: `/api/bus/haltes?q=leuven station` gives the platforms of Leuven Station, `/api/bus/vertrek?halte=306086` gives lines 42, 40, 44, 520 with live and scheduled times. The download page still answers 200.
- Not checked: the card in the installed app (that needs a new build).
- Files: `worker/index.js`, `CardSetupDialog.svelte`, decision 0017, `CLAUDE.md`, `REPORT.md`.

---

## 2026-12-14: Bus card through our own Worker (De Lijn)
- What: new Home card "Bus" with the next buses of De Lijn at a stop the user picks (search by name or stop number), live delay, cancelled buses, an optional filter on destination ("Station"). The app asks our Worker on onefold.zschaeken.com (`worker/index.js`, `/api/bus/haltes` and `/api/bus/vertrek`), the Worker asks De Lijn with the key as a secret and returns a small own JSON. Files: `worker/index.js`, `wrangler.jsonc` (`main`), `hub-core/src/bus.rs`, `cards.rs` ("bus"), `src-tauri/src/lib.rs` (`search_bus_stops`, `load_buses`, `bus` in `StartExtras`), `lib/bus.ts`, `CardSetupDialog.svelte` (search and pick a stop), `StartPage.svelte`, `+page.svelte`, `start.ts`, `types.ts`, `icons.ts` (icon `bus`), `dev/mock.ts`, tests.
- Why: Zjef asked for buses to the station and chose option C (key on the server, decision 0017). iRail only knows trains.
- Checked: `npm run check` 0 errors, `npm test` 59 pass, `check:demo` all steps pass (new step: live departures, filter, search with two hits, pick, no hit). The Worker locally with `wrangler dev` and a fake key: the page still loads, bad input gives 400, De Lijn refuses the fake key and the Worker answers 503. Rust through the Mac build.
- Not checked: the real De Lijn answer (field names come from the pydelijn source, the De Lijn docs pages gave 404), the card in the installed app.
- `.wrangler/` (local state of `wrangler dev`, it holds the approximate location of the connection) is now in `.gitignore`.
- Next: Zjef requests a key (Open Data Free on data.delijn.be) and sets it with `npx wrangler@4 secret put DELIJN_KEY`, then the Worker is deployed and tried with a real stop.

---

## 2026-12-14: GitHub card removed
- What: the GitHub card is gone from the app: `hub-core/src/github.rs`, `lib/github.ts`, the command `load_github`, the card in "Kaart toevoegen", the setup window, the demo and the tests. `CARD_NAMES` no longer has "github". A saved Home layout with that card simply drops it (`cleanLayout` skips unknown kinds), and the saved project name stays unused in `preferences`.
- Why: Zjef does not want the card.
- Also looked up, not built: buses to the station (De Lijn). Their open data needs a personal API key from data.delijn.be (free, with limits). A key cannot go in the public repo, so it would be a field in Instellingen. Zjef decides.
- Checked: `npm run check` 0 errors, `npm test` 55 pass, `check:demo` all steps pass. Rust through the Mac build.
- Files: see the commit. `CLAUDE.md`, decision 0016 (status note), `REPORT.md`.
- Next: the installed build of 10:42 still has the card until the next build.

---

## 2026-12-14: Build with ideas round 1 and 2 installed
- What: release build of commit faa8ae4 (branch `feat/ideas-1-2`) made with `npm run tauri build` (6 min 10 s, setup 2,32 MB, program 6,2 MB) and installed with `scripts\install-local.cmd` through Explorer.
- Checked: the log has no "LET OP" line and robocopy copied the data to `Documents\Onefold-backup` without errors. Setup exit code 0, the installed program has the size of the build, the app runs from `%LOCALAPPDATA%\Onefold\hub-app.exe`, the task "Onefold bijwerken" still points there.
- Not checked: the new cards and settings in the installed app itself (Zjef tries them: back-up, train with his stations, GitHub, a feed, accent, Groot, export).
- Why: Zjef asked to build and install.
- Files: `REPORT.md`, `CLAUDE.md`.
- Next: Zjef's test, then merge PR #1 and this branch into main.

---

## 2026-12-14: Ideas round 1 and 2 built (quick add, back-up, accent, text size, five new cards, export)
- What, round 1: Google Agenda and iCloud in the guide (text steps, feed kind "other"). Quick add in the search bar ("werk za 9-17", "training morgen 19u", with undo that sends it to the trash). Back-up and restore in Instellingen > Algemeen (`hub-core/src/backup.rs`, `Documents\Onefold-backup`). Accent colour (8, all at least 4.5:1 on white except orange, which stays) and text size Groot (native WebView zoom 1.125) in Instellingen > Weergave. Keyboard check: every control has a name and Tab never lands on something hidden (new `check:demo` step). Card Spaardoel (savings goal, uses the wage of Werkuren).
- What, round 2: cards Je week (three sentences from own data, no AI, `lib/overview.ts`), Trein (iRail, `hub-core/src/train.rs`, `lib/train.ts`), GitHub (public projects, no token, `hub-core/src/github.rs`, `lib/github.ts`), Feed (several allowed, schema version 13, `hub-core/src/cardfeed.rs`, finds the feed behind a site link). One window for their settings (`CardSetupDialog.svelte`). Export as `.ics` in Instellingen > Agenda's (`hub-core/src/export.rs`, escaping, folding at 75 bytes, Europe/Brussels). Five new icons. Decision 0016.
- Why: Zjef picked these ideas and asked for round 1 and 2.
- Checked: `npm run check` 0 errors, `npm test` 56 pass, `npm run check:demo` all 33 steps pass (7 new). Demo screenshots sent. Text size Groot checked with real browser zoom (Instellingen stays in the sidebar at 1280 x 800); the demo itself fakes it with CSS zoom, which is not exact.
- Not checked: the Rust side on Zjef's laptop (no build, the Mac build on GitHub compiles and tests it), a real back-up and restore on real data, real iRail, GitHub and feed fetches inside the app, the zoom in the real WebView, the look on a photo.
- Files: hub-core (`backup.rs`, `cardfeed.rs`, `export.rs`, `github.rs`, `train.rs`, `fetch.rs`, `store.rs`, `appearance.rs`, `cards.rs`, `news.rs`, `lib.rs`), `src-tauri/src/lib.rs`, `capabilities/default.json`, app lib (`quickadd.ts`, `accent.ts`, `overview.ts`, `train.ts`, `github.ts`, `CardSetupDialog.svelte`, `StartPage.svelte`, `SettingsPage.svelte`, `GuideDialog.svelte`, `guide.ts`, `cards.ts`, `start.ts`, `icons.ts`, `types.ts`, `theme.css`, `dev/mock.ts`), `+page.svelte`, test scripts, decision 0016, `CLAUDE.md`.
- Mac build: the first run compiled everything, 233 tests passed and 1 failed (an old migration test sets the version back and ran step 13 twice). Fixed with `CREATE TABLE IF NOT EXISTS`. The second run: 234 tests pass, clippy found one `map_or` and a doc comment that was split from `data_dir` in `src-tauri/src/lib.rs` (both fixed). The optional real-sites logo check failed on office.com only (an outside site, the step may fail).
- Next: a build and install on Zjef's OK. A GitHub token for private projects only if Zjef wants it. Round 3 (exam period, study blocks, dark mode) is for Fable.

---

## 2026-12-14: Prompt for the 17 ideas Zjef picked
- What: `docs/product/ideas-prompt.md` with the ideas Zjef picked from the brainstorm (Google and iCloud guide, quick add, back-up, accent colour, bigger text, savings goal, train home, GitHub card, own feed card, week overview, .ics export, exam period, study blocks, dark mode, mini window, notifications, moving background) in five rounds, plus the prompt for a new session.
- Why: Zjef asked for the prompt after the brainstorm. Part 1 keeps what was checked on 2026-12-14: `webcal://` is already handled, the Cloudflare free limits are per account (Workers 100.000 requests and 10 ms CPU per request, D1 5 million reads and 100.000 writes per day, 5 GB, 500 MB per database), and a phone calendar on the Worker would cost about 0,12% of the daily requests per user (estimate, not measured).
- Files: `docs/product/ideas-prompt.md`, `REPORT.md`, `CLAUDE.md`.
- Next: start round 1 in a new session with that prompt.

---

## 2026-12-12: Download page moved to Cloudflare, onefold.zschaeken.com
- What: Zjef bought zschaeken.com at Cloudflare. The page in `site/` now runs as Cloudflare Worker `onefold` (static assets) on https://onefold.zschaeken.com. Added `wrangler.jsonc`, decision 0015, and pointed `og:image` to the new address. The Vercel project `onefold` is paused.
- Why: Zjef wants his own projects on his own domain at Cloudflare and off Vercel. The old address `onefold-livid.vercel.app` would have broken the share picture.
- Checked: the page, `img/og.jpg` and the SSL certificate answer 200 on the new address. `onefold-livid.vercel.app` gives 503 now. `npx wrangler@4 deploy --dry-run` reads the 7 files of `site/`.
- Not checked: automatic deploys. They need Workers Builds linked to this repo in the Cloudflare dashboard, which only Zjef can do.
- Files: wrangler.jsonc, site/index.html, docs/decisions/0014-download-page.md, docs/decisions/0015-hosting-cloudflare.md, CLAUDE.md, REPORT.md
- Next: link Workers Builds (deploy command `npx wrangler deploy`). `onefold.couchfrog.com` is dead: add a redirect in the couchfrog.com Cloudflare account if old links matter.

## 2026-12-12: Build of 13:00 installed, the six fixes checked in the real program
- What: Zjef said yes to a build. `npm run tauri build` took 4 min 44 s (exe 6.026.752 bytes, setup 2,27 MB). Installed with `scripts\install-local.cmd` through the Verkenner. The log shows no "LET OP", the program file has the size of the build, and the task "Onefold bijwerken" still points to the installed program.
- Checked in a test copy of the installed program (own browser folder, port 9335, test database, stopped by its own process id afterwards, port closed again):
  - Logos: seven real links (Outlook on two addresses, OneDrive on SharePoint, Gmail, Sheets, GitHub, VRT) all got a logo. A second round with the sites of Zjef's own links: Outlook on `outlook.cloud.microsoft` gets the Outlook logo, Canvas the Canvas logo (not the one of the Microsoft login page), Miruro, GitHub, YouTube, Gmail and OneDrive too. Picture: `src/target/shots/logos-echte-app.png`.
  - Frog (Zjef's own server) got no logo in the test: its name did not resolve at that moment (curl exit 6). In the real data the old logo stays, because a failed try keeps what was there.
  - Page switch: Home and Agenda four times back and forth. The first show of the Agenda has one frame of 117 ms, every later switch has a slowest frame of 17 or 18 ms and no long frame. Home is the same element afterwards, no `data-vt`, also after Instellingen and back.
  - News: the own word "voetbal" gives 10 items from Google News without a picture, 10 from HLN Voetbal and 10 from NOS Voetbal, all 20 with a picture. The first of five fetches reported Google News as failed (the other four worked, cause not found, curl got the feed at the same moment). The test source was removed again.
- Found while checking, fixed in the code but not in this build: the page only asked Rust for logos when a link had no logo at all. After an update that wants every logo tried again (schema version 12), a user whose links all had a (wrong) logo would keep it. `loadLinks` now always asks once per start (`iconsAsked` in `+page.svelte`). For Zjef it made no difference: his Outlook link had no logo, so the page asked anyway.
- Checked after that change: `npm run check` 0 errors, `npm run check:demo` 27 of 27.
- Not checked: Zjef's own window (the test copy runs on the test database), the feel of the page switch by eye, the minus button and the Drukte arrow in the real program (they were only checked in the demo).
- Files: `src/app/src/routes/+page.svelte`, `REPORT.md`, `CLAUDE.md`.
- Next: Zjef looks at the real app. The `iconsAsked` change goes along with the next build.

---

## 2026-12-12: Six reports from Zjef: page switch flicker, Outlook logo, busy card arrow, minus button, news picture, smoothness
- What Zjef reported in the installed app: switching between pages flickers for 0,3 s, the Outlook link still has no right logo (and prevent it for other links), the Drukte card needs an arrow to next week, the minus button on the photo cards sits oddly, the news shows no picture, and the app does not feel smooth anymore.
- Page switch (cause measured): every switch built the whole place again inside a view transition, and a view transition freezes the picture until the new page is ready. Measured in the demo with a 4x slower CPU: one frozen frame of 200 to 300 ms per switch, then the crossfade. Fix: Home and the Agenda both stay in the page, on top of each other in one grid cell (`.stack`), and only `visibility` changes. Not `display: none`: that throws the layout away. The sidebar and the places also stay while Instellingen is open (`.shell`, hidden). A switch is now about 30 ms of work without a frozen frame, plus a fade of 120 ms on the new place (CSS, opacity only). The Agenda is built when the app is idle after the start, so the start is not slower. `goTo` no longer uses a view transition, the kinds "place" and "settings" are gone from `motion.ts` and `theme.css`.
- Home while hidden: prop `onscreen`. Leaving Home ends edit mode, closes the search and puts the to-do card and the Drukte card back on today and this week. Keys and clicks are ignored while hidden, and a width of 0 is ignored by the grid.
- Week and month arrows: the next week or month is loaded first and the transition only swaps what is shown. Before, the picture stood still until Rust had answered four questions. Browsing no longer reloads Home and the work hours.
- Outlook logo (cause measured with the same user agent as the app): `outlook.office.com` answers 417 to a program that is not a browser, for the page and for `/favicon.ico`, so there was never a logo. Fix in `favicon.rs`: `KNOWN_ICONS` now holds 24 lines (Outlook on five addresses, OneDrive, OneNote, Forms, SharePoint, Gmail, Google Calendar, Drive, Docs, Sheets, Slides, Meet, Classroom, Keep), every address checked on 2026-12-12. Google Docs picks its logo by the first part of the path, which is only read on this computer.
- Other links (general rule, `icon_tries`): when the home page of a site ends on another site (a login page), the site's own `/favicon.ico` is tried first. The logo of a shared login page (Microsoft, Google, Apple: `SHARED_LOGINS`) is never taken, a letter is better than the Microsoft logo on every link. An error page (403, 404) is read too, because it often names the site logo. Schema version 12 tries every logo once more. A failed try no longer wipes a logo that was there (`set_link_icon` keeps it).
- Tested: the pure rules have 8 new tests in `favicon.rs` and 1 in `store.rs`. A test with the real internet (`real_sites_give_a_logo`, off by default) asks 18 real links and all 24 fixed addresses, and runs as an extra step in the Mac build (it may not stop the build). Result of the Mac build for commit 4bccd5a (run 48966714892): 210 tests and clippy pass, and in the test with real sites all 18 links got a logo (Outlook on three addresses, OneDrive, SharePoint, Teams, Gmail, Google Calendar, Drive, Sheets, Classroom, GitHub, YouTube, Canvas, Wikipedia, VRT) and all 24 fixed addresses answered.
- Drukte card: two small arrows next to the title, "Deze week" and "Volgende week" (the page already loads both weeks).
- Minus button: the cards Foto and Fotorol had `overflow: hidden`, which cut the button that sticks out of the corner into a quarter circle. The photo itself is rounded now (`.card > .photo`), like the news card already did.
- News picture (cause checked on the real feed): an own word follows the Google News search feed, and that feed sends no pictures at all (108 items, 0 pictures) and only links to Google. Tried and rejected: finding the piece again in the paper's own feed (2 of 94 found), an open news API (refused the first request), and opening the Google link (needs a browser disguise and an internal Google call). Fix: for the words voetbal, sport, wielrennen (koers), formule 1 (f1), tennis, politiek, economie and buitenland a normal feed with a photo per piece joins by itself (HLN Voetbal, NOS), see `PICTURE_FEEDS` in `news.rs`. The card now prefers any piece with a picture when there are at least three (`pickNews`). The window "Nieuws aanpassen" says this. Other own words keep the letter: there is no clean source for a picture.
- Smoothness: the two freezes above (page switch, week arrows) are what could be measured. Nothing else was found in the demo. Whether the installed app feels right again is for Zjef to say after the next build.
- Checked: `npm run check` 0 errors, `npm test` 34 pass (1 new), `npm run check:demo` 27 of 27 (4 new steps: Drukte arrow, places stay, edit mode ends on leaving, minus button not cut). Pictures in `src/target/shots/` (drukte, min-knop, home).
- After the first push: the stacked places got a fixed grid size (`grid-template: minmax(0, 1fr) / minmax(0, 1fr)`) and the class is called `.stack` (the sidebar already has `.places`). Checked in a window of 1100 x 620: Home scrolls inside its place, keeps its scroll position after a switch, and the Agenda fits.
- Not checked: the Rust side is not compiled on the laptop (the Mac build did that). The installed app has none of this: it needs a build. The feeds of HLN and NOS: read their terms before selling, like Google News.
- Files: src/app/src/routes/+page.svelte, src/app/src/lib/{StartPage,NewsDialog}.svelte, src/app/src/lib/{motion,news}.ts, theme.css, src/app/scripts/{check-demo,test-grid}.mjs, src/crates/hub-core/src/{favicon,news,store}.rs, src/app/src-tauri/src/lib.rs, .github/workflows/mac-build.yml, CLAUDE.md
- Next: a build for the installed app when Zjef says so, then check the logos and the page switch in the real program.

## 2026-12-12: New build installed and the three reports checked in the real app
- What: `npm run tauri build` (10 min 27 s, Zjef asked for it), installed with `scripts\install-local.cmd` through the Verkenner. The log shows no error and the installed program has the size of the build (6,016,512 bytes). The installed app now has the whole feedback round of 2026-12-11 and the fixes of the entry below. The Mac build for commit a1449aa passed (run 48877612575), so the changed messages in hub-core compile and the tests pass.
- Checked in the real program (Rust and WebView together), with a test copy on the test database, not on Zjef's data: add an activity without an hour with a note and "Bewaar als sjabloon", the note in the card, change the note and close with Escape, the sjabloon in "Nieuwe activiteit", drag in the month from day 12 to day 21 (another week), still there after a reload, the note moved along, drag to an hour in the week (12:45 - 13:45), pull longer (to 14:30), to the trash, delete the sjabloon. 9 of 9 steps, no console error. The test database was from 2026-12-08 (schema version 8), so the move up to version 11 worked too.
- How: computer use is switched off in the Claude settings, so no mouse and keyboard. The installed program was started a second time from Claude with its own browser folder and an inspection port, and driven by `scripts/check-app.mjs` (new, the way is in its header and in CLAUDE.md). The first try without an own browser folder stopped at once (WebView2 refuses a second copy with other arguments on the same folder) and changed nothing. Zjef's open app kept running, the task "Onefold bijwerken" still points to the installed program, the test copy and its browser processes are stopped, port 9335 is closed.
- Not checked: Zjef's own data in the new build (only he sees that), the look on his photo, whether the blur flicker is gone, the photo drag with a real photo.
- Files: src/app/scripts/check-app.mjs, CLAUDE.md
- Next: Zjef tries the installed app. Then his pick from the bigger ideas.

## 2026-12-11: Three reports from Zjef: all three were the demo, plus two real small fixes
- What Zjef reported after trying the app in the browser pane (demo data): a drag in the month to another week does not work, he cannot add a note to an activity, he cannot make a sjabloon.
- Cause: the demo (`dev/mock.ts`), not the app. The demo answered `add_activities`, `update_activity` and `save_template` with nothing, so an activity, a note or a sjabloon never appeared (and "Bewaar als sjabloon" crashed on the empty answer). A move was only worked out inside the week it started in, so a block dragged to another week vanished. The Rust side of all three was read again and is right (`plan_activities`, `plan_edit`, `clean_template`, `plan_move`, `move_item`), and every command the window calls is registered in `lib.rs` (51 used, none missing).
- Fix in the demo: it now remembers what you do until a reload, like the database does. Added activities (also weekly), changes per item key (`changes`: day, hours, title, place, note, valid in every week and month), sjablonen (add, change, delete, a double name is refused). Same rules and messages as hub-core where it matters (`timePair`, `repeatDates`).
- Real fix 1: closing an activity card with Escape while the cursor was in the note gave an error in the console ("Cannot read properties of null"). The note field loses focus at the moment the card closes and tried to save again without a selection. `saveNote` in `EventPopover.svelte` now checks the selection and remembers what it saved last.
- Real fix 2: in "Nieuwe activiteit" the menu "Meer" could stick out of the window (a scroll bar appeared). It now hangs from the right side of its button when there is no room (`toggleMore`, fixed width of 200 px). The date field is 130 px so "zo 13 dec 2026" is not cut off.
- Words: three messages of hub-core said "template", now "sjabloon".
- New: `npm run check:demo` (`scripts/check-demo.mjs` with the helper `scripts/edge.mjs`). It drives a headless Edge through 23 steps on the demo: drag to another day and hour, Ctrl Z, resize by both edges, an activity without an hour to an hour, trash and back, deadline tick and "Klaar", add with a note, change the note in the card, Aanpassen, Bewaar als sjabloon, an activity from a sjabloon with and without hours, a double sjabloon, month lines, a month drag to another week, double-click on a Sunday, sjablonen in Instellingen (add, rename, delete), Kaart toevoegen with the to-do card, and the photo background without live blur. Every step also fails on a console error. The dev server must be running.
- Checked: `npm run check:demo` 23 of 23, `npm run check` 0 errors, `npm test` 33 pass. By hand in the browser pane: month drag to another week (with an hour and without), Ctrl Z, add with note and sjabloon, note kept after closing the card.
- Not checked: the three things in the real app. They need a build (see the next entry).
- Files: src/app/src/lib/dev/mock.ts, src/app/src/lib/{EventPopover,ActivityDialog}.svelte, src/app/scripts/{check-demo,edge}.mjs, src/app/package.json, src/crates/hub-core/src/store.rs, CLAUDE.md
- Next: build, install with `scripts\install-local.cmd`, and try the three things in the installed app.

## 2026-12-11: Feedback round, part 2: Home, card picker, photo position, to-do card, earnings
- Why: the second part of Zjef's list: everything on the start page. No Rust in this part.
- Name: the place "Start" is called "Home" in the app (Zjef: "Home denk ik"). One constant `HOME_NAME` in `brand.ts`, used by the sidebar, the pencil, the empty page and the search action. Code names (`StartPage`, `start_layout`) and the download page stay as they are: the page describes release v0.1.0, where the place is still called Start. Change the page with the next release.
- Kaart toevoegen: the menu is wider, in two columns and in four groups (Je dag, Werk en nieuws, Foto's, Links). A card that is already there keeps its place with a check mark. `CHOICE_GROUPS` in `StartPage.svelte`.
- Photo position: in edit mode the photo card has a round handle in its middle. Dragging it moves the photo inside the card (it only moves along the side where the photo sticks out). Stored with the card in the layout JSON as `focus: [x, y]` in percent, no Rust change. Read by `readCard` in `start.ts`.
- To-do card (`todo`, label "Taken"): one list per day, arrows to yesterday (tick off, add) and up to 7 days ahead, a click on the day name goes back to today. On today a line offers to take over what is still open from the last earlier day. Kept for 60 days, at most 30 tasks per day, and the oldest days drop first when the text would pass the limit of `cards.rs`. Maths in `cards.ts` (`parseTasks`, `tasksJson`, `addTask`, `toggleTask`, `removeTask`, `openBefore`, `carryOver`, `shiftDate`), stored with `save_card_data` under the name `todo` (already allowed since part 1).
- Earnings: the Werkuren card takes an hourly wage in the bar of edit mode and then shows "≈ € 500" next to the hours of this month. It is hours times wage, nothing more (no contributions or bonuses), and the tooltip says so. Limit and wage are saved together (`hoursData`), so changing one keeps the other.
- Popover of a Canvas deadline: the grey word "Canvas" is gone there, because the button "Open in Canvas" says it and the row wrapped.
- Checked: `npm run check` (0 errors), `npm test` (33 pass, 11 new), and in the browser with demo data: the menu, adding Taken and Werkuren, add, tick, take over and yesterday in the task list, the photo drag (saved as 75% 50%), the wage in the bar. Sharp pictures made with headless Edge and sent to Zjef. The Mac build of part 1 passed (run 48850989217), so the Rust of part 1 compiles and its tests pass.
- Not checked: the installed app has none of this (a build needs Zjef's OK). The photo drag on a real photo and with the mouse of a real WebView. The to-do card in the style Vol.
- Answer to "can the start at login be faster": the login task waits 30 seconds on purpose (`<Delay>PT30S</Delay>` in `login.rs`) so the app does not compete with everything else that starts. It can be shorter. Not changed: Zjef chooses.
- Not built, waiting for Zjef's pick: exam countdown without work days, train or bus home (iRail, terms not read yet), study moments, Semester Wrapped, savings goal, focus mode, clash warning, exam period with blok weeks.
- Files: src/app/src/lib/{StartPage,Sidebar,EventPopover}.svelte, src/app/src/lib/{brand,start,grid,cards,icons,types}.ts, dev/mock.ts, routes/+page.svelte, scripts/test-grid.mjs, CLAUDE.md
- Next: Zjef looks at the pictures and picks from the bigger ideas. A new build for the installed app when he says so.

## 2026-12-11: Feedback round, part 1: agenda, deadlines, notes, news topic, blur
- Why: Zjef sent a list of feedback and ideas after using the installed app. This is the first part: the agenda and everything that needs Rust.
- Agenda week: a block gets longer or shorter by dragging its top or bottom edge (15 minute steps, undo bar). An own activity without an hour (row "hele dag") can be dragged to an hour and then lasts an hour.
- Agenda month: double-click on a day opens "Nieuwe activiteit" for that day (also Saturday and Sunday, which the week only shows when something is planned). A single click still opens the week, after a wait of 230 ms. Lines can be dragged to another day (the hour stays). The month now looks like the week: small tinted blocks with the coloured stripe, the same day numbers.
- Deadlines: a round tick per deadline in the sidebar, a "Klaar" button in the popover, a check in the week header, struck through in the month. Storage: the existing mark `cancellations` (a deadline cannot be "gaat niet door", so there it means done, see `isDone` in `format.ts`). No new table.
- Sidebar deadlines on a photo: each day is a small near-white card (`--bg-sidebar-card`), and past days are grey text in place of a see-through block. Reason: unreadable in the style Duidelijk.
- Notes: in the popover of an own activity the note is a text field right under the title (saved when you leave it). In "Nieuwe activiteit" the note is always there, under the title, three lines high.
- Sjablonen and activities without hours: hours are never required, also not for Werk. Without hours the activity sits at the top of the day and you drag it to its hour.
- News: type any word ("gezondheid") in "Nieuws aanpassen" and the app adds the Google News search feed for it as an own source (`news::add_topic`, command `add_news_topic`). The feed itself says it may be used "within a personal feed reader for personal, non-commercial use": check again before selling. Bing has a similar feed but its terms forbid this use.
- SharePoint logo: a `*.sharepoint.com` link sent the logo fetch to the Microsoft login page. `favicon.rs` now has `KNOWN_ICONS` with the SharePoint logo from Microsoft's own CDN. Schema version 11 only clears `icon_checked` for those links so they are tried again.
- Blur flicker (Zjef saw the acrylic blur drop for 0,3 s): not reproduced in the test browser, so fixed at the root. The photo is blurred once when it loads (`blurPhoto` in `photo.ts`: three box passes on a small copy, saturation and the white scrim baked in) and shown as a plain image. No `backdrop-filter` on `.app` anymore (only as a fallback when blurring fails). A fixed image cannot flicker and costs nothing per frame.
- Rust: `plan_move` takes an optional end time and turns a whole day into an hour, `move_item` got `end_time`, shifts without hours are allowed, `CARD_NAMES` got `todo` (card comes in part 2).
- Demo: `&photo=soft` or `&photo=clear` gives the demo a drawn photo, so glass can be checked without the app. The mock knows resize, all-day moves and marks.
- Checked: `npm run check` (0 errors), `npm test` (22 pass), and in the browser with demo data: resize, all-day drag, month double-click, month drag, the tick, the popover, both photo styles.
- Not checked: the Rust side is not compiled on the laptop (the Mac build after this push does that). The installed app has none of this. The flicker fix can only be confirmed by Zjef in the installed app. In the demo a month drag to another week disappears (the mock builds each week apart).
- Files: src/crates/hub-core/src/{activities,store,news,favicon,cards}.rs, src/app/src-tauri/src/lib.rs, src/app/src/lib/{WeekGrid,MonthGrid,EventPopover,Sidebar,ActivityDialog,TemplateDialog,NewsDialog}.svelte, src/app/src/lib/{photo,format,icons,types}.ts, theme.css, dev/mock.ts, routes/+page.svelte
- Next: part 2 (Start: name Home, card picker, photo position, to-do card, earnings), then the bigger ideas.

## 2026-12-09: Build of 21:51 installed, release v0.1.0 and the page online
- Installed: release build of 21:51 (news card and the five small cards) through `scripts\install-local.cmd`. The installed program is 6.002.176 bytes with today's time (the old one was 5.882.368), and the app runs. The log said "LET OP: het programma is niet vervangen": a false alarm. The check compared times to the minute, and the bundler stamps the program in the setup just before packing, so it was 21:50 against 21:51. The script now compares sizes. Setup 2,26 MiB, exe 5,72 MiB.
- Release: https://github.com/zschaeken/startup-lab/releases/tag/v0.1.0 with `Onefold-Windows-setup.exe` (the build above) and `Onefold-Mac.dmg` (the universal dmg of Mac build 48397597617, same source). Both download links answer (checked with curl).
- Hosting (decision 0014): Vercel project `onefold`, linked to this repo, root directory `site`, live at https://onefold-livid.vercel.app (checked: page and pictures answer without a login). couchfrog.com is not in this Vercel account and its DNS is at Cloudflare, so the subdomain could not be finished from here: `onefold.couchfrog.com` is added to the project and waits for one CNAME record that Zjef adds at Cloudflare (name `onefold`, target `94f4e560167ca849.vercel-dns-017.com`, proxy off).
- Not checked: the new cards inside the installed app (not looked at, it shows Zjef's own data), a real news fetch, the Windows setup on another computer, the dmg on a real Mac, the page in Safari and Firefox.
- Files: scripts/install-local.cmd, site/index.html, docs/decisions/0014-download-page.md, CLAUDE.md
- Next: Zjef adds the CNAME record and looks at the new cards in the app. Then the trial of a moving background.

## 2026-12-09: Download page for Windows and Mac (`site/`)
- What: a static page in `site/` (one `index.html`, one `style.css`, the logo and three pictures of the app). Same look as the app: light, glass cards with 16 px corners, the orange accent, the system font, the coloured squares from the Start cards. Dutch text. Sections: what it does (two big cards with a picture, six small ones), three steps, download for Windows and Mac with what to do at the warning of Windows and macOS, and what does and does not leave the computer.
- Pictures: made with a new demo scenario `?demo=show` in `lib/dev/mock.ts` (a tidy week without the edge cases of the other scenarios), in a headless browser with the clock set to a Wednesday morning. Made-up data only.
- Download links point to the latest GitHub release of this repo with fixed file names (`Onefold-Windows-setup.exe`, `Onefold-Mac.dmg`), so the page does not change with a new version.
- Why: Zjef asked for a professional download page in the style of the app, on a subdomain of couchfrog.com or else on a new Vercel project.
- Choices: no framework and no build step (nothing to keep up to date, loads fast). No logos of Windows or Apple on the buttons. The page says plainly that the Mac version was never tried by a person on a real Mac and that Windows and macOS warn because the app is not signed.
- Checked: the page at 1280 px and 390 px wide in a headless browser (no sideways scroll), `npm run check` passes.
- Preview: `onefold-site` in `.claude/launch.json` serves the folder on port 4173.
- Files: site/index.html, site/style.css, site/logo.svg, site/img/, src/app/src/lib/dev/mock.ts, .claude/launch.json, CLAUDE.md
- Next: Vercel project, the release with both installers, the subdomain.

## 2026-12-09: Mac build confirms the news card and the five small cards
- What: the Mac build on GitHub passed for commit 399c375 (news card, 188 tests) and for commit 081e303 (five small cards, 196 tests), each with clippy on the whole workspace and the universal app build.
- Why: the Rust side of both was written without a local build, to spare the laptop.
- Not checked: Windows itself (no Windows-only code in these parts), a real news fetch, real photos and shifts, the installed app.
- Files: CLAUDE.md, REPORT.md
- Next: Zjef decides on a release build and install. Then the trial of a moving background.

## 2026-12-09: Five more cards on Start: Drukte, Aftellen, Werkuren, Kladblok, Fotorol
- What: five new single cards under "Kaart toevoegen".
  - Drukte ("busy"): a bar per day of this week with the planned hours (overlap counts once, cancelled items do not count), today darker, a red dot when something is due, and the busiest day in words. The weekend shows only when something is planned.
  - Aftellen ("countdown"): up to four own days with a name. The nearest is big, the others are rows. Window "Aftellen aanpassen" with the own date picker.
  - Werkuren ("hours"): hours of the student job this week, this month and this year, from own activities of the kind Werk, split in done and planned, with a bar against a yearly limit. The limit starts at 650 hours (the number in `docs/brainstorm/research-2026-12.md`, source vlaanderen.be) and the user can change or clear it in the bar of edit mode.
  - Kladblok ("notes"): a text field that is the card. It saves 0,8 s after the last key, on leaving the field and on leaving Start.
  - Fotorol ("roll"): up to 12 own photos, the next one every 15 minutes by the clock, arrows to step. Photos are shrunk by `shrinkPhoto` and stored as files in the data folder (`fotorol/`).
- How: no new schema. Card texts are preferences `card:<name>` (`cards::CARD_NAMES`, at most 20 kB). New module `hub-core/src/cards.rs` (work hours with tests), roll storage in `appearance.rs`, commands `load_start_extras`, `save_card_data`, `add_roll_photo`, `load_roll_photo`, `remove_roll_photo`. The maths for the window is in `lib/cards.ts` with tests.
- Why: Zjef chose these five from the proposal (not Focus and not Volgende vrije blok).
- Checked: the Mac build for the news card passed (188 tests, clippy, app build). For these five: `npm run check` (0 errors), `npm test` (22 tests, 6 new), and a headless browser with demo data: all five cards, typing in the Kladblok saves, removing a photo works, the countdown window, the empty states. Picture: `src/target/shots/news/onefold-vijf-kaarten.png` (not in git).
- Not checked: the Rust side of these five was not compiled on the laptop (the Mac build after this push does that). Real photos in the Fotorol, real shifts in Werkuren, the look on a photo background, the first-use cost in the installed app. The work hours only know the shifts that are in Onefold: the official counter is Student@work.
- Files: src/crates/hub-core/src/cards.rs (new), appearance.rs, store.rs, lib.rs, src/app/src-tauri/src/lib.rs, src/app/src/lib/cards.ts (new), CountdownDialog.svelte (new), StartPage.svelte, start.ts, types.ts, icons.ts, dev/mock.ts, routes/+page.svelte, scripts/test-grid.mjs, CLAUDE.md
- Next: read the Mac build. Then ask Zjef for a release build and install. After that the trial of a moving background.

## 2026-12-09: News card with an image on Start
- What: a new card "Nieuws" for Start. The user picks topics (8, with 33 fixed RSS and Atom sources, all checked today) and can add own feeds in the window "Nieuws aanpassen". The card shows one long piece with its picture, the label "Diepgang", source, reading time and age, and under it short news. It changes by itself every two hours and has a small arrow for the next piece. A click opens the piece in the browser. Low or wide cards put the picture next to the text.
- How: own feed reader in `hub-core/src/news.rs` (no crate), schema version 10 (`news_sources`, `news_items`), commands `load_news`, `load_news_settings`, `save_news_topics`, `add_news_source`, `delete_news_source`, `refresh_news`. Fetching is apart from "bijwerken" (at most once per 50 minutes, only with the card on Start and a topic chosen). The pick per two hours is plain maths in `lib/news.ts`, without a timer. The CSP now allows https pictures.
- Why: Zjef asked for more cards, the news card with an image first, with depth in a niche mixed with short news. Decision 0013.
- Checked: `npm run check` (0 errors), `npm test` (16 tests, 4 new for the pick), and in a headless browser with demo data: the card in five sizes, the three styles, the empty state, the window, the Ctrl K action, the arrow. Picture for the phone: `src/target/shots/news/onefold-nieuwskaart.png` (not in git).
- Not checked: the Rust side was not compiled on the laptop when this was written. The Mac build on GitHub passed afterwards (188 tests, clippy, app build). No real feed was fetched by the app yet, so real pictures, real titles and the speed of a round are unseen. The look on a photo background. Not in the installed app.
- Found on the way: the photo card clips its remove button in edit mode (it has `overflow: hidden`). Not changed here.
- Files: src/crates/hub-core/src/news.rs (new), store.rs, fetch.rs, lib.rs, src/app/src-tauri/src/lib.rs, tauri.conf.json, src/app/src/lib/news.ts (new), NewsDialog.svelte (new), StartPage.svelte, start.ts, types.ts, icons.ts, dev/mock.ts, routes/+page.svelte, scripts/test-grid.mjs, docs/decisions/0013-news-card.md, CLAUDE.md
- Next: read the Mac build, then the cards Fotorol, Drukte deze week, Aftellen, Werkuren and Kladblok.

## 2026-12-09: Build of 18:44 installed, Agenda drag measured in the real app
- What: release build made (`CARGO_BUILD_JOBS=2`, exe 5.88 MB, setup 2.22 MiB) and installed with `scripts\install-local.cmd`. The log shows the program of 18:44 and no "LET OP" line. The build holds the Agenda drag and trash and the text selection fix for Start.
- Measured in the installed app after a fresh start, every drag cancelled with Escape and released outside the grid, so nothing was saved: the copy shows, the landing slot shows, the trash button goes from "ready" to "over" and everything is back at rest afterwards. First pick-up: slowest frames 67 and 50 ms, 8 pipelines. Second and third drag: no frame over 30 ms, 0 pipelines. The trash list opens (empty). On Start a drag starts for three cards while text is selected (it did not in the build of 17:37).
- Honest note: a first run read styles in the middle of each drag and showed 233 ms and 150 ms. The second run without those reads gave the numbers above. I take the second as the real one, but it is one run.
- Not checked: a real drop, a real delete and a restore on Zjef's own data (the measurement may not change his agenda), a moved lesson after an update of the feed in the real app (covered by a store test only), the look on a photo.
- After the measurement the app was started normally, port 9333 is closed and the temporary launcher is deleted.
- Small repair right after: two paths in the new CLAUDE.md text had lost a backslash (a script wrote a tab and a bell character).
- Files: CLAUDE.md, REPORT.md, docs/decisions/0012-agenda-drag-and-trash.md
- Next: Zjef tries it on his own agenda.

## 2026-12-09: Mac build confirms the Agenda drag and trash code
- What: the Mac build on GitHub for commit d57a448 passed: 174 hub-core tests, clippy on the whole workspace and the universal app build.
- Why: the Rust side of the drag and trash feature was written without a local build, to spare the laptop.
- Not checked: Windows itself (the code has no Windows-only parts), the real app.
- Files: CLAUDE.md, REPORT.md
- Next: one release build with this and the text selection fix, when Zjef says so.

## 2026-12-09: Agenda: drag and drop and a trash of 30 days
- What: in the week view you can drag a block (own activity or a lesson from Canvas or Outlook) to another day or hour. It snaps to 15 minutes and keeps its length. A trash button in the toolbar is the drop target and opens a list with "Terugzetten". What you delete stays there 30 days. After a move or a delete an undo bar shows for 6 seconds (also Ctrl Z). The popover has a trash button for every item and a "Terug naar het uur van ..." link for a moved lesson.
- Why: Zjef asked for it: changing a time or deleting must be easy, an accidental delete must be reversible, also for synced items.
- How: schema version 9. Own activities get `deleted_at` (soft delete) and are changed directly by a move. Feed events cannot be changed (an update replaces them), so the app stores a move in table `moves` and a delete in table `hidden`, by item key. A move stops counting when the source changes the start time itself. Decision 0012.
- Check: `npm run check` and `npm test` pass. Tried in a headless browser with demo data: click still opens the popover, Escape cancels, move to another day, undo by Ctrl Z and by the button, drag to the trash, delete through the popover, the list, restore, the series question, back to the source time. New Rust tests are written (store, trash view, move maths) but not run on the laptop: the Mac build on GitHub runs them after the push.
- Not checked: the real app (needs a build), the first drag after a fresh start, the look on a photo background.
- Not built: dragging in the month view or to another week, dragging whole-day items and deadlines, resizing, a swing.
- Files: src/crates/hub-core/src/store.rs, trash.rs, activities.rs, week.rs, lib.rs, src/app/src-tauri/src/lib.rs, src/app/src/lib/WeekGrid.svelte, TrashPopover.svelte, EventPopover.svelte, types.ts, dev/mock.ts, src/app/src/routes/+page.svelte, docs/decisions/0012-agenda-drag-and-trash.md, CLAUDE.md, REPORT.md
- Next: read the result of the Mac build, then one release build with this and the text selection fix (ask Zjef first).

## 2026-12-09: second build installed, drag on Start made safe against selected text
- What: Zjef said "Ja, bouw opnieuw". Build of 17:37 made and installed. The first run of the install script kept the old program file without any error: the app had to be closed by force and the file was still locked one second later, and the silent setup skips a locked file. A second run replaced it. The script now waits three seconds after a forced close and writes a warning in its log when the installed file is not the built one.
- Measured in the build of 17:37 after a fresh start: first hover per card 17 to 34 ms (2 pipelines), opening edit mode 0,43 s, first drag slowest frame 100 ms (was 217 ms), 8 pipelines. Not the 33 ms of the injected test: Zjef's first card is the photo card, and that card has no style or colour, so the bar at the bottom was still filled at the first pick-up.
- Found while measuring: after the first test drag no drag started anymore. Cause: text was selected on the page (453 characters). With a selection the WebView starts its own text drag on mouse down and move, and sends `pointercancel`, which ends our drag. A click on a card does not clear a selection because cards are `user-select: none` in edit mode. This can happen to a user too.
- Fix in the code (not in the installed app, it goes along with the next build): the selection is cleared when edit mode opens and on every pointer down on a card, `dragstart` is blocked in edit mode, the whole page is `user-select: none` in edit mode, and the card chosen at the start is the first one that is not the photo.
- Check: `npm run check` passes. The fix itself is not tested in the real app.
- Files: src/app/src/lib/StartPage.svelte, scripts/install-local.cmd, CLAUDE.md, REPORT.md
- Next: drag and drop and a trash can in the Agenda (asked by Zjef), then one build for both.

## 2026-12-09: Start v7 installed and measured, edit mode made cheaper to draw
- What: Zjef said "Ja, bouw en installeer". Release build made (17:07, exe 5,84 MB, setup 2,21 MiB) and installed with `scripts\install-local.cmd` through `explorer.exe`. Then measured in the installed app after fresh starts (debug port, closed again afterwards, the app runs normally).
- Measured in the build of 17:07 (two runs, the same picture): first hover per card: slowest frame 50 ms, 3 to 4 pipelines (the build of 15:31 had frames of 100 to 500 ms). Second hover: 17 ms everywhere. Opening edit mode for the first time: one frame of 0,65 s, 24 pipelines. First drag: one frame of 0,2 s, 12 pipelines. Second drag: 117 ms. Drag, tilt (9 to 12 degrees) and the landing slot work in the real app.
- Searched with eleven fresh starts, each with other CSS injected: the layer per card (`will-change`) costs about 7 pipelines and 0,3 s, either when edit mode opens or at the first pick-up. The blurred card shadows cost 6, the shadow of the bar about 6. Any visible landing slot with a border cost pipelines at every drag, a plain fill costs none. The bar at the bottom cost 4 when it was filled at the first pick-up. The dots of the grid cost nothing that could be measured.
- Fix in the code: no blurred shadow on cards in edit mode or on the dragged card (it is bigger, tilted and has the accent ring), the landing slot is a plain accent fill without a dashed line, the bar and the undo message have a line in place of a shadow, and the first card is chosen when edit mode opens so the bar is already filled.
- Measured with the same CSS injected and the first card clicked: opening edit mode 0,37 s (once per start), first drag slowest frame 33 ms, second drag 17 ms (60 per second).
- Not done: the fix is not in the installed app (needs one more build, asked). The 0,37 s at the first click on the pencil stays: moving it to the start of the app is the warm-up Zjef rejected. Memory and start time of the release build are still not measured. The measuring leaves the layout as it was (drags are cancelled), but closing edit mode may have saved the cards in reading order.
- Check: `npm run check` and `npm test` (12) pass, edit mode checked in a headless browser with demo data.
- Files: src/app/src/lib/StartPage.svelte, CLAUDE.md, REPORT.md
- Next: one more build and install when Zjef says yes, then one run of the measurement to confirm.

## 2026-12-09: no filter or scale on hover in the agenda and the sidebar
- What: an agenda block only rises 1 px under the mouse (the `filter: brightness` and the `scale(1.02)` are gone), and a sidebar icon or logo shifts 2 px to the right in place of growing to 115%.
- Why: Zjef chose the option without stutter. A filter and a scaled image are effects the WebView has to build on first use after every start, the same cause as the stutter on the Start cards. These two were left over from the hover work of this morning.
- Check: `npm run check` passes. Not measured in the installed app.
- Files: src/app/src/lib/WeekGrid.svelte, src/app/src/lib/Sidebar.svelte, CLAUDE.md, REPORT.md
- Next: release build, install, and the stutter measurement for Start, agenda and sidebar together.

## 2026-12-09: Start v7, a free grid, real drag with a swing, cards in the colour of their link
- What: Zjef chose the option without stutter and asked for a redesign of Start: not fun enough, dragging choppy, he wants to really drag and drop with the card dangling from the mouse, he cannot put two link cards under each other, too much space is left on his wide screen, and the cards are plain and should get a background in the theme of their link, well customizable.
- Built: (1) a grid where every card has its own place and size (`lib/grid.ts`: first free spot, swap or push down, resize, fit a narrower window, remove empty rows). Cells have a fixed size, so a window of 2000 px gets 22 columns in place of 12 wider ones. (2) Real drag in edit mode: the card follows the mouse and swings on a spring from the grab point, the others glide away (FLIP with the Web Animations API), a dashed slot shows where it lands, the page scrolls at the edge, Escape puts everything back. (3) Resize by the corner or Shift with an arrow, inside a minimum and maximum per kind. Canvas and Vandaag show more lines when higher, a map shows more links per row when wider. (4) Style per card (Glas, Tint, Vol) and colour (one of the eight, or "Logo" for a link), chosen in a bar at the bottom of edit mode. A link card takes its colour from its own logo (`lib/tone.ts`, a 24 px canvas, cached per logo, nothing leaves the laptop), shows the site name under the link name (host only, never the full link) and the logo again, big and faded, in the corner. Text on a full colour is white or dark, whichever reads best. (5) Hover without stutter: the glow, the shadow layer, the card lift and the zoom of the photo are gone. Only the logo (2 px up), the arrow and the big logo move.
- Why these choices: the measurement in the installed app (three more runs today) showed the lift with the small motions still builds 9 pipelines on first use (frames of 100 and 150 ms), and 2 or 3 when the card does not rise or is a layer up front, with the scaled logos in a map as the rest. So nothing scales and no card rises. In edit mode the cards get their layer and shadow up front, so the first pick-up should have nothing to build.
- Check: `npm run check` 0 errors and 0 warnings, `npm test` 12 of 12 (grid and colour, plain node, no package). In a headless browser with demo data: the layout of version 1 is placed like before, a drag puts Outlook under Canvas and pushes the map below it down, the card tilts 3,4 degrees while moving and swings back to 0, nothing is left after the drop (no class, no inline style, no running animation), resize pushes the neighbours, no overlap and nothing outside the grid at 760, 1200 and 2000 px, scenarios full, many, empty and late load. Zjef got two pictures.
- Not checked: the real app (needs a release build), the look on a photo background, the first hover and first drag after a start (the reason for all this), dark mode, touch.
- Weight: frontend build 411 KB (was 397 KB). No package, no timer. One `ResizeObserver` on the grid and a `requestAnimationFrame` loop that only runs while a card is held and still moves.
- Known limits: editing in a narrow window saves the squeezed layout. A removed card leaves a hole. The Figma Start screens still show v5.
- Decision: 0011.
- Files: src/app/src/lib/grid.ts, src/app/src/lib/tone.ts, src/app/src/lib/start.ts, src/app/src/lib/StartPage.svelte, src/app/src/lib/icons.ts, src/app/src/lib/theme.css, src/app/src/lib/dev/mock.ts, src/app/src/routes/+page.svelte, src/app/scripts/test-grid.mjs, src/app/package.json, docs/decisions/0011-start-v7-free-grid.md, CLAUDE.md, REPORT.md
- Next: Zjef looks at the pictures. Then a release build, install, and the stutter measurement in the real app.

## 2026-12-09: hover build installed, and a stutter found on the first hover after a start
- What: Zjef said "Ja, bouw en installeer". Release build made (`CARGO_BUILD_JOBS=2`, 6 min 14 s, exe 5,84 MB, setup 2,20 MiB) and installed with `scripts\install-local.cmd` through `explorer.exe` (setup exit code 0). Checked in the installed app through the DevTools port: 9 cards, 9 glow layers, both tokens present, a hovered card has `translateY(-2px)` with shadow and glow at opacity 1. Task "Onefold bijwerken" is still Ready.
- Correction of the entry below: the motion is not smooth from the first moment. After every start of the app the first hover on the first three to five cards has slow frames of 100 to 567 ms (seven fresh starts, also after a normal close). After that three sweeps over all cards give 60 fps with no slow frame in about 500. The earlier reading called the slow first sweep a fault of the test. That was wrong: that test only reloaded the page, and a reload keeps the graphics process warm.
- Cause (trace of the browser, not a guess): no script, style or layout work in those frames (`long-animation-frame` shows 1 to 3 ms of style). The frame waits for the GPU process, where `DawnPlatformImpl::RunWorkerTask` builds drawing pipelines the first time an effect is drawn in a session. Per effect on the first hovers after a start: everything off 0 pipelines, only the lift 5 (237 ms), only the shadow layer 29 (2446 ms), only the glow 10 (769 ms), only the small motions inside a card 1 (41 ms), as built 24.
- Tried, not built: a warm-up right after the start (all cards get the hover layers at opacity 0,01 for 0,6 s). It moves 19 to 27 pipelines to the start, at the price of one frozen frame of about 0,6 s, and leaves 15 to 20 pipelines for the first hovers with frames of at most 117 ms. So about half, not all.
- Limits: all of this was measured with the inspection port on and with the mouse moved by the DevTools protocol. Frame times come from `requestAnimationFrame`. Whether the WebView keeps pipelines on disk between starts could not be checked from Claude (the cache folders seen from Claude may be the hidden MSIX copy).
- Open choice for Zjef: leave it (full look, a short stutter right after each start), warm up after the start (half the stutter, a little start work every time), or drop the glow and the soft shadow (lightest, less alive).
- After the test: app closed and started the normal way, port 9333 closed, temporary launcher deleted. No code change in this entry.
- Files: CLAUDE.md, REPORT.md
- Next: Zjef's choice, then a build if code changes.

## 2026-12-09: hover motion measured in the real app (no code change)
- What: Zjef asked if the new hover motion is smooth. Measured in the installed app, with his photo and the blur, by loading the new hover styles by hand through the DevTools port (the installed build does not have them yet) and sweeping the mouse over the nine cards on Start while counting frames.
- Result: 60 frames per second, median 16,7 ms per frame, with and without the new styles. In about 480 frames per sweep there was at most one frame of 34 ms, and the app at rest shows the same now and then. Per card, first hover and later ones: 17 ms each, except once 117 ms on the first hover of the photo card (not seen again in four sweeps).
- A wrong first reading: the very first sweep showed nine slow frames, one of 634 ms. That was the test itself: it started right after the styles were loaded. With a pause of 1,5 s it did not come back.
- Limits: the frame count comes from `requestAnimationFrame` in the page, so it shows the app keeps up, not what the screen itself drew. The styles were a hand copy, not the built ones. When the laptop CPU is on its brake (1,4 GHz) everything can stutter, also this.
- How to repeat: start the installed app with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333` through `explorer.exe`, connect with a WebSocket from node, move the mouse with `Input.dispatchMouseEvent`. Close the app after and start it normally, so the port is gone.
- Files: REPORT.md
- Next: build and install when Zjef says so.

## 2026-12-09: hover and card motion, so the app feels more alive
- What: Zjef saw no animations in the installed app. Measured through the DevTools port of the real app: they do run (crossfade of 16 frames between Start and Agenda, sliding sidebar marker, windows that grow in, 60 fps, Windows has animations on), but they are short and calm. He asked for hover and card animations. Built: every card on Start rises 2 px with a shadow layer and a soft orange glow that follows the mouse, link cards rise 3 px, grow their logo, show an arrow and give a little on a click, the row under the mouse shifts 3 px, a folder logo hops up, the photo in the photo card zooms 5 %, agenda blocks come forward, the plus turns, the arrows point further, the sidebar icons grow.
- How: only `transform` and `opacity`. The shadow and the glow are own layers that fade. The glow position comes from one `pointermove` listener on the grid (`glowMove`), no timer and no loop, and it is off with "minder beweging". Nothing moves in edit mode. The linkcard no longer turns grey under the mouse.
- Why: Zjef's request of 2026-12-09. He follows from his phone now, so the result went to him as two pictures (before and after, demo data).
- Check: `npm run check` 0 errors and 0 warnings. In a headless browser with demo data: the card has `translateY(-2px)`, shadow and glow at opacity 1, the hover stays on at the bottom edge of a card, in edit mode the transform is `none`, and no animation runs when the mouse is still.
- Weight: frontend build 397 KB in total (JS 232 KB, CSS 50 KB), 4 KB more than before. No package.
- Not done: the release build and the install. The installed app does not have this yet.
- Files: src/app/src/lib/StartPage.svelte, src/app/src/lib/theme.css, src/app/src/lib/Sidebar.svelte, src/app/src/lib/WeekGrid.svelte, src/app/src/routes/+page.svelte, CLAUDE.md, REPORT.md
- Next: Zjef looks at the pictures, then build and install.

## 2026-12-08: final build installed, Blok removed, all Fable jobs checked in the real app
- What: third release build of the day (23:22, 317 s, two cores) with jobs 3, 4 and 5. Exe 5,84 MB (5,6 KB more than before the jobs), setup 2,31 MB. Installed on Zjef's laptop without questions: a script started through `explorer.exe` (so outside the MSIX box of the Claude app) closed the app, copied the data to `Documents\Onefold-backup-2026-12-08`, ran the old Blok uninstaller with `/S`, ran the new setup with `/S` and started Onefold. New: `scripts/install-local.cmd`, the same steps without the Blok part, for the next update.
- Why: Zjef asked, before going to sleep, to finish every job and to leave the new app installed and working.
- Rust: no Rust file changed since the last test run (161 tests and clippy passed then), so the tests were not run again. Only `hub-app` itself was compiled again.
- Checked: `%LOCALAPPDATA%\Onefold\hub-app.exe` has the size and time of the build, `%LOCALAPPDATA%\Blok` and the Blok shortcut are gone, the data is still there (the app shows the real agenda, links and photo), task "Onefold bijwerken" exists. In the real app through computer use: Start v6 with the next-up line and the search bar, Ctrl K from Agenda with results, Agenda week and month, N opens Nieuwe activiteit and the date picker opens under its field, Instellingen and back. The uninstaller keeps the data unless it gets `/DELETEAPPDATA` (read in the generated `installer.nsi`).
- Not checked: how the animations look (a screenshot shows no motion, Zjef has to judge them by eye), memory and start time as in the baseline, the Mac build with these changes (the workflow runs on push, the result was not looked at). During one screenshot a small popup of the WebView covered part of the row "Wanneer" for a moment: it was hidden from the screenshot tool, so what it was is unknown. It was gone a second later.
- Figma: a note in section "1. Start" says the app has Start v6 while the frames show v5.
- Files: scripts/install-local.cmd (new), CLAUDE.md, docs/product/app-check.md, REPORT.md
- Next: Zjef looks at the app himself. Then the Figma Start screens, the measurements of the release build, the Mac tester.

## 2026-12-08: two icon points from the app check, docs after the Fable jobs
- What: V5: the button "Standaardkleur" in the popover uses the `undo` icon in place of `refresh` (that one means "bijwerken"). V12: the emoji lock in the calendar guide is now an own `lock` icon (icon 25 of the set). `docs/product/app-check.md` marks V3, V5, V10, V12 and V13 as done and got the frontend weight after jobs 3 to 5. `CLAUDE.md` describes jobs 3, 4 and 5, decision 0010 and the rules that came out of them (motion, `goTo`, visible window for animation checks, UTF-8 in edit scripts).
- Why: the last open points of the app check that belonged to the icon job, and the state has to be right for the next session.
- Check: `npm run check` 0 errors and 0 warnings. The lock was seen in the guide in the browser with demo data (13 px, on the first line of the hint).
- Files: src/app/src/lib/icons.ts, src/app/src/lib/EventPopover.svelte, src/app/src/lib/GuideDialog.svelte, docs/product/app-check.md, CLAUDE.md, REPORT.md
- Next: the release build, install it, look at the real app.

## 2026-12-08: job 5, animations groups 4 and 5 (places and agenda)
- What: group 4: going between Start, Agenda and Instellingen crossfades the content in 200 ms (View Transitions API through `viewTransition` in `lib/motion.ts`), and the selected item in the sidebar is now an own layer that slides to the chosen place (`transform`). To and from Instellingen the sidebar crossfades too. Group 5: week and month crossfade, previous and next week or month slide 14 px in that direction, "Vandaag" slides towards today. Nothing moves on the refresh every minute or after "bijwerken": only the functions `goTo`, `move`, `goToToday`, `setView`, `openDay` and `afterSave` ask for a transition.
- How: `<html>` gets `data-vt` with the kind (place, settings, agenda-fade, agenda-next, agenda-prev) while a transition runs, and `theme.css` names the moving parts only then. The window itself (photo and blur) gets no transition, the group boxes do not animate their size, and the picture layer lets clicks through, so three fast clicks on "next week" give three weeks. Without the API (older macOS WebView) or with "minder beweging" the change happens at once.
- Why: job 5, groups 4 and 5. They share `+page.svelte`, `theme.css` and `motion.ts`, so they are one commit.
- Check: `npm run check` 0 errors and 0 warnings. In a visible browser pane with demo data: Start to Agenda, next, previous, three fast clicks (week 50 to 53), Vandaag, week to month, Instellingen and back, Ctrl K from Agenda (search gets focus). After every step `data-vt` is gone and no animation is left running.
- Weight: frontend build 393 KB in total (JS 231 KB, CSS 47 KB), against 365 KB before jobs 3 to 5 (JS 213 KB, CSS 39 KB). No package, no timer, no loop.
- Files: src/app/src/lib/motion.ts, src/app/src/lib/theme.css, src/app/src/lib/Sidebar.svelte, src/app/src/routes/+page.svelte, REPORT.md
- Next: docs, then tests, clippy, the release build and the install.

## 2026-12-08: job 5, animations group 3 (Start)
- What: the cards on Start come in one after another, 30 ms apart, only the first time after the app starts (a flag outside the component remembers it). A link card rises 2 px under the mouse. In edit mode the other cards slide to their new place while you drag (`animate:flip`), a removed card shrinks and fades (120 ms), a new or restored card fades in.
- Why: job 5, group 3. Only `transform` and `opacity`.
- Check: `npm run check` 0 errors. In the browser with demo data: all cards end at opacity 1, dragging the clock card still changes the order, removing and Ctrl Z work, and no animation is left when it is done.
- Files: src/app/src/lib/StartPage.svelte, REPORT.md
- Next: group 4 (moving between Start, Agenda and Instellingen).

## 2026-12-08: job 5, animations groups 1 and 2 (base, windows and menus)
- What: new `lib/motion.ts` with the Svelte transitions `fade`, `pop` and `drop`, the durations (120, 200, 320 ms, 0 with "minder beweging") and a `viewTransition` helper. Group 1: buttons give a little when pressed (`transform: scale`), `.btn` gets a hover layer that fades (opacity), the white pill in `.seg` slides to the chosen button (CSS `:has`, no code per switch, old WebViews keep the fixed pill), the switch knob moves with `transform` in place of `left`. Group 2: the backdrop of a window fades, a window grows a little and fades in (200 ms) and closes faster (120 ms), the event popover grows from the side of its block, menus (Kaart toevoegen, search results, "Meer") drop from their button, the date picker fades in.
- Also fixed: the shortcut N typed the letter n in the title field of the new window.
- Why: job 5 of `docs/product/fable-prompt.md`. Only `transform` and `opacity` move. The two groups share files, so they are one commit.
- Check: `npm run check` 0 errors. In the browser with demo data: Nieuwe activiteit opens, the date picker opens in the right place (no transform is left on the window), after closing no window, no backdrop and no animation is left and `.app` is usable again.
- Seen while testing: in a hidden browser pane no frames are drawn, so a transition never ends there. That is the test tool, not the app, but it means: check animations only in a visible window.
- Files: src/app/src/lib/motion.ts (new), theme.css, +page.svelte, ActivityDialog, FeedDialog, GuideDialog, LinkDialog, TemplateDialog, EventPopover, StartPage, DateField, REPORT.md
- Next: group 3 (Start).

## 2026-12-08: job 4, Start v6
- What: Start got a "what is next" line next to the date, a Vandaag card that shows everything of today (V3), one search bar that finds links, agenda items and actions (Ctrl K from any place, arrow keys, Enter), undo after removing a card (bar of six seconds and Ctrl Z), link cards of 2 columns so the grid has no holes (V10), a grid that goes to 8 and 4 columns in a narrow window, and an empty page with a button. Shortcuts are now findable through the actions in the search bar (V13). Decision record 0010 holds the reasons and what was left out.
- Why: job 4 of `docs/product/fable-prompt.md`. Zjef was asleep and asked to decide without him.
- Logic: `nextUp`, `todayItems`, `searchStart` and `ACTIONS` in `lib/start.ts`. No Rust change, no package.
- Check: `npm run check` gives 0 errors and 0 warnings. In the browser with demo data: the line under the greeting, search "can" (link and action), search "quiz" plus Enter (popover opens at the search bar), remove a card and Ctrl Z, a window of 760 px, the scenario `empty`.
- Not checked: the real app with real data (comes with the final build), and a week with a lesson that is running now.
- Files: src/app/src/lib/start.ts, src/app/src/lib/StartPage.svelte, src/app/src/routes/+page.svelte, docs/decisions/0010-start-v6.md, REPORT.md
- Next: job 5, animations.

## 2026-12-08: job 3, own icon set
- What: all icons are drawn new, in an own style: 24 x 24 grid, a 1.75 line with round ends, straight lines and 45 degree edges like the fold in the logo, sheets (calendar, tasks) with a folded corner. The drawings moved to `lib/icons.ts` (so plain `.ts` files know the names), `Icon.svelte` only draws. New names: `tasks`, `lessons`, `clock`, `link`, `undo`. The letter tiles that stood in for icons are icons now: Canvas (tasks) and Outlook (lessons) on the Start cards, in Instellingen, the guide, the add window and the welcome screen, and the six choices in "Kaart toevoegen". Canvas and Outlook get a neutral sign, not their brand logo. Link tiles keep their letter (that is the first letter of the link, not a stand-in).
- Why: job 3 of `docs/product/fable-prompt.md`. The old lines came from Lucide.
- Decided without Zjef (he was asleep and said to decide): the style above. The set is in Figma, section "7. Iconen: eigen set (gebouwd)" on the current design page.
- Check: `npm run check` gives 0 errors and 0 warnings. All 24 icons seen at 48, 24 and 16 px in the browser, and the Start page with demo data.
- Weight: `icons.ts` is 2.8 KB of text. No package, no image.
- Files: src/app/src/lib/icons.ts (new), src/app/src/lib/Icon.svelte, guide.ts, FeedDialog.svelte, GuideDialog.svelte, SettingsPage.svelte, StartPage.svelte, WelcomeScreen.svelte, REPORT.md
- Next: job 4, the Start page.

## 2026-12-08: orange accent, trademark lookup, CSP and a smaller exe
- What:
  - Accent colour is orange like the logo (Zjef's choice): `--accent` `#dc5200`, `--accent-text` `#b84300`, dark theme `#ff7a1a` and `#ff9f52`. Deeper than the logo tile because white text on `#ff6a1a` only reaches 2.9:1. The Figma variable `accent` got the same values. The course colour "Blauw" stays blue.
  - Trademark lookup in TMview: the EU word mark ONEFOLD exists (EUIPO no. 018574003, Skyl10 B.V., classes 25 and 35, valid until 2031), not for software. No Benelux result. The BOIP site answered 503 three times, so that register was not opened directly. Written down in decision 0009. This is a lookup, not legal advice.
  - CSP (B6) in `tauri.conf.json`: only own files, `ipc:` for the commands, `data:` and `blob:` for images.
  - G9: `opt-level = "s"`. G10: `chrono-tz` with `filter-by-regex`, only Europe and UTC (`src/.cargo/config.toml`). New test that every Windows zone name we map is in the build.
  - Two release builds with Zjef's OK. Exe 8.93 MB to 5.83 MB (35 % smaller), setup 2.85 MB to 2.30 MB (19 % smaller). G9 and G10 were measured together.
- Why: Zjef asked for the orange accent, the register lookup and the two weight improvements. CSP was left from job 1 for this build.
- Cost of G10: four build-time crates (`chrono-tz-build`, `parse-zoneinfo`, `phf_codegen`, `phf_generator`) that do not end up in the app, and an event with a non-European IANA time zone is now skipped. Canvas and Outlook feeds are not affected.
- Check: 161 tests pass, clippy gives no warnings, the generated zone table holds 64 European zones and none from America. Orange accent seen in the browser with demo data.
- Not checked: the CSP, the photo background, the favicons and the replacement of the old Task Scheduler tasks. Those need the installed app. Memory and start time of the release build are not measured.
- Files: src/app/src/lib/theme.css, src/app/src/lib/DateField.svelte, src/app/src-tauri/tauri.conf.json, src/Cargo.toml, src/Cargo.lock, src/.cargo/config.toml, src/crates/hub-core/Cargo.toml, src/crates/hub-core/src/feed.rs, docs/decisions/0009-name-onefold.md, docs/product/app-check.md, CLAUDE.md, REPORT.md
- Next: Zjef installs the new setup and checks the real app, removes the old Blok install (without ticking "delete the application data"). Then job 3: own icon set.

## 2026-12-08: Rust check after the rename to Onefold
- What: with Zjef's OK, `cargo test -j 2 --workspace` and `cargo clippy -j 2 --workspace --all-targets` ran on Windows. 160 tests pass (159 plus the new one that keeps the new task name out of the list of old names), clippy gives no warnings. So the Windows parts of `schedule.rs` and `login.rs` compile.
- Not checked: the real replacement of the old Task Scheduler tasks. That only happens in an installed release build, and the tests do not touch the Task Scheduler.
- Files: CLAUDE.md, REPORT.md
- Next: the release build (ask Zjef first): CSP (B6), release measurements, new install, remove the old Blok install. Then job 3: own icon set.

## 2026-12-08: logo on a light tile (L3)
- What: Zjef picked L3: the origami 1 as white paper on a tile that goes from yellow to orange. `Logo.svelte` and `src-tauri/icons/logo.svg` hold the new colours and all app icons were made again. Decision 0009 and `CLAUDE.md` describe the light logo. In Figma the section is now "6. Naam en logo: Onefold (gekozen: L3)" and card L3 carries the orange frame.
- Why: a dark tile stood apart in a light app. L3 is light and still clear on a dark and on a light taskbar.
- Check: browser with demo data, the sidebar shows the orange tile with the white 1 next to "Onefold".
- Still not checked: the Rust changes of the rename (needs Zjef's OK for `cargo test`).
- Files: src/app/src/lib/Logo.svelte, src/app/src-tauri/icons/*, docs/decisions/0009-name-onefold.md, CLAUDE.md, REPORT.md
- Next: `cargo test` and clippy when Zjef agrees, then the release build and job 3.

## 2026-12-08: logo round 4, the origami 1 on a light tile
- What: Zjef found it odd that the logo tile is dark while he uses the app in light mode. The Figma section (now "6. Naam en logo: Onefold (D2 Origami, kies de tegel)") got a row "Ronde 4" with the same drawing on three light tiles: L1 white tile, L2 cream tile, L3 yellow to orange tile with a white 1.
- Why: the logo sits in the light sidebar and title bar, so a dark tile stands apart from the rest of the app.
- Not done yet: the code still has the dark tile (D2). It changes when Zjef picks.
- Files: CLAUDE.md, REPORT.md (and the Figma file)
- Next: Zjef picks L1, L2 or L3, then `Logo.svelte`, `logo.svg` and the icons follow.

## 2026-12-08: the app is called Onefold, with the origami 1 as logo
- What: Zjef picked logo D2 (the number 1 from one folded strip, drawn like origami: yellow and orange faces on a dark tile). The new name and logo are in the code. `Logo.svelte` and `src-tauri/icons/logo.svg` hold the new drawing and all app icons were made again with `npm run tauri icon` (the android, ios and 64 px files it also makes were removed). Renamed: `APP_NAME`, `productName`, the window titles, the page title, the user agent, the npm package (`onefold`), the workflow artifact (`onefold-mac`), the preview config (`onefold-frontend`), the comment in new settings files, the tester guide and the README. The Task Scheduler tasks are now "Onefold bijwerken" and "Onefold openen bij aanmelden". Tasks under an old name ("Blok bijwerken", "Student Hub bijwerken", "Blok openen bij aanmelden") count as on, and the next start of the installed app makes the new task and only then removes the old one. Decision record 0009.
- Why: job 2 of `docs/product/fable-prompt.md`. Zjef found Blok not professional and not catchy.
- Stays: the identifier `be.zschaeken.studenthub` (data folder), the LaunchAgent labels and the crate names.
- Figma: the current design page is now "★ Onefold, huidig ontwerp". In 22 texts "Blok" became "Onefold", 8 frames were renamed, and section 6 marks D2 as chosen. The screens still show the old logo drawing.
- Check: svelte-check 0 errors. Browser with demo data: the sidebar shows the new logo and "Onefold", the tab title is Onefold. The 128 px icon was looked at.
- Not checked: the Rust changes (`schedule.rs`, `login.rs`, and small text changes) are not compiled or tested on Windows. That needs Zjef's OK for `cargo test`. The Mac build on GitHub tests the shared code, but skips the Windows parts. The real replacement of the old tasks can only be seen with a new installed build.
- Open: the installed app is still the old Blok build. A new installer goes to `%LOCALAPPDATA%\Onefold`; the old one must be removed by hand, without ticking "delete the application data". The accent colour in the app is still blue. Not a trademark check: BOIP and EUIPO before selling.
- Files: src/app/src/lib/{Logo.svelte, brand.ts, Sidebar.svelte, theme.css, GuideDialog.svelte}, src/app/src/app.html, src/app/{package.json, package-lock.json}, src/app/src-tauri/{tauri.conf.json, tauri.windows.conf.json, src/lib.rs, icons/*}, src/crates/hub-core/{Cargo.toml, src/schedule.rs, src/login.rs, src/settings.rs, src/fetch.rs, src/lib.rs}, src/crates/hub-sync/{Cargo.toml, src/main.rs}, .github/workflows/mac-build.yml, .claude/launch.json, docs/decisions/0009-name-onefold.md, docs/product/{mac-tester-guide.md, hub-foundation.md}, README.md, CLAUDE.md, REPORT.md
- Next: `cargo test` and clippy when Zjef agrees, then the release build (CSP, measurements, new install). After that job 3: own icon set.

## 2026-12-08: third round, four versions of the folded 1
- What: Zjef likes direction D (the number 1 made from one folded strip), but found the drawing a bit boring and did not like the colours (blue and purple). The Figma section (now "6. Naam en logo: Onefold (kies een richting)") got a row "Ronde 3: de gevouwen 1, vier versies": D1 Lint (white strip coming from under the tile, orange to pink), D2 Origami (each face its own tint, yellow and orange on a dark tile), D3 Inkt en papier (black 1 on paper colour, red flag), D4 Mint, schuin (slanted white 1 on mint green). All four use the same fold geometry: the fold line rises 22.5 degrees, so the flag leaves at 45 degrees like a real folded strip.
- Why: keep the idea Zjef picked and change what he disliked (colour and flatness).
- Files: CLAUDE.md, REPORT.md (and the Figma file)
- Next: Zjef picks a version, then the rename. A logo colour other than blue raises the question whether the app accent colour follows.

## 2026-12-08: second round of logo directions for Onefold
- What: Zjef asked for a new round after A, B and C. The Figma section (now "6. Naam en logo: Onefold (kies een richting, A tot F)") got a row "Ronde 2" with three other directions, again as components with the same sizes and samples: D the number 1 made from one folded strip, E a pocket (one folded sheet) holding three coloured cards, F the letter O cut along a diagonal and shifted. Round 1 stays above it to compare.
- Why: Zjef picked none of the first three. He gave no reason, so the new round differs in idea (a number, a picture, an abstract letter) and not only in colour.
- Limits: not checked whether existing brands use a similar mark.
- Files: CLAUDE.md, REPORT.md (and the Figma file)
- Next: Zjef picks a direction, then the rename.

## 2026-12-08: new name Onefold chosen, three logo directions in Figma
- What: Zjef found "Blok" not professional and not catchy. He wanted a name that says everything in one place, school, work, organised, clean and custom, in English or invented. 15 names were looked up on the web, 7 were proposed, Zjef picked **Onefold** (one + fold: everything folded into one). Dropped because a near-identical app exists: Homeroom, Dayboard, Dayfold, Kanso, Trove, Stow. The Figma file got a section "6. Naam en logo: Onefold (kies A, B of C)" on the current design page with three logo directions, each as a component (app icon at 256, 32 and 16 px, on a dark and a light taskbar, and as a mark in the sidebar and title bar): A open vouw (a sheet folded once, like an open notebook), B the O with a folded corner, C a check made from one folded strip.
- Why: job 2 of `docs/product/fable-prompt.md`.
- Limits: one or two web searches per name is not a trademark check. BOIP and EUIPO must be checked before selling. Domain names and the Microsoft Store were not looked up. The only other "Onefold" found is a small web framework for developers on Product Hunt.
- Not done yet: nothing is renamed in the code. The app is still called Blok everywhere.
- Files: CLAUDE.md, REPORT.md (and the Figma file)
- Next: Zjef picks a logo direction. Then the rename (`APP_NAME`, `productName`, window titles, `package.json`, workflow artifact, Task Scheduler tasks, icons) with a decision record. The identifier stays.

## 2026-12-08: app check Rust part, and the state after all fixes
- What: the database no longer gets a write at every open (`user_version` is only written after a real migration), so a question from the window does not have to wait for the background sync anymore (part of B3 and G5). All Tauri commands except the one that stores the photo carry `#[tauri::command(async)]` and run on a worker thread, not the main thread (B2, G6). Database errors a user can meet (busy, disk full, no access, damaged file) and network errors are plain Dutch, without English names like "TimedOut" (V7). The status texts say "bijwerken mislukt" and "Nog niet bijgewerkt" (V4). `docs/product/app-check.md` got a section "Stand na de fixes" with a table per point, the weight after the fixes (frontend 454 KB became 365 KB) and a list of what Zjef still has to try in the real app. `CLAUDE.md` holds the new rules.
- Choice: one shared database connection (G5 as first proposed) is not built. After removing the write the gain is small, and it cannot be checked without the real app.
- Not done, on purpose: CSP (B6) and the release measurements wait for the build of job 2. V3 and V10 wait for the new Start page (job 4), V5 and V12 for the icons (job 3), the old names in `package.json` for the new name (job 2). G2, G9 and G10 are open.
- Check: `cargo test` 159 passed (one new test for the network texts), `cargo clippy --all-targets` without warnings, svelte-check 0 errors, `npm run build` works. The Tauri app itself was not started: the async commands compile but were not tried in the window.
- Files: src/crates/hub-core/src/{store, fetch, status}.rs, src/app/src-tauri/src/lib.rs, src/app/src/lib/dev/mock.ts, docs/product/app-check.md, CLAUDE.md, REPORT.md
- Next: Zjef tries the app (`npm run tauri dev`). Then job 2: name and logo.

## 2026-12-08: app check group E (part), Start cards cut nothing off
- What: the card Vandaag shows two lessons, or one lesson and "en nog N" when there are more (K2). The card Canvas shows three deadlines and "en nog N" (K3). A folder with more than six links scrolls inside its card, so no link and no "Toevoegen" falls outside (K5). Without a linked Canvas or Outlook agenda the card shows a button "Canvas koppelen" or "Outlook koppelen" that opens the guide, in place of "Niets in te leveren" (V1).
- Not done: own activities in the card Vandaag (V3), the gaps in the grid (V10) and a nicer folder view. Those belong to the new Start page of job 4.
- Check: svelte-check 0 errors. Browser with demo scenarios `many`, `empty` and `full` (with the clock set to 08:00): no cut line in the cards, the folder with 8 links scrolls, both connect buttons show.
- Files: src/app/src/lib/StartPage.svelte, src/app/src/routes/+page.svelte, REPORT.md
- Next: the Rust parts (one database connection, async commands, Dutch error texts), with one `cargo test`.

## 2026-12-08: app check group H, one set of words and one window style
- What: the app says "bijwerken" everywhere in the window ("Nu bijwerken", "Bezig met bijwerken...", "Klik om nu bij te werken") and "aanpassen" in place of "wijzigen" ("Agenda aanpassen", "Sjabloon aanpassen", button "Aanpassen") (V4). The windows "Agenda aanpassen" and the guide, and the buttons of the welcome screen, now use the shared classes from `theme.css` (`.dialog`, `.dialog-head`, `.form-row`, `.input`, `.btn`, `.text-btn`), and the Week/Maand switch uses `.seg` (V6). About 250 lines of copied CSS are gone. In "Agenda aanpassen" the placeholder is short and the known part of the link stands in the hint. Unused icons `star`, `globe` and `repeat` and the function `hostname()` are removed (B7).
- Not done here: the status texts from Rust ("sync mislukt", "Nog niet gesynct") change with the Rust part. The reset colour icon (V5) and the lock emoji (V12) wait for the icon set of job 3.
- Check: svelte-check 0 errors. Seen in the browser with demo data: "Agenda aanpassen", the guide (step with picture and last step), the welcome screen.
- Files: src/app/src/lib/{FeedDialog, GuideDialog, WelcomeScreen, TemplateDialog, SettingsPage, Sidebar, Icon}.svelte, src/app/src/lib/format.ts, src/app/src/routes/+page.svelte, REPORT.md
- Next: the part of group E that needs no new design.

## 2026-12-08: app check group F, keyboard and accessibility
- What: new action `use:modal` (`lib/modal.ts`) on every window and on the popover (K7). It moves the focus into the window (to the field with autofocus when there is one), keeps Tab inside, closes on Escape, sets `role="dialog"` and `aria-modal`, switches the app behind it off with `inert`, and gives the focus back to the button you came from. The own Escape handlers per window are gone. A click next to a window no longer closes it once you typed something (V9). The search fields on Start and in Instellingen show a focus ring (B1). The roles `menu` and `menuitem` are removed, because those menus are plain lists of buttons. New colours `--accent-text` (#0068d9, 5.3:1 on white, for small blue text) and `--placeholder` (#767679, 4.5:1, also for the search fields), and the source line in the popover uses `--label-2`.
- Why: with the keyboard the focus stayed behind the window, Tab walked through the page behind it, and blue 12 px text and placeholders were below the contrast norm.
- Choice: `inert` plus a small action in place of the HTML `<dialog>` element. It keeps the markup and CSS of the windows as they are, so less can break without a check in the real app.
- Check: svelte-check 0 errors. Browser with demo data: focus in the title field, Tab and Shift+Tab wrap, Escape closes the date picker first and the window after, focus returns to the + button and to the event block, popover to "Aanpassen" keeps the app switched off and frees it at the end.
- Files: src/app/src/lib/modal.ts, src/app/src/lib/{ActivityDialog, LinkDialog, TemplateDialog, FeedDialog, GuideDialog, EventPopover, DateField, SettingsPage, StartPage, WelcomeScreen}.svelte, src/app/src/lib/theme.css, src/app/src/routes/+page.svelte, REPORT.md
- Next: group H (words and one window style).

## 2026-12-08: app check group D, narrow week and month view
- What: in the week view the deadline flags drop to a second line when they do not fit next to the date, and a narrow column shows 2 flags plus "+N" in place of 3 (K8). The month view measures its height and counts how many lines fit in a day cell: it shows what fits and always keeps "+N meer" visible, or "N gepland" when only one line fits (K9).
- Why: at 900 x 560 the flags and "+2" were cut off in 81 px columns, and the third line and "+N meer" fell out of 67 px month rows.
- Check: svelte-check 0 errors. Browser with demo scenario `many` at 900 x 560 and 1200 x 720: no flag, "+N" or month line outside its cell.
- Files: src/app/src/lib/{WeekGrid, MonthGrid}.svelte, REPORT.md
- Next: group F (keyboard and accessibility).

## 2026-12-08: app check group G, weight
- What: a chosen background photo is shrunk in the window to a JPEG of at most 1920 px before Rust stores it (`lib/photo.ts`, G1). A stored photo above 2 MB is shrunk once at start, and the chosen background (Effen or foto) is kept. A JPEG that is already small enough is never encoded again. The minute timer stops while the window is hidden and ticks once when it comes back (G3). Weeks are cached per offset, so the agenda, the deadlines and Start share one `load_week` in place of four, and a week you already saw needs no call (G4). The cache is cleared after every change, after a sync and at a new day (the app now also reloads at midnight). Weeks and months use `$state.raw`. On Windows only the NSIS installer is built (G8). The six guide pictures are WebP now: 210 KB became 112 KB (G7).
- Why: the lightweight rule. The old photo was 5.78 MB on disk and about 26.6 MB decoded, loaded at every start.
- Not done: G2 (blur the photo once, changes decision 0004), G5 and G6 (Rust, come with the Rust part), G9 and G10 (need a release build to measure, at the rename build).
- Check: svelte-check 0 errors. Browser with demo data: going to the agenda and back gives 0 `load_week` calls, two weeks ahead gives 1. A 3000 x 2000 PNG came out as a 1920 x 1280 JPEG, a second pass returned the same bytes, wrong bytes come back untouched. Not seen in the real app: the one-time shrink of Zjef's stored photo, and whether a minimised Tauri window reports itself as hidden (if not, the timer just keeps running as before).
- Files: src/app/src/lib/{photo.ts, ticker.ts, guide.ts, SettingsPage.svelte}, src/app/src/routes/+page.svelte, src/app/static/guide/*.webp, src/app/src-tauri/tauri.windows.conf.json, REPORT.md
- Next: group D (narrow week and month view).

## 2026-12-08: app check group C, at most 5 favourites in the sidebar
- What: the sidebar shows at most 5 favourites (K4, V2, Zjef's choice). In the link window the box "Ook in de zijbalk tonen" is off with a short note when the sidebar is full. A link that is already there can still be taken out. The middle of the sidebar (deadlines and favourites) is one scroll area, so Instellingen and the status line always stay in view, and the deadlines keep room for about two items in a low window.
- Why: with many favourites the sidebar was 887 px high in a 528 px window and Instellingen fell out of the window.
- Check: svelte-check 0 errors. Browser with demo scenario `many` (8 favourites): 5 shown, status line at 548 of 560 px, deadlines 96 px at 560 high and 227 px at 720 high.
- Files: src/app/src/lib/{Sidebar, LinkDialog}.svelte, src/app/src/routes/+page.svelte, REPORT.md
- Next: group G (weight).

## 2026-12-08: app check group B, error messages stay
- What: an error from the page no longer disappears when any other command succeeds (K1). The page remembers which command failed and clears the message only when that command works again or when you close it. A closed message does not come back every minute while it is the same error. The message is a small bar at the bottom of the window, outside `.app`, so it also shows in Instellingen and on the welcome screen. One `sentence()` in `format.ts` replaces the five copies in the dialogs, and the link window uses it too (part of V7). The Dutch wording of database and network errors comes with the Rust part.
- Why: a failed sync showed nothing: the next successful call wiped the message within the same second.
- Check: svelte-check 0 errors. Browser with demo scenario `syncfail`: the message stays after other calls, is visible in Instellingen and closes with its button.
- Files: src/app/src/routes/+page.svelte, src/app/src/lib/format.ts, src/app/src/lib/{ActivityDialog, FeedDialog, GuideDialog, LinkDialog, SettingsPage, TemplateDialog}.svelte, REPORT.md
- Next: group C (favourites in the sidebar).

## 2026-12-08: app check group A, small fixes
- What: ten small points of `docs/product/app-check.md`. The guide picture keeps its size in a low window, so the markings point at the right button again (K6). On Start the menu "Kaart toevoegen" and the search results close with a click next to them, and Escape closes the menu first and the edit mode after (K10). The minus buttons of the first column are no longer cut off (K11). "Start is leeg" only shows once the layout is loaded (K12). The date field says "Kies datum" on one line and the calendar height follows the number of weeks, so it opens above the field only when it does not fit below (K13). "08:30 · B204" has its space back (K14). A link from the popover that fails to open shows the error (K15). The clock and the red line tick on the minute itself through `lib/ticker.ts` (K16). The hint in "Agenda aanpassen" is a plain sentence (V8). The window stays empty until the app knows the background and whether the welcome screen is needed, so nothing flashes at start (V11).
- Why: Zjef chose to fix all groups. These are the certain ones without a design choice.
- Check: svelte-check 0 errors. Tried in the browser with demo data at 900 x 560: menu and search (Escape, click outside), minus buttons, welcome scenario, week blocks, date field, guide picture 376 px high. Not seen in the real app yet: the start without a flash with a real photo.
- Files: src/app/src/lib/{StartPage, EventPopover, DateField, GuideDialog, FeedDialog, WeekGrid}.svelte, src/app/src/lib/ticker.ts, src/app/src/routes/+page.svelte, REPORT.md
- Next: group B (error messages).

## 2026-12-08: demo data for the dev server
- What: `npm run dev` in a normal browser (no Tauri) now loads made-up demo data from `src/app/src/lib/dev/mock.ts`, with scenarios through `?demo=` (full, late, many, empty, welcome, failed, syncfail, savefail). `+layout.ts` loads it only in dev and only when Tauri is missing. `.claude/launch.json` starts the Vite server as preview "blok-frontend". Zjef chose to fix all groups of the app check, with at most 5 favourites in the sidebar.
- Why: point B9 of the app check. Screens, sizes and empty states can be checked without a heavy Rust build, also for the next jobs.
- Check: svelte-check 0 errors, and the build holds no demo data (searched for it in `build/`).
- Files: src/app/src/lib/dev/mock.ts, src/app/src/routes/+layout.ts, .claude/launch.json, CLAUDE.md, REPORT.md
- Next: fix groups A to H, then the Rust parts.

## 2026-12-08: Fable job 1, app check and weight baseline (list only)
- What: `docs/product/app-check.md` lists 16 broken points, 13 confusing ones and 10 improvements, each with place, what was seen, why it matters and a proposal, plus a section "Gewicht" with a baseline, what runs on a timer, and 10 saving proposals. Nothing is fixed yet. Checked by reading all the code and by running the frontend in Claude's built-in browser on the running dev server (`localhost:1420`) with made-up demo data in place of Rust, at 1200 x 720 and 900 x 560. Main findings: errors vanish at once (a failed sync shows nothing), many favourites push Instellingen out of the sidebar, the guide marks the wrong button in a small window, the cards Vandaag and Canvas cut off their content. Weight: frontend 454 KB, release exe 8.80 MB, NSIS setup 2.89 MB, Mac artifact 7.41 MB, background photo 5.78 MB on disk and about 26.6 MB decoded, dev app about 400 MB working set.
- Why: job 1 of `docs/product/fable-prompt.md`. Problems found now do not disappear under the new name, icons and Start page.
- Not measured: memory and start time of a release build, the duration of `hub-app --sync`, and the exe after the Start page (needs a heavy release build and the installed app, so Zjef's OK).
- Files: docs/product/app-check.md, CLAUDE.md, REPORT.md
- Next: Zjef picks the groups (A to I in the file). Then fix one group per commit, and go on with job 2 (name and logo).

## 2026-12-08: Fable prompt extended
- What: `docs/product/fable-prompt.md` now gives Fable five jobs in order: an overall check of the app (with a weight baseline in `docs/product/app-check.md`), a new name and logo (Zjef picks, identifier stays, old Task Scheduler tasks replaced like in decision 0006), an own icon set, a more professional Start page (proposals in Figma first), and animations last. New rule for every job: keep the app as lightweight as possible (fast start, low memory and CPU, small installer, no new packages without OK).
- Why: Zjef asked to add these to the Fable prompt, and that the app has to be as light as possible.
- Files: docs/product/fable-prompt.md, CLAUDE.md, REPORT.md
- Next: start a Fable session with the prompt.

## 2026-12-08: app check of the new design, fixes
- What: `cargo test` (158 tests) and clippy pass on Windows. Checked in the dev app: Start with real data, edit mode, Kaart toevoegen, link edit, Instellingen v2 with search, sjabloon window, Nieuwe activiteit with "Bewaar als sjabloon", popover, delete. Fixes: dragging cards on Start now uses pointer events instead of HTML drag and drop (that did not start in the Windows WebView), so `dragDropEnabled` is back to the default. Date and times in Nieuwe activiteit fit on one line again. Time fields in the sjabloon window no longer cut off "22:00". The popover does not repeat the title as subtitle, and the colour reset is a small icon so the dots stay on one line. A sjabloon made with "Bewaar als sjabloon" now shows in Instellingen right away. Text buttons do not wrap.
- Why: the first check of the build in the running app.
- Files: src/app/src/lib/{StartPage.svelte, ActivityDialog.svelte, TemplateDialog.svelte, EventPopover.svelte, theme.css}, src/app/src/routes/+page.svelte, src/app/src-tauri/tauri.conf.json, src/app/src-tauri/tauri.windows.conf.json, docs/decisions/0008-start-page-and-settings.md, CLAUDE.md
- Next: Zjef looks at it himself, then a Fable session with `docs/product/fable-prompt.md`.

## 2026-12-08: build the current design (Start, Instellingen v2, dialogs, popover)
- What: the Figma page "★ Blok, huidig ontwerp" is built in Svelte, still without animations. The sidebar has Start and Agenda (deadlines only on Agenda). New Start page: greeting, date, link search, a quiet pencil, and cards Canvas (next deadlines), Vandaag (today's Outlook lessons), Klok, Foto, links and folders in a 12 column grid. Edit mode: drag and drop, minus to remove, arrow keys and Delete, and "Kaart toevoegen". The order is saved as `start_layout`. Instellingen v2 has its own navigation with search (Algemeen, Weergave, Agenda's, Sjablonen, Over Blok). New dialogs LinkDialog and TemplateDialog, and ActivityDialog and EventPopover in the calm structure from Figma ("Bewaar als sjabloon", "Meer" with "Sjablonen beheren", "+ Notitie toevoegen", delete from the dialog). Shared styles for buttons, fields and dialogs are in `theme.css`, with motion tokens for later. The pages Links and Templates are removed. Rust: `update_link`, `start_layout` and `set_start_layout` with tests. Tauri: `dragDropEnabled: false` so HTML drag and drop works on Windows. Plan and prompt for Fable (animations) in `docs/product/fable-prompt.md`.
- Why: Zjef approved the current design and wants it built first, with Fable doing the animations afterwards. Decision 0008.
- Check: svelte-check passes (0 errors, 0 warnings). The Rust part and the app itself are not checked yet on Windows: `cargo test` and `npm run tauri dev` need Zjef's OK. The Mac build on GitHub runs the hub-core tests and clippy on this push.
- Files: src/crates/hub-core/src/store.rs, src/app/src-tauri/src/lib.rs, src/app/src-tauri/tauri.conf.json, src/app/src-tauri/tauri.windows.conf.json, src/app/src/lib/{theme.css, types.ts, Icon.svelte, Sidebar.svelte, SettingsPage.svelte, StartPage.svelte, start.ts, LinkDialog.svelte, TemplateDialog.svelte, ActivityDialog.svelte, EventPopover.svelte, DateField.svelte}, src/app/src/routes/+page.svelte, removed LinksPage.svelte and TemplatesPage.svelte, docs/decisions/0008-start-page-and-settings.md, docs/product/fable-prompt.md, CLAUDE.md
- Next: Zjef runs or allows `cargo test` and `npm run tauri dev` and checks the app. Then a Fable session with the prompt.

## 2026-12-08: Figma, cleaner activity and sjabloon dialogs
- What: section "3. Activiteiten en sjablonen" is redesigned with one structure for all 6 dialogs. The header is a title and ×. Under it comes one row of sjabloon chips (3 shown plus "Meer ▾", which also holds "Sjablonen beheren"). The form has grey labels on the left and white fields with a thin border on the right. "Wanneer" is one line with the date, from and to, with "Hele dag" and "Elke week" under it, and "tot en met" only when repeating. Notitie is a link "+ Notitie toevoegen" until you need it. The footer holds "Bewaar als sjabloon" on the left (or "Verwijderen" when editing) and Annuleren and Toevoegen/Bewaren on the right. Every dialog has the same field order: what, when, where, extra, note. "Verzamelen" is one time, not a range.
- Why: Zjef asked if the dialogs were clean and clear enough. They were not: the chips took three rows, the grey boxes and labels above every field made them long, the order differed per type, and the big empty note box was always there.
- Files: REPORT.md (Figma only otherwise)
- Next: build the current design in Svelte.

## 2026-12-08: Figma, calm popovers
- What: the popovers in section "2. Agenda" of "★ Blok, huidig ontwerp" are redesigned with one shared structure. The header has a colour bar, title, grey subtitle and ×. Below it comes the "when" line, then a short list of details with grey labels (Lokaal, Docent, Locatie), the colour as a detail row with small dots, and one action row at the bottom with quiet grey buttons and a trash icon on the right. Overlap is a soft orange notice with "Voorrang geven". Deleting a repeating activity is a short question in the popover itself. There are 4 frames: les, activiteit, overlapt, verwijderen. The old copies were removed from the current page, and the originals stay in the archive.
- Why: Zjef found the old popovers too messy: big red buttons, caps headings, buttons spread over several rows.
- Files: REPORT.md (Figma only otherwise)
- Next: build the current design in Svelte.

## 2026-12-08: Figma file cleaned up, one page with the current design
- What: new first page "★ Blok, huidig ontwerp" with only the newest version of every screen, in 5 sections: 1. Start, 2. Agenda, 3. Activiteiten en sjablonen, 4. Agenda's koppelen, 5. Instellingen. A short text at the top explains the page. All older pages are renamed "Archief · Round N: ..." and nothing was deleted. The components still live on the archive pages.
- New screens for parts that only had an old version: "Agenda, week" and "Agenda, maand" in the Start v5 style. They have the sidebar Start and Agenda, deadlines per day in the sidebar like the app, favourites, and the status line at the bottom. Also added: a calm popover "Kaart toevoegen" in the edit mode, the screen "Instellingen, Over Blok", and the welcome screen on the same colour background. In all activity dialogs "Template" is now "Sjabloon".
- Why: Zjef asked to clean up the whole Figma file and make clear which designs are the new ones.
- Files: REPORT.md, CLAUDE.md (Figma only otherwise)
- Next: build the current design in Svelte.

## 2026-12-08: Figma round 7, structured Instellingen
- What: new page "Round 7: instellingen" with 5 frames ("Instellingen v2, ..."). Instellingen gets its own navigation in place of the app sidebar: "‹ Terug", the title, a search field "Zoek in instellingen", and the categories Algemeen, Weergave, Agenda's and Sjablonen, with "Over Blok" at the bottom. On the right, each category is a calm grouped list with small uppercase group titles. Rows have a title, an optional grey hint and a control on the right (switch, choice or ›). Sjablonen and Agenda's are rows with a colour dot and ›, so there are no big Wijzigen buttons. While searching, the categories without results fade and the results show per category with the matching word in blue.
- Why: Zjef wants Instellingen more subtle and professional, ready for many settings later. A list of categories with search grows without getting busy, like the settings in macOS, Windows or Linear.
- Files: REPORT.md, CLAUDE.md (Figma only otherwise)
- Next: build round 5 v5, round 6 and round 7 in Svelte.

## 2026-12-08: Figma round 6, templates without their own tab
- What: the Templates tab goes away and templates are now called "sjablonen". New Figma page "Round 6: sjablonen". "Nieuwe activiteit: bewaren als sjabloon" adds a checkbox "Bewaar als sjabloon" with a colour row, and the link "Beheren". "Sjabloon wijzigen" is a small dialog with Soort, Naam, Van, Tot, Locatie, Kleur and Verwijderen. "Instellingen, sjablonen" has a card "Sjablonen" under Agenda's, with a Wijzigen button per sjabloon and "+ Sjabloon toevoegen". The sidebar is now only Start and Agenda, plus Instellingen. On page "Round 5: links", Hub v5 lost its Templates item, and "Hub v5, bewerkmodus" is the calm edit mode: dashed card edges, a small minus per card, and the search replaced by one hint line with "+ Kaart toevoegen" and "Klaar".
- Why: Zjef approved the calm v5 and did not want a separate Templates tab, because more features follow. New rule for the layout: the sidebar holds only places you look at. Things you set up once go in Instellingen, actions sit where you use them, and later the Ctrl K search can run commands.
- Files: REPORT.md, CLAUDE.md (Figma only otherwise)
- Next: build the start page (v5 plus edit mode) and the sjablonen changes in Svelte.

## 2026-12-08: Figma round 5c, live cards, edit mode and a calm Hub v5
- What: Hub v4 got content in the big cards (Canvas card with the next tasks, Outlook card with today's lessons), a clock card and a photo card, and a subtle pencil button next to the search. New frames "Hub v4, bewerkmodus" (cards wobble-ready with drag handles and remove buttons, panel "Kaart toevoegen") and "Hub v5 (rustig)": the same layout stripped down. Only a greeting and date at the top, no number badges, small favourites show only their name and fill one row, the clock shows only the time and the week, the photo only one caption, folders without counts.
- Why: Zjef asked what fills the big cards, wanted a clock and a photo card and a drag and drop edit mode. After that he found v4 too busy and sophisticated, so v5 is the calm version to compare with.
- Files: REPORT.md, CLAUDE.md (Figma only otherwise)
- Next: Zjef picks v5 (or says what to change), the edit mode gets the same calm style, then the build in Svelte.

## 2026-12-08: Figma round 5b, Hub v4 as the start page
- What: frame "Hub v4 (light)" on page "Round 5: links". The Links page becomes the start page "Start": a glass card "Vandaag" (greeting, date, search with Ctrl K, next lesson, next deadline, work shift), favourites as a colourful bento grid (first one big, cards show agenda info like "3 taken deze week", keys 1 to 6), a dashed card to add a link, and groups as folders with app icons like on a phone. Everything sits in glass cards over the own photo or a colour gradient, no text directly on the background (decision 0004). A note lists the places for animations later (entrance, hover tilt and shine, live countdown, folder zoom).
- Why: Zjef found v3 too clean and boring. The page must be the hub you keep open, with cards, and exciting to use. Animations follow later with Fable.
- Files: REPORT.md, CLAUDE.md (Figma only otherwise)
- Next: Zjef approves, then the build in Svelte.

## 2026-12-08: Figma round 5, Links page redesign
- What: new Figma page "Round 5: links" with "Links v3 (light)": favourites as big coloured tiles at the top (keys 1 to 5 open them), one big search bar (Ctrl K, paste an address to add it), filter pills per group with counts, each group as a card with its colour and a + button, links as compact rows (logo, name, site, star, arrow). Built with the file's variables and text styles, made-up demo data.
- Why: Zjef found the Links page plain and wants it more interesting before the MVP is finished.
- Files: REPORT.md, CLAUDE.md (Figma only otherwise)
- Next: Zjef approves the design, then Claude builds it in Svelte.

## 2026-12-08: Switch "Blok openen als je je aanmeldt" in Instellingen
- What: new card "Opstarten" in Instellingen with a switch, off by default. On Windows it registers Task Scheduler task "Blok openen bij aanmelden" (logon trigger for the current user only, 30 seconds delay, normal priority, no time limit, not stopped on battery). On macOS a LaunchAgent `be.zschaeken.studenthub.open` with RunAtLoad, written but not loaded, so it does not open a second copy right away. On every start the installed app re-registers the task, so it follows the app when it moves. Dev builds leave it alone.
- Code: `hub-core/src/login.rs` (task XML and plist, with tests), the Task Scheduler and launchd helpers moved from `schedule.rs` to `hub-core/src/tasks.rs` so both switches share them. Commands `load_open_at_login` and `set_open_at_login`.
- Why: Zjef asked if Blok opens on start-up. It did not, only the hourly sync runs without a window. He wants it as an option.
- Alternatives: the registry Run key or the Startup folder is the usual way, but writes from a program started by Claude end up in the hidden MSIX copy, so it could not be tested from here. The Task Scheduler is already used for the sync and supports a delay after logon.
- Checked: Windows release build and installer (`Blok_0.1.0_x64-setup.exe`, 2.76 MB) compile without errors, Mac build passed (run 48117096972, 156 tests, clippy, universal .dmg as artifact `student-hub-mac`). The switch itself is not tried yet on Windows or macOS. The installer was started through `explorer.exe`, Zjef finishes it.
- Files: src/crates/hub-core/src/{login.rs,tasks.rs,schedule.rs,lib.rs}, src/app/src-tauri/src/lib.rs, src/app/src/lib/SettingsPage.svelte, CLAUDE.md, REPORT.md

## 2026-12-08: Agenda's koppelen checked in the dev app, status in the card refreshes
- What: checked in the running dev app: the Agenda's card shows the imported Canvas and Outlook links with status, the add window, all 4 Outlook guide steps (screenshots and amber markings in the right place) and the error for a wrong link ("Dit is een Canvas-link..."). Fix: the card now refreshes its status every minute like the sidebar (it kept saying "net nu").
- Not checked yet: the Canvas guide, the edit window, the welcome screen (only shows without agenda's) and a real add with sync.
- Files: src/app/src/routes/+page.svelte, REPORT.md, CLAUDE.md

## 2026-12-08: Agenda's koppelen in the app (guide, Instellingen, welcome screen)
- What: agenda links moved from `settings.toml` to a table `feeds` in the database (schema version 8, decision 0007). New `hub-core/src/feeds.rs` checks names and links (https only, webcal becomes https, Outlook HTML link becomes ICS, a clear message for a link of the wrong kind, never the link itself in an error). The store can add, rename (events, status and choices move along), delete and import old links once. Old links in `settings.toml` are copied on the first start, the file now only holds the sync interval. The sync and `hub-sync` read the database.
- App: Instellingen has a card "Agenda's" (one row per agenda with status, Wijzigen, + Agenda toevoegen). The add window lets you choose Canvas, Outlook or Andere agenda and then shows the guide: the blurred screenshots from Figma round 4 with amber markings, the step texts and a paste field on the last step. Outlook step 1 has a button to the Outlook settings page. The edit window hides the link (Toon on request), has "Hoe vind ik deze link?" and Verwijderen with a confirmation. On the first start without agenda's a welcome screen shows the guides one after the other ("Later" skips it). After every change the app syncs at once, so you see if the link works.
- Images: the 6 blurred screenshots are cropped and stored in `src/app/static/guide/`. They show only the Thomas More logo and the Outlook and Canvas menus, no names, courses or links.
- Why: users had to paste links in a hidden text file. Zjef wants a professional guide and a place to change and add links.
- Checked: svelte-check 0 errors. Mac build passed (run 48093461378): 152 hub-core tests (new ones for links, names, rename, delete, import, onboarding), clippy and the app build. Not compiled or checked in the running app on Windows yet.
- Files: src/crates/hub-core/src/{feeds.rs,lib.rs,settings.rs,store.rs,sync.rs}, src/crates/hub-sync/src/main.rs, src/app/src-tauri/src/lib.rs, src/app/src/lib/{GuideDialog,FeedDialog,WelcomeScreen,SettingsPage}.svelte, src/app/src/lib/{guide.ts,types.ts}, src/app/src/routes/+page.svelte, src/app/static/guide/*, docs/decisions/0007-feeds-in-database.md, docs/product/{hub-foundation.md,mac-tester-guide.md}, src/README.md, CLAUDE.md
- Next: check in the running app (needs `npm run tauri dev`), then a new installer for the installed app.

## 2026-12-08: Blok installed on Zjef's laptop, dev builds leave the task alone
- What: release installer built (`npm run tauri build -- --bundles nsis`, `Blok_0.1.0_x64-setup.exe`, 2.6 MB) and installed per user in `%LOCALAPPDATA%\Blok`, with a desktop shortcut `Blok.lnk` and a Start menu entry. On its first start the installed app moved the task "Blok bijwerken" to its own exe. A dev build (`debug_assertions`) no longer re-registers the task on start, so `tauri dev` cannot take it back to `target\debug`.
- Why: Zjef wants to start Blok from the desktop. The dev version only works while `tauri dev` runs.
- How: the installer was started through `explorer.exe`, because a program started from Claude (MSIX) would install into the hidden Claude folder.
- Checked: the shortcut points to `%LOCALAPPDATA%\Blok\hub-app.exe` and the file exists, Blok runs from there, the task XML points to the same exe. The dev-build change is not compiled locally: the Mac build checks it.
- Files: src/app/src-tauri/src/lib.rs, CLAUDE.md, REPORT.md

## 2026-12-08: Figma round 4, guide to find agenda links and Instellingen > Agenda's
- What: new Figma page "Round 4: agenda's koppelen" with 7 guide windows (Canvas 2 steps, Outlook 4 steps, Andere agenda 1 step) built on real, blurred screenshots, an Instellingen screen with an "Agenda's" card, dialogs to add (choose the kind) and change a link, and a first-start screen "Welkom bij Blok". Details in `docs/product/hub-foundation.md`.
- Why: Zjef wants users to find their ICS links without help, and to change or add agenda links in the app instead of in `settings.toml`.
- Privacy: the screenshots were taken in Zjef's Chrome. Names, courses, events and both feed links were blurred on the page before each screenshot, the unblurred temporary images were deleted. Nothing was published or changed in Canvas or Outlook. The images are only in Figma, not in the repo.
- Files: docs/product/hub-foundation.md, REPORT.md
- Next: Zjef checks the design, then the build in Svelte and Rust.

## 2026-12-08: Clippy fix in favicon.rs
- What: the icon ranking uses `sort_by_key` with `Reverse` instead of `sort_by`. Same order, still stable.
- Why: the Mac build after the Blok commit failed on clippy (`unnecessary_sort_by`, warnings are errors there). The 139 tests in that build passed.
- Checked: the Mac build after this push passed (139 tests, clippy with `-D warnings`, `Blok_0.1.0_universal.dmg` of 6.7 MB).
- Files: src/crates/hub-core/src/favicon.rs, REPORT.md

## 2026-12-08: Name Blok, new logo, acrylic title bar and website logos for links
- What: the app is called **Blok** (decision 0006) with a new logo: four week blocks on an indigo to blue square, one amber block for a deadline. App icons are made from `icons/logo.svg`. On Windows the app draws its own title bar, so the acrylic runs up to the top edge (Windows 11 buttons, drag, double-click to maximize). Links get the logo of their website automatically: the app asks only the site root for its `<link rel="icon">` tags (sharpest first), falls back to `/favicon.ico`, checks the first bytes that it is really an image, and stores it in the database (schema version 7). No logo found: the letter tile stays and the app tries again after 7 days. The Task Scheduler task is now "Blok bijwerken", the old task is replaced on the next start.
- Why: Zjef asked for an acrylic top bar, automatic link logos, and a professional name and logo for the audience (students in Flanders). "Blok" means time blocks and "blokken" (studying for exams). Only the site root is requested because a link can contain a token.
- Checked: `npm run check` (0 errors), the running `tauri dev` rebuilt the Rust part without errors or warnings. In the app: the title bar is acrylic, maximize and double-click restore work, a new GitHub link got its logo within a few seconds (test link removed after), the existing favourite got its logo too. Task "Blok bijwerken" exists and "Student Hub bijwerken" is gone. New Rust tests (favicon parsing, base64, icon storage, task name) run on macOS in the Mac build after this push. Trademark check (BOIP, EUIPO) not done.
- Files: src/crates/hub-core/src/{favicon,fetch,links,store,schedule,settings,lib}.rs, src/crates/hub-core/Cargo.toml, src/crates/hub-sync/Cargo.toml, src/app/src-tauri/src/lib.rs, src/app/src-tauri/{tauri.conf.json,tauri.windows.conf.json,capabilities/default.json,icons/*}, src/app/src/app.html, src/app/src/lib/{TitleBar,Logo,Sidebar,LinksPage,SettingsPage}.svelte, src/app/src/lib/{brand,types}.ts, src/app/src/lib/theme.css, src/app/src/routes/+page.svelte, .github/workflows/mac-build.yml, docs/decisions/{0004,0005,0006}*.md, docs/product/{hub-foundation,mac-tester-guide}.md, README.md, CLAUDE.md, REPORT.md
- Next: Zjef checks the name and logo. Step 8 (Figma design for the template screens) is still open.

## 2026-12-08: Choice Zacht or Duidelijk for the photo
- What: Instellingen has a second switch under the photo: Zacht (as before) or Duidelijk. Duidelijk uses less blur (14 instead of 40 px), less white over the photo and no separate content layer, with whiter cards and darker grey text to keep it readable. Stored as `photo_style` in table `preferences` (`PhotoStyle` in `appearance.rs`, with tests).
- Why: Zjef liked the readable version but could not tell what was on his photo. Two tested styles instead of a slider, because every style must stay readable and a slider has in-between values nobody checked.
- Checked: `npm run check` (0 errors), the running `tauri dev` rebuilt the Rust part without errors. In the app with Zjef's own photo: Duidelijk shows the photo clearly, and Agenda, sidebar and Instellingen stay readable. Zacht looks the same as before. Mac build after this push passed (131 tests, clippy with `-D warnings`, dmg). The build for the previous commit was cancelled by this newer one. The app is left on Duidelijk.
- Files: src/crates/hub-core/src/{appearance,store}.rs, src/app/src-tauri/src/lib.rs, src/app/src/lib/{SettingsPage.svelte,theme.css,types.ts}, src/app/src/routes/+page.svelte, docs/decisions/0004-glass-background.md, docs/product/hub-foundation.md, CLAUDE.md, REPORT.md

## 2026-12-08: Photo background readable with fixed acrylic layers, slider removed
- What: Zjef tried his own photo and text on it was not readable (page titles, the empty Links page). The glass is now built like a Windows 11 app: the photo with a fixed 20 % white layer, one acrylic layer over the whole window (noise and tint 68 %, blur 40 px), the sidebar directly on it, the content on a lighter layer (white 50 %) with a rounded corner, cards at white 78 %. Grey text is darker in photo mode. The "Leesbaarheid" slider is gone everywhere: Svelte, `glassLevels`, and `readability` in `Appearance` and the store.
- Why: no text may sit directly on a busy photo, and Zjef wants fixed values instead of a slider. One blur for the whole window instead of one per card also costs less graphics power.
- Checked: `npm run check` (0 errors). The running `tauri dev` rebuilt the Rust part without errors. In the app with Zjef's own photo: Agenda, Links (empty state) and Instellingen are readable. Rust tests: run on macOS in the Mac build after this push, not locally.
- Files: src/app/src/lib/theme.css, src/app/src/routes/+page.svelte, src/app/src/lib/{SettingsPage,Sidebar,LinksPage,TemplatesPage,MonthGrid,WeekGrid}.svelte, src/app/src/lib/{format,types}.ts, src/crates/hub-core/src/{appearance,store}.rs, src/app/src-tauri/src/lib.rs, docs/decisions/0004-glass-background.md, docs/product/hub-foundation.md, CLAUDE.md, REPORT.md

## 2026-12-08: Glass gets the Windows Acrylic look
- What: in photo mode, the sidebar and big panels now have three layers like Windows Acrylic: blur, a light grey-blue tint and a fine noise texture (SVG in `theme.css`, black and white specks at 7 % opacity). Saturation of the blur goes from 1.2 to 1.25.
- Why: Zjef wants the glass to be acrylic. He chose the acrylic look over his own photo, not the real Windows effect (that one needs a transparent window, has no own photo, and according to the Tauri docs lags when you drag the window on Windows 11).
- Checked: `npm run check` (0 errors). Old and new glass side by side in a test page over the made-up test photo: with 5 % noise and normal contrast you saw no grain, only grey, so the noise got 3 times more contrast. Not yet checked in the app itself, because `tauri dev` was closed.
- Files: src/app/src/lib/theme.css, docs/decisions/0004-glass-background.md, docs/product/hub-foundation.md, CLAUDE.md, REPORT.md

## 2026-12-08: Background task follows the settings interval, guide for the Mac tester
- What: the task now uses `sync_interval_minutes` from settings.toml instead of a fixed hour (Windows `PT30M`-style interval, macOS `StartInterval` in seconds). The app stores path and interval together (`sync_registration`) and registers again on start when either changed. Switch renamed to "Op de achtergrond bijwerken", because the interval is not always an hour. New Dutch guide `docs/product/mac-tester-guide.md`: install, allow the unsigned app, paste feed links, test list, what to send back.
- Why: the settings file already promised a choice between 15 and 1440 minutes, but the task ignored it. The Mac tester needs clear steps, because the app is not notarized and links are still pasted in a text file.
- Checked: the running `tauri dev` rebuilt the app on Windows without errors. Mac build after this push passed (132 tests, clippy with `-D warnings`, dmg built, 6 minutes thanks to the cache). Local `cargo test` not run this time (laptop rule: ask first).
- Files: src/crates/hub-core/src/{schedule,store,settings}.rs, src/app/src-tauri/src/lib.rs, src/app/src/lib/SettingsPage.svelte, docs/product/mac-tester-guide.md, docs/product/hub-foundation.md, docs/decisions/0005-app-syncs-itself.md, src/README.md, CLAUDE.md, REPORT.md
- Next: Zjef designs the template screens (step 8), then the Mac tester gets the dmg.

## 2026-12-08: MVP step 10 started, Mac build on GitHub Actions
- What: workflow `.github/workflows/mac-build.yml` builds a universal Mac app (Apple silicon and Intel) on a GitHub Mac, after `cargo test -p hub-core` and clippy on macOS. The .dmg is kept 30 days as an artifact of the run. Nothing is published. `tauri.conf.json` gets an ad-hoc signature (`signingIdentity: "-"`).
- Why: Zjef has no Mac. This also checks the Mac-only code (paths, launchd) that Windows skips. Without any signature, a Mac with Apple silicon calls a downloaded app "damaged".
- Checked: first run (12:40 to 12:53 UTC) passed: 130 tests and clippy with `-D warnings` on macOS, universal app built and signed with identity "-", dmg artifact of 7 MB.
- Files: .github/workflows/mac-build.yml, src/app/src-tauri/tauri.conf.json, REPORT.md
- Next: check the run, write the guide for the Mac tester.

## 2026-12-08: MVP step 9 built, hourly sync without the app open
- What: the app has a mode without a window (`hub-app --sync`). New switch "Elk uur bijwerken" in Instellingen registers it as a Windows Task Scheduler task "Student Hub bijwerken" (every hour, also on battery, missed runs follow later) or a macOS LaunchAgent. The app remembers the registered path and registers again when the app moved. `hub-sync` is now a developer tool. Decision 0005.
- Why: fresh data when Zjef opens the app, without a program running all day. One program instead of two makes the installer and the Mac build simpler.
- Checked: `npm run check` (0 errors, 0 warnings), `cargo test -p hub-core` (130 passed), `cargo clippy --workspace --all-targets` (no warnings). In the running app: the switch creates the task (every hour, next run on the full hour), a manual run of the task ended with result 0, `hub-app --sync` fetched both feeds without a window, switching off removes the task again. macOS part: only the plist tests.
- Files: src/crates/hub-core/src/{schedule,store,lib}.rs, src/app/src-tauri/src/{lib,main}.rs, src/app/src/lib/SettingsPage.svelte, src/crates/hub-sync/{Cargo.toml,src/main.rs}, src/README.md, docs/decisions/0005-app-syncs-itself.md, docs/product/hub-foundation.md, CLAUDE.md, REPORT.md
- Next: test the switch on Windows, then step 10 (Mac build, the Mac tester checks launchd).

## 2026-12-08: MVP step 8b built, Instellingen with an own photo as glass background
- What: new Instellingen page (sidebar, above the status line) with Effen or Eigen foto, Andere foto, Weghalen and a Leesbaarheid slider. With a photo, the window shows it behind everything and the sidebar, agenda, month view, template and link cards become glass (`backdrop-filter`). Popovers, windows and input fields stay white. `hub-core/src/appearance.rs` checks the photo by its first bytes (JPG, PNG or WebP, at most 15 MB), copies it to the data folder as `background.*` and removes an older one. The choice is stored in a new table `preferences` (schema version 6). The photo goes to Rust and back as raw bytes, so no extra Tauri plugin and no file access for the WebView.
- Why: Zjef chose an own photo with glass in CSS (decision 0004) and wants it in the MVP.
- Checked: `npm run check` (0 errors, 0 warnings), `cargo test -p hub-core` (125 passed), `cargo clippy --workspace --all-targets` (no warnings). In the running app: photo picked through the file window, glass on the sidebar and agenda, slider shown, Weghalen goes back to Effen.
- Files: src/crates/hub-core/src/{appearance,store,lib}.rs, src/app/src-tauri/src/lib.rs, src/app/src/lib/{SettingsPage,Sidebar,Icon,WeekGrid,MonthGrid,TemplatesPage,LinksPage}.svelte, src/app/src/lib/{theme.css,format.ts,types.ts}, src/app/src/routes/+page.svelte, docs, CLAUDE.md, REPORT.md

## 2026-12-08: Glass background chosen and designed (step 8b)
- What: Zjef chose an own photo with glass in CSS. Decision record 0004. New Figma page "Round 3b: instellingen en glas" with the Instellingen screen (Effen or Eigen foto, Leesbaarheid slider) and glass versions of the week view, the Templates page and Instellingen. Values for the code are in `hub-foundation.md`.
- Why: Zjef wants the glass look in the MVP. This way works the same on Windows and macOS and needs no private Apple API.
- Checked: one screenshot per screen. Not built in Svelte yet.
- Files: docs/decisions/0004-glass-background.md, docs/product/hub-foundation.md, CLAUDE.md, REPORT.md
- Next: Zjef reviews round 3 and 3b in Figma, then Claude builds steps 8 and 8b.

## 2026-12-08: No break field, glass background planned, subscriptions idea
- What: the template form and the "Nieuwe activiteit" window no longer ask for a break; the Figma screens follow. Added MVP step 8b (Instellingen with a background choice) with three researched options for the glass look, and backlog idea 22 (subscriptions).
- Why: Zjef: a break is not needed for work days, he wants to pick the glass background in the MVP, and he had the subscriptions idea.
- Checked: `npm run check` (0 errors, 0 warnings). Rust is unchanged; it still accepts `break_minutes`, so a template saved from now on gets 0.
- Files: src/app/src/lib/{ActivityDialog,TemplatesPage}.svelte, docs/product/hub-foundation.md, CLAUDE.md, REPORT.md
- Next: Zjef picks the glass approach; then the Instellingen screen goes into Figma round 3.

## 2026-12-08: MVP step 8 started, template screens in Figma
- What: new page "Round 3: templates" in the Figma file "Student Hub". It shows the screens as they are built now, as a starting point for Zjef's design: the Templates page (overview, a template being edited, empty), the "Nieuwe activiteit" window for a shift, a weekly training, an away match, a one-off activity and editing, two popovers of own activities (a match, and a repeating training with an overlap and the delete choice) and the shift window over the week view. New components: Form/Field, Form/Textarea, Form/Check, Segmented/Option, Template/Chip, Template/Card, Button/Action, Button/Small and 6 icons (Lucide, same paths as the app). Colours and text use the existing variables and text styles.
- Why: step 8 of the MVP plan. Zjef designs in Figma, Claude applies the design after.
- Checked: one screenshot per screen, compared with the Svelte code. Demo data is made up (no real employer, club or address).
- Files: docs/product/hub-foundation.md, CLAUDE.md, REPORT.md (the screens themselves live in Figma)
- Next: Zjef changes the design in Figma, then Claude builds it in Svelte.

## 2026-12-08: Course codes removed everywhere in lesson titles
- What: `titles::clean_lesson_title` removes every course code from a lesson title, also in the middle ("Presentatie - Z11111 Vak, Z22222 Vak" becomes "Presentatie - Vak"). Parts that already appear in an earlier part are left out. The colour key does not change.
- Why: Zjef saw titles like "Presentatie - Z12345 ..." keep their codes after step 6, because that rule only looked at the start of the title.
- Checked: the dev app rebuilt and shows the clean titles. `cargo test -p hub-core` (115 passed) and `cargo clippy --workspace --all-targets` (no warnings).
- Files: src/crates/hub-core/src/{titles,week}.rs, CLAUDE.md, REPORT.md

## 2026-12-08: MVP step 6, Outlook lesson details
- What: `titles::lesson_details` reads the fixed lines of an Outlook lesson (teacher, room, activity type; only the Dutch part before " / "). A lesson then shows its title without course code ("Voorbeeldvak" instead of "Z12345 Voorbeeldvak (V)"), and the popover shows Type, Locatie and Docent rows instead of the raw description. Outlook events without those lines stay unchanged. The colour key does not change, so chosen colours stay.
- Why: Zjef picked step 6. The course codes made every lesson title long and the raw description was hard to read.
- Checked: `npm run check` (0 errors, 0 warnings), `cargo test -p hub-core` (114 passed) and `cargo clippy --workspace --all-targets` (no warnings). Checked in the running app: clean lesson titles in the week view, and a lesson popover with Type, Locatie and Docent. Titles like "Presentatie - Z12345 Vak" (code not at the start) stay as they are.
- Files: src/crates/hub-core/src/{titles,week}.rs, src/app/src/lib/EventPopover.svelte, src/app/src/lib/types.ts, docs/product/hub-foundation.md, CLAUDE.md, REPORT.md

## 2026-12-08: Mark a lesson as cancelled
- What: "Gaat niet door" in the popover of every event that is not a deadline. The event turns striped, faded and struck through in the week and month view. Stored in a new table `cancellations` (schema version 5), new Tauri command `set_cancelled`. A cancelled event is left out of the overlap check. Deleting an activity also removes its marks.
- Why: Zjef: a lesson can be cancelled while Outlook still shows it.
- Choices: a local mark instead of hiding the event, because the feed may still change and the lesson should stay findable. Deadlines get no button: a deadline is handed in or not, it does not get cancelled.
- Checked: `npm run check` (0 errors, 0 warnings). The dev app rebuilt with the new Rust code. In the running app a Wednesday lesson was marked as cancelled (striped and struck through in week and month view) and then set back. `cargo test -p hub-core` (112 passed) and `cargo clippy --workspace --all-targets` (no warnings), run after all three changes.
- Files: src/crates/hub-core/src/{store,week}.rs, src/app/src-tauri/src/lib.rs, src/app/src/lib/{EventPopover,WeekGrid,MonthGrid}.svelte, src/app/src/lib/types.ts, src/app/src/routes/+page.svelte, docs/product/hub-foundation.md, CLAUDE.md, REPORT.md

## 2026-12-08: Dutch date picker and priority for overlapping events
- What: An own date picker (`DateField.svelte`): Dutch, Monday first, like the agenda. Priority for overlapping events: "Voorrang geven" in the popover, the other event turns striped and faded. Stored in a new table `priorities` (schema version 4). New Tauri command `set_priority`. `week.rs` now lists per event what really overlaps with it (`overlaps`, `yielded`).
- Why: Zjef tried step 7. The built-in date picker was English with Sunday first, unlike the agenda. With two overlapping events it was not clear which one he actually goes to.
- Choices: the built-in picker follows the WebView language and cannot be set from the page, so an own component. Priority is one choice per event, not per pair: simple to store, and giving one priority takes it away from what it overlaps. Keys are the feed UID, so a sync does not lose the choice.
- Gotcha: a `transform` on the dialog made the picker's `position: fixed` relative to the dialog, so it got cut off. The dialog is now centred with `inset: 0; margin: auto`.
- Checked: `npm run check` (0 errors, 0 warnings). The dev app rebuilt with the new Rust code. In the running app: the picker opens on top of the dialog in Dutch, Monday first; "Voorrang geven" on a Monday overlap made the other lesson striped; then removed again. `cargo test -p hub-core` (112 passed) and `cargo clippy --workspace --all-targets` (no warnings), run after all three changes.
- Files: src/crates/hub-core/src/{store,week}.rs, src/app/src-tauri/src/lib.rs, src/app/src/lib/{DateField,ActivityDialog,EventPopover,WeekGrid,MonthGrid}.svelte, src/app/src/lib/{format,types}.ts, src/app/src/routes/+page.svelte, docs/product/hub-foundation.md, CLAUDE.md, REPORT.md

## 2026-12-08: MVP step 7, own activities via templates
- What: New `hub-core/src/activities.rs` (template and activity rules, with tests) and database schema version 3 with the tables `templates` and `activities`. The week and month view show activities next to the feeds (`Store::calendar_between`). New Tauri commands: `load_templates`, `save_template`, `delete_template`, `add_activities`, `update_activity`, `delete_activity`. In the app: a Templates page, a "Nieuwe activiteit" window (+ button, key N, double-click in the grid), and edit or delete in the popover of an activity.
- Why: Zjef picked step 7 before step 6. Without his job and sports in it, the hub is not yet the one overview it should be.
- Choices: an activity is a real row with its own values, so moving one shift or training never changes the others. Template colours reuse the course colour table. Break and meet-up time are lines in the note instead of extra columns. Details in `docs/product/hub-foundation.md`, section "Activity templates in the app".
- Checked: `npm run check` (0 errors, 0 warnings). `cargo test -p hub-core` (112 passed) and `cargo clippy --workspace --all-targets` (no warnings). Zjef made his first templates in the running app.
- Files: src/crates/hub-core/src/{activities,store,week,model,lib}.rs, src/app/src-tauri/src/lib.rs, src/app/src/lib/{ActivityDialog,TemplatesPage,EventPopover,WeekGrid,Sidebar,Icon}.svelte, src/app/src/lib/{format,types}.ts, src/app/src/routes/+page.svelte, docs/product/hub-foundation.md, CLAUDE.md, REPORT.md
- Next: run the tests, try it in the app with a made-up template, then Figma round 2 for the template screens (step 8) or step 6.

## 2026-12-08: Calmer sidebar, deadlines follow the agenda
- What: The source list in the sidebar became one status line at the bottom (summary rule `status::summarize`, with tests). Deadlines in the sidebar are grouped per day with the course in colour, and follow the week the agenda shows. Small deadline flags in the day headers of the week view. Week and month view stay on the same point in time when switching. The time grid fills the window height.
- Why: Zjef asked if the sources had to be that visible, since the deadlines need the room. A Canvas deadline on Sunday 27/12 showed nowhere: the weekend was hidden and the sidebar was still on this week while the agenda showed week 52.
- Answered: adding your own activity is not possible yet. That is MVP step 7 (activity templates).
- Checked: `npm run check` (0 errors) and the running app (week 52 shows the Sunday deadline in the sidebar, month view opens on the same month, status line). `cargo test -p hub-core` (84 passed) and `cargo clippy --workspace --all-targets` (no warnings).
- Files: src/crates/hub-core/src/status.rs, src/app/src-tauri/src/lib.rs, src/app/src/lib/{Sidebar,WeekGrid}.svelte, src/app/src/lib/{format,types}.ts, src/app/src/routes/+page.svelte, docs/product/hub-foundation.md, CLAUDE.md, REPORT.md

## 2026-12-08: Light theme by default
- What: The app is always light now, also when Windows is in dark mode. The window title bar is light too (`"theme": "Light"` in tauri.conf.json). The dark colours stay in `theme.css` behind `<html data-theme="dark">`, ready for a light/dark setting later (backlog idea 8).
- Why: Zjef wants a white app. It followed the Windows setting, which is dark on his laptop.
- Checked: `npm run check` (0 errors) and the running app after the automatic restart.
- Files: src/app/src/lib/theme.css, src/app/src-tauri/tauri.conf.json, docs/product/hub-foundation.md, CLAUDE.md, REPORT.md

## 2026-12-08: Feedback on the first app check
- What: Deadlines moved from above the grid to the sidebar (per week, with arrows). The weekend only shows when something is planned in it. The popover shows the course as a coloured label above a clean title. Canvas titles are split into title and course in `hub-core/src/titles.rs`; the course is now also the colour key, also for Outlook lessons (course code dropped). Window height 720 instead of 800, centred.
- Why: Zjef checked the app with his real calendar: the bottom of the window fell behind the taskbar, deadlines above the agenda and the narrow weekend columns looked messy, and long Canvas titles made the popover hard to read.
- Checked: `npm run check` (0 errors). The running `npm run tauri dev` rebuilt the app with the new Rust code, and Claude checked the sidebar deadlines, the week arrows and the popover in the real window. Title tests pass (see the next entry for the full run).
- Files: src/crates/hub-core/src/{titles,week,lib}.rs, src/app/src/lib/{Sidebar,WeekGrid,EventPopover}.svelte, src/app/src/lib/types.ts, src/app/src/routes/+page.svelte, src/app/src-tauri/tauri.conf.json, docs/product/hub-foundation.md, CLAUDE.md, REPORT.md
- Next: Zjef looks at the new version; then MVP step 6 (Outlook details, such as cleaner lesson titles).

## 2026-12-08: Round 2 built in Svelte
- What: Built the Figma round 2 design in the app. Sidebar, week view with a time grid and deadline strip, month view, popover with a colour picker, links dashboard. hub-core got colours (`colors.rs`), links (`links.rs`), lanes for overlapping events and a month view (`week.rs`), a short status text (`status.rs`) and database schema version 2 with tables for colours and links. New Tauri commands: `load_month`, `set_course_color`, `load_links`, `add_link`, `delete_link`, `set_link_favorite`.
- Why: Zjef approved round 2 and asked to start the Svelte build.
- Choices: logic that can be tested (lanes, colours, link checks, month grid) lives in Rust with tests; Svelte only draws. Default colours use an own FNV hash, because Rust's built-in hasher may change between versions. Links only allow http and https.
- Gotcha: SvelteKit 3 removed `$lib`. Imports now use `#lib/...` from `package.json` "imports", with explicit `.ts` extensions.
- Checked: `npm run check` (0 errors, 0 warnings), `npm run build`, `cargo test -p hub-core` (76 passed) and `cargo clippy --workspace --all-targets` (no warnings). Not yet checked: the app itself with real data.
- Files: src/crates/hub-core/src/{colors,links,week,store,status,lib}.rs, src/app/src-tauri/src/lib.rs, src/app/src/lib/*, src/app/src/routes/+page.svelte, src/app/package.json, src/app/tsconfig.json, docs/product/hub-foundation.md, CLAUDE.md, REPORT.md
- Next: Zjef opens the app (`npm run tauri dev`) and checks it with his real calendar.

## 2026-12-08: Later ideas in the design backlog
- What: Added ideas 14 to 21 to the design backlog: own background with a glass effect, real logos for links, a collapsible sidebar (from Zjef), and reminders, quick add in plain words, week load, study blocks and backup (from Claude). Corrected the favicon note in round 2: fetching the icon from the site itself is fine, a third-party service is not.
- Why: Zjef shared ideas that are not for now, and asked for more professional input. Writing them down keeps the MVP small.
- Files: docs/product/hub-foundation.md, REPORT.md
- Next: unchanged, Zjef reviews round 2, then the Svelte build.

## 2026-12-08: Figma round 2: time grid, own course colours, links dashboard
- What: New Figma page "Round 2". Week view v2 with a time grid (block height = duration), a deadline strip, narrow weekend columns, a red now line, a compact toolbar and the sidebar. A popover with a "Kleur" row to pick one of 8 course colours. A links dashboard with grouped cards and coloured letter tiles. New components: Event/Block and Event/Deadline chip per colour, Nav control, Sync button, link icons, Sidebar/Link, Link/Card, Color picker, plus 24 colour variables (light and dark).
- Why: Zjef found the cut-off card text unclear, wants to colour-code courses himself and wants links as a visual dashboard. He also liked backlog ideas 1, 2, 4, 5 and 6.
- Choices: in a time grid the end time is visible from the block height, so the card only needs the name, start time and room. Letter tiles instead of real site icons, because fetching favicons sends a request to every site.
- Files: docs/product/hub-foundation.md, REPORT.md, CLAUDE.md (the design itself lives in Figma)
- Next: Zjef reviews round 2 in Figma, then Claude builds it in Svelte (time grid, popover, colours stored locally, links page).

## 2026-12-08: Arrows, long titles, sidebar concept and design backlog
- What: Added chevron arrows to Vorige and Volgende on every screen (optional icons on the Button component). Cards now clamp titles to 2 lines, the popover shows the full title; an example screen shows a very long deadline title. Designed a sidebar navigation concept (places, sources with sync status, quick links, settings) with swappable icon components. Wrote a design backlog of 13 ideas in the foundation doc.
- Why: Zjef asked for clearer navigation buttons, wanted to know what happens with long titles, wants a navbar later and asked for professional design input.
- Choices: sidebar on the left instead of a bottom or top bar, because this is a desktop app (bottom tabs are a phone pattern, top tabs take height). Icons follow Lucide (open source) so the same SVGs work in Svelte.
- Files: docs/product/hub-foundation.md, REPORT.md (the design itself lives in Figma)
- Next: Zjef picks ideas from the backlog and iterates in Figma, then Claude builds the views in Svelte.

## 2026-12-08: Detail popover design in Figma
- What: Designed what opens when you click an activity: a popover with an arrow next to the clicked card. Two kinds: lesson (time and duration, room, teacher, course code, source) and deadline (due date with time left, description of up to 4 lines, "Open in Canvas" button, source). New components Detail/Row, Popover/Lesson and Popover/Deadline, plus two example screens on the week view.
- Why: Zjef asked what the pop-up for an activity will look like. A popover keeps the week visible, unlike a full-screen sheet, and fits a desktop app.
- Note: teacher, course code and lesson type depend on MVP step 6 (reading the Outlook description).
- Files: docs/product/hub-foundation.md, REPORT.md (the design itself lives in Figma)
- Next: Zjef iterates the designs in Figma, then Claude builds week view, month view and popover in Svelte.

## 2026-12-08: Month view design in Figma
- What: Added a month view to the Figma file in the same iOS style (light and dark): month grid in one white card, today as a blue circle, at most 3 compact event lines per day (deadlines first), "+N meer" for the rest. Added a Week/Maand switch to the header of both views. New components: Segmented control, Month/Event line, Month/Date. Moved the week screens down so they no longer overlap the components.
- Why: Zjef wants a monthly view next to the week view, to plan ahead (deadlines, busy weeks).
- Files: docs/product/hub-foundation.md, CLAUDE.md, REPORT.md (the design itself lives in Figma)
- Next: Zjef iterates both views in Figma, then Claude builds them in Svelte (month view needs a new `load_month` command in Rust).

## 2026-12-08: MVP step 5 started, iOS-style week view in Figma
- What: Created the Figma file "Student Hub" in Zjef's own Education team. Built a clean, iOS-like week view (1200x800) with colour, spacing and radius variables (Light and Dark mode), 6 text styles and components for lesson, deadline, status chip, day header and button. A dark copy sits next to the light screen. Demo data is made up.
- Why: Zjef asked for a clean, iOS-like front end. Variables and components make the design easy to change in Figma and easy to copy into Svelte.
- Found: SF Pro is listed in Figma but missing when rendered, and its licence only allows Apple platforms. Switched the text styles to Inter. Editing works even though the connector says the seat is "View".
- Files: docs/product/hub-foundation.md, CLAUDE.md, REPORT.md (the design itself lives in Figma)
- Next: Zjef iterates the design in Figma, then Claude applies it in Svelte.

## 2026-12-08: MVP step 4, plain week view
- What: The Tauri window now shows a week (Monday to Sunday) from the local database, with previous, this and next week buttons and a "Sync nu" button. Above the week a status line per feed ("bijgewerkt 5 min geleden", "verouderd", "sync mislukt ... Data van ..."). The app syncs on opening when the last attempt is older than 15 minutes, and checks this every minute while open. Week and status logic in `hub-core` (`week.rs`, `status.rs`), file locations per system in `paths.rs` (Windows and macOS). The database waits up to 5 s when the background sync writes at the same time. Template logos removed, window 1200x800.
- Result: 54 tests pass (19 new), no clippy warnings, `npm run check` 0 errors. Real run: on opening, the app synced both feeds by itself (Canvas 26, Outlook 360), this week holds 3 deadlines and 9 lessons. The look was not checked by Claude (no screen access). Zjef opened it from his own terminal and confirmed it looks fine.
- Choices: week and status logic in Rust instead of TypeScript, because Rust already has tests and `hub-sync` can reuse it. Own small path helper instead of the `dirs` crate: three cases, easy to test. Auto sync looks at the last attempt, not the last success, so without internet it does not retry on every start.
- Known limit: an event with an hour only shows on its start day.
- Files: src/crates/hub-core/src (lib.rs, paths.rs, week.rs, status.rs, store.rs, model.rs, settings.rs), src/app/src-tauri (src/lib.rs, Cargo.toml, tauri.conf.json), src/app/src (routes/+page.svelte, app.html), src/app/static (logos removed), src/Cargo.lock, src/README.md, docs/product/hub-foundation.md, CLAUDE.md, REPORT.md
- Next: MVP step 5, Figma round 1.

## 2026-12-08: Mac support decided
- What: Decision 0003: the hub also runs on macOS, Windows stays the main platform. Step 4 gets file locations that work on both systems, step 9 gets launchd next to Task Scheduler, and new step 10 builds the Mac app with GitHub Actions for a Mac tester. Checked Figma: the Education team is verified and Zjef is admin.
- Why: A second tester at the same school (same Canvas and Outlook feeds) uses a Mac. Paths are cheapest to fix now, before more code depends on them.
- Files: docs/decisions/0003-mac-support.md, docs/decisions/0002-desktop-stack.md, docs/product/hub-foundation.md, CLAUDE.md, REPORT.md
- Next: MVP step 4.

## 2026-12-08: Figma Education plan active
- What: Zjef's own Figma team is upgraded to the Education plan (checked via the connector). The Student Hub Figma file will live there. His seat still shows "View" and must become "Full" to edit.
- Why: Higher Figma MCP limits and full editing, without putting a personal project in a course team.
- Files: docs/product/hub-foundation.md, CLAUDE.md, REPORT.md
- Next: MVP step 4. Open question: Mac version for testing by a Mac user.

## 2026-12-07: Figma connected, Figma steps in the MVP plan
- What: Checked the Figma connector (works). Added an MVP build order table: step 5 is Figma round 1 (week view), step 8 is Figma round 2 (template screens). Outlook details moved to step 6, templates to 7, Task Scheduler to 9.
- Why: Zjef wants to iterate the UI in Figma. Design after a plain working version, so the design is based on real data.
- Files: docs/product/hub-foundation.md, CLAUDE.md, REPORT.md
- Next: MVP step 4 on 2026-12-08.

## 2026-12-07: UI workflow with Figma
- What: Decided that Zjef designs screens in Figma and Claude implements them in Svelte. Working plain version first, Figma look after. Checked Figma MCP access: remote server on all plans, free plan has a low monthly limit, Education plan more. Added Figma file tips to the foundation doc.
- Why: Zjef iterates faster on UI in Figma than in code.
- Files: docs/product/hub-foundation.md, CLAUDE.md, REPORT.md
- Next: MVP step 4 (week view) on 2026-12-08.

## 2026-12-07: MVP step 3, feed sync into SQLite
- What: Built the real sync in `hub-core`: own ICS parser (`feed.rs`: events, all-day dates, UTC, Windows time zones, text escapes, VALARM blocks ignored, RRULE skipped), HTTP fetch with ureq and Windows TLS (`fetch.rs`, 30 s timeout, 20 MB limit, errors without the link), SQLite store (`store.rs`: sources and events tables, schema version, replace per feed in a transaction, old data kept on failure, removed feeds cleaned up) and the sync loop (`sync.rs`). `hub-sync` prints a result per feed and exits with 1 if a feed failed. Synced both feeds (not only Canvas as planned), because the same code handles both.
- Result: 35 tests pass, no clippy warnings. Real run: Canvas 26 and Outlook 360 events, 0 skipped, 7 s. All 358 timed Outlook events matched a hand-calculated UTC check against the downloaded file.
- Choices: ureq with native-tls instead of the default rustls/aws-lc, which needs CMake and a C build. Own small parser instead of an ICS library, so the quirks of the real feeds are under control and testable.
- Files: src/crates/hub-core (Cargo.toml, lib.rs, model.rs, feed.rs, fetch.rs, store.rs, sync.rs, settings.rs), src/crates/hub-sync/src/main.rs, src/Cargo.lock, docs/product/hub-foundation.md, CLAUDE.md, REPORT.md
- Next: MVP step 4, week view in the app that reads the database.

## 2026-12-07: Settings file was invisible outside Claude
- What: Notepad could not open the settings file. Cause: the Claude desktop app is an MSIX package, so files created in `%APPDATA%` by commands started from Claude are redirected to a hidden package folder. Removed that redirected copy (it only held the empty template). Zjef creates the real file by running `hub-sync` from a normal terminal. Documented the gotcha in CLAUDE.md.
- Why: Task Scheduler and the installed app run outside Claude, so they need the real file.
- Files: CLAUDE.md, REPORT.md
- Next: Zjef fills in his links, then MVP step 3.

## 2026-12-07: MVP step 2, local settings file
- What: Added `settings` module to `hub-core`: reads `%APPDATA%\be.zschaeken.studenthub\settings.toml`, creates it from a commented template on first run, validates it (interval range, unique names, https/webcal only, clear error for an Outlook `.html` link, typos rejected), and `redact_url` to show links without their token. `hub-sync` now loads the settings and lists active feeds (shortened links). 11 new tests, 16 in total, all pass. App still compiles.
- Why: Feed links contain private tokens, so they must live outside the repo and never be printed in full.
- Files: src/crates/hub-core (Cargo.toml, lib.rs, settings.rs, sync.rs), src/crates/hub-sync/src/main.rs, src/Cargo.lock, src/README.md, docs/product/hub-foundation.md, CLAUDE.md, REPORT.md
- Next: Zjef pastes his two ICS links in the settings file. Then MVP step 3: Canvas sync into SQLite.

## 2026-12-07: Upgrade to SvelteKit 3
- What: Upgraded SvelteKit 2 to 3.5, adapter-static 3 to 4, and Svelte, Vite, vite-plugin-svelte and svelte-check to their latest versions. Fixed the two breaking changes: the config moved from `svelte.config.js` into the `sveltekit()` plugin in `vite.config.js` (file removed), and `tsconfig.json` now extends `$app/tsconfig` with its own include/exclude. Result: `npm audit` 0 vulnerabilities, `npm run check` 0 errors and 0 warnings, build works, window opens.
- Why: Zjef's idea: a major upgrade is cheapest now, while there is only template code. It also removes the 3 audit findings from step 1.
- Files: src/app/package.json, src/app/package-lock.json, src/app/vite.config.js, src/app/tsconfig.json, src/app/svelte.config.js (removed), CLAUDE.md, REPORT.md
- Next: MVP step 2, local settings file for the feed links.

## 2026-12-07: MVP step 1, first build and tests
- What: `cargo test -p hub-core` passes (5 tests). `hub-sync` builds and runs (exit 0). `npm install`, `npm run check` (0 errors) and `npm run build` work. First Tauri build took 3 min 6 s on battery with turbo off. The "Student Hub" window opens with `npm run tauri dev`. Committed `Cargo.lock` and `package-lock.json` so every build uses the same versions.
- Known issue: `npm audit` reports 3 issues (1 high) in SvelteKit and `cookie`. They concern server features (form actions, remote functions, prerender headers) that this offline app without server does not use. Fix needs a major SvelteKit upgrade, so it waits until we update dependencies on purpose.
- Why: Check the whole toolchain works before writing real code.
- Files: src/Cargo.lock, src/app/package-lock.json, CLAUDE.md, REPORT.md
- Next: Step 2, local settings file for the feed links.

## 2026-12-07: Stack accepted, project skeleton
- What: Zjef accepted decision 0002. Set up a Cargo workspace in `src/` with `hub-core` (types, ICS line unfolding, Windows time zone mapping, unit tests on made-up data), `hub-sync` (stub that calls the core) and the Tauri + Svelte app from the official template (renamed to Student Hub, template license field removed). Tested that the published Outlook link works as `.ics` (360 events). Phase is now 1 (MVP).
- Why: Start building the MVP on the chosen stack.
- Files: src/ (new), docs/decisions/0002-desktop-stack.md, README.md, CLAUDE.md, REPORT.md
- Next: First build and `cargo test -p hub-core` (heavy CPU, Zjef decides when). Then the real sync with SQLite.

## 2026-12-07: Sync design, activity templates, stack update
- What: Checked the Outlook published feed (360 single events, Windows time zone name, structured descriptions). Designed activity templates (work shift, training, match, free event) so repeating events are added in two clicks. Researched background sync: chose a separate small Rust `hub-sync` program started by Windows Task Scheduler every hour, and a Tauri + Svelte window that only runs when opened. Updated decision 0002. Looked at Frog on GitHub: it is a film tracker, not a bookmark tool.
- Why: Zjef does not want the app running all day, and manual entry for Randstad shifts and sports must be fast.
- Files: docs/product/hub-foundation.md, docs/decisions/0002-desktop-stack.md, CLAUDE.md, REPORT.md
- Next: Zjef approves 0002. Test how fast the published Outlook link shows a change. Then set up the project skeleton in `src/`.

## 2026-12-07: Stack decisions answered, stack proposal
- What: Zjef answered the stack decisions: desktop only, local data, no accounts in MVP, must work offline. Tested the Canvas feed format (26 assignment events, duplicate `VALUE=DATE` quirk). Documented the two ways to read the school Outlook calendar, offline behaviour and security rules. Proposed stack in decision 0002 (Tauri 2, React, TypeScript, SQLite). Added `*.ics`, `*.db`, `*.sqlite` to `.gitignore`.
- Why: The foundation is now clear enough to choose a stack. Feed links contain private tokens and the repo is public.
- Files: docs/product/hub-foundation.md, docs/decisions/0002-desktop-stack.md, .gitignore, CLAUDE.md, REPORT.md
- Next: Zjef approves or changes 0002, tests "Publish a calendar" in Outlook, picks a license. Frog not checked (T7 drive not connected).

## 2026-12-07: Foundation draft for idea F
- What: Wrote `docs/product/hub-foundation.md` with goal, MVP (read only: Canvas feed, Outlook, manual shifts, saved links, tray app), 10 future upgrades and the decisions that pick the stack. Added `docs/product/` to README.
- Why: Foundation before stack, because the requirements (local or cloud, phone later, other users) decide which stack fits.
- Files: docs/product/hub-foundation.md, README.md, CLAUDE.md, REPORT.md
- Next: Zjef answers the open questions and the 4 stack decisions. Then pick the stack and record it in `docs/decisions/`.

## 2026-12-07: Own idea F (central student hub)
- What: Added Zjef's own idea F: a desktop app with one overview of agendas, Canvas tasks, student job shifts, side business tasks and saved web pages. Added feasibility notes.
- Why: It comes from Zjef's own pain, which round 1 to 3 were missing.
- Files: docs/brainstorm/ideas.md, CLAUDE.md, REPORT.md
- Next: Zjef decides the MVP scope. Then check if other students have the same problem (validation).

## 2026-12-07: Founder fit and round 3 ideas
- What: Asked Zjef about interests, customer and goal. Researched creators and students with that filter. Added idea D (AI compliance check for Flemish creators) and idea E (student income limits overview). Added a "Fits me" criterion to scoring.
- Why: Round 2 had proof of real problems, but did not match Zjef's interests. Goal is portfolio and learning, maybe side income.
- Files: docs/brainstorm/ideas.md, docs/brainstorm/research-2026-12.md, docs/brainstorm/scoring.md, CLAUDE.md, REPORT.md
- Next: Zjef reacts to D and E. Check competitors and number of Flemish creators for idea D.

## 2026-12-07: Research-based ideas (round 2)
- What: Did web research on real problems of small businesses in Belgium. Wrote findings with sources in `docs/brainstorm/research-2026-12.md`. Replaced the idea list with 3 evidence-based ideas (A: legal payment reminders, B: simple Peppol for side businesses, C: no-show reminders). Round 1 kept below as rejected.
- Why: Zjef rejected round 1 because no idea had proof of real demand. Reddit and X could not be read by the AI tools, so official numbers, surveys and news were used.
- Files: docs/brainstorm/research-2026-12.md, docs/brainstorm/ideas.md, CLAUDE.md, REPORT.md
- Next: Zjef picks which ideas to score. Check competitors for idea A. Then validation interviews.

## 2026-12-07: First idea list
- What: Added 10 first ideas to `docs/brainstorm/ideas.md`, with an extra "Why me" column.
- Why: Start the brainstorm from things I already build or live through, so the unfair advantage is clear early.
- Fix: `scripts/sync.ps1` failed because `git pull --rebase` refuses to run with uncommitted changes. Added `--autostash`.
- Files: docs/brainstorm/ideas.md, scripts/sync.ps1, CLAUDE.md, REPORT.md
- Next: Remove, change or add ideas myself, then score them in `docs/brainstorm/scoring.md`.

## 2026-12-07: Project set up
- What: Created folder structure, README, CLAUDE.md, REPORT.md, CHANGELOG, brainstorm and business templates, sync script, pre-commit hook. Public GitHub repo created.
- Why: Start the start-up with a clean structure so every change and decision is traceable.
- Files: everything in the repo.
- Next: Brainstorm ideas in `docs/brainstorm/ideas.md` and score them.
