# 0019: A phone web app that talks to the desktop app through our Worker, end-to-end encrypted

- Date: 2026-12-14
- Status: accepted as a plan (Zjef's three choices of 2026-12-14). Nothing is built. Replaces the shape of round 5 in `docs/product/ideas-prompt.md` (a read-only `.ics` link per user).

## Context
Round 5 of the ideas was a phone calendar that updates itself: one row per user with a finished `.ics` text and a secret link. Zjef now wants more: a web app on the phone's home screen (PWA, Onefold look, light and dark) in which he types or dictates free text in any order ("wednesday doomsdag movie 16h") and it lands in the agenda on the PC. Later also questions ("what's planned on thursday?") and changes ("move the movie to 18h"). Before anything is saved the phone shows what it understood and the user confirms with one tap.

This is the first time user data leaves the laptop for a server of ours, so it needed Zjef's yes. The full plan is `docs/product/phone-plan.md` (Dutch).

## Decision
Zjef's answers to the three questions:

1. **Agenda data may go to the server, end-to-end encrypted.** The Worker `onefold` gets the paths `/api/gsm/...` and a D1 database with three tables (`pairs`, `snapshots`, `commands`). It only stores blobs sealed with AES-256-GCM. The key is derived (HKDF-SHA256) from a pairing secret that only exists on the PC, on the phone and once in a QR code. The server keeps hashes of the tokens, never the tokens.
2. **Rules first, AI as an opt-in in step 3.** The phone reuses `lib/quickadd.ts` (one parser for PC and phone) with English words added. Only for a sentence the rules do not understand, and only when the user switched it on, the sentence and today's date go in plain through the Worker to the Claude API (key as a Worker secret). Never the agenda. The model is picked in step 3 by measuring a list of test sentences, with a cap per phone and per day.
3. **The PC picks up commands every minute while the window is on screen, plus in the hourly `--sync` task.** It rides on the existing `everyMinute` tick, so there is no new timer. Nothing goes to the Worker while no phone is paired.

Further:
- No accounts. Pairing is a QR code from Instellingen > Algemeen. The secret sits behind `#` in the link, so it never reaches a server. The phone claims the pairing from the home screen app with a device secret of its own, so a photo of the QR code is useless after the claim. The PC has its own token that is not in the QR code.
- The PC stays the source of truth. The phone holds a copy (sjablonen in step 1, eight weeks of blocks and deadlines from step 2) and sends commands (`add`, `move`, `delete`, `cancel`, `undo`). The PC checks every command again and answers with a sealed receipt. A command is never applied twice (table `phone_commands`).
- Questions are answered on the phone from its copy and never go to the server.
- The phone app is built with the Svelte and Vite that `src/app` already has, from `src/app/src/phone/` into `site/gsm/`. No new npm package.
- Voice: keyboard dictation only. No microphone button through the Web Speech API, because it is not available in home screen web apps on iPhone (WebKit bug 225298, not fixed as of its last update on 2025-03-01).
- Three build steps: (1) pairing and adding by text, (2) questions, (3) changes and AI.

## Alternatives
- **Not encrypted.** Simpler and no new crate, but the database would hold readable agendas of every user. Rejected.
- **Commands only, no agenda copy on the server.** Less data on the server, but questions and changes would only work while the PC is on, and the phone could not warn about a clash. Rejected.
- **AI for every sentence.** Understands more, but every sentence would leave the phone readable, cost money and fail offline. Rejected. **Rules only** was the other option: it stays the default, because AI is off until switched on.
- **Instant pick-up with a WebSocket (Durable Object) or a long poll.** Faster than a minute, but a new moving part and a connection that stays open. Not needed for a first version.
- **The round 5 shape (a read-only `.ics` link).** Much smaller, but the phone cannot add or ask anything, and the `.ics` text would be readable on the server.
- **The phone app in plain HTML and JavaScript.** No build step, but the parser would have to be copied by hand and would drift from the one in the app.
- **Accounts with a login.** A normal way to pair devices, but the app has no accounts and Zjef wants to keep it that way.

## Consequences
- The line "Een server van Onefold bestaat niet" on the download page is no longer true for who pairs a phone. The new privacy text is in the plan (section 7).
- The PC needs AES-GCM, which the app does not have today (`ureq` uses the TLS of Windows). That means at least one new crate (`aes-gcm`), and a way to draw a QR code (`qrcodegen` or own code). Both wait for Zjef's OK, as do creating the D1 database and every deploy.
- The Worker now holds state. A daily Cron Trigger cleans up: unclaimed pairings after an hour, commands after 30 days, pairings unused for 90 days.
- The free limits are shared with the card Openbaar vervoer. Estimated (not measured): about 300 requests per paired user per day, so the 100.000 requests a day run out at about 330 users. Polling every 5 minutes instead of every minute is the lever. When a limit is reached the phone keeps commands in its own outbox and the PC keeps working, because the agenda is local.
- AI in step 3 is the only part that costs real money and the only place where the Worker sees a readable sentence. It needs a Worker secret typed by Zjef, a cap, and a line in the privacy text.
- The encryption protects what is stored and what is on the way. It does not protect against someone who can change the code the site serves (Zjef's Cloudflare or GitHub account).
- A lost phone keeps its last copy (at most nine weeks, never a feed link) until the app opens with internet once and wipes itself. Unpairing on the PC empties the server at once.
- After restoring a back-up the app must forget its pairings, or two PCs would apply every command.
- Not checked and marked so in the plan: whether an iPhone keeps the `#` part of the link when a page is put on the home screen, how long home screen storage lives on iPhone, how dictation writes hours in Dutch, a rate limit on the pairing path, and what the GDPR asks of Zjef.
