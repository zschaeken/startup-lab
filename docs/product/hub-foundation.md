# Idea F: student hub, foundation

Status: draft (2026-12-07). Zjef still decides the open questions at the bottom.

## Goal in one sentence
One desktop app that starts with my PC and shows today and this week: classes, school deadlines, student job shifts, side business tasks and my saved web pages.

## Who it is for
- First user: me.
- Later: working students in Flanders who juggle school, a student job and maybe a side business.

## Version 1 (MVP): only what I need every day
Rule: read only. The app shows data, it does not change data in other apps.

| Feature | Source | Why in v1 |
|---|---|---|
| Today and week view | All sources below | This is the core of the app |
| Canvas deadlines and events | Canvas calendar feed (iCal link) | Easiest source, no login or token needed |
| My agenda | Outlook calendar (one account) | I use Outlook |
| Student job shifts | Manual entry | No public API known, manual is fast to build |
| Saved web pages | Add link by hand in the app | Simple start, browser extension comes later |
| Starts with Windows, tray icon | Desktop app | The reason to make an app and not a website |

Done when: I use it every day for 2 weeks instead of opening Canvas and Outlook separately.

## Future upgrades (not in v1)
Ordered from most to least useful, my guess. To re-order after v1.

1. Notifications before deadlines and shifts.
2. Browser extension to save pages in one click (maybe reuse Frog).
3. Google calendar and more accounts.
4. Student job hours counter (650 hours limit), later all income limits (idea E).
5. Side business tasks and deadlines (VAT, Peppol, invoices).
6. Import shifts from email or PDF schedule.
7. AI: "what do I need to do today?" summary, and planning study time around shifts.
8. Phone app or phone view.
9. Accounts and sync between devices, so other students can use it.
10. Two-way sync (edit an Outlook event from the hub).

## Decisions that pick the stack
These answers decide the tech stack. Decide them before choosing.

| Question | Option 1 | Option 2 | Effect on stack |
|---|---|---|---|
| Where is my data stored? | Only on my PC (local first) | In the cloud | Local: no server, no costs, privacy is simple. Cloud: needed for phone sync and other users. |
| Phone version later? | Yes | No | Yes: pick a framework that also does mobile, or keep the logic separate from the UI. |
| Other users later? | Yes | Only me | Yes: accounts, GDPR, hosting. Can wait until v9. |
| Offline use? | Must work offline | Online is fine | Offline: local database and cache of the feeds. |

My advice: local first for v1. It is the fastest to build and has no costs. Keep the data logic separate, so a cloud sync can be added later without starting over.

## Open questions for Zjef
- Does Thomas More's Canvas show the calendar feed link? (Canvas, Calendar, "Calendar Feed" at the bottom right.)
- One Outlook account, or also a school account (Microsoft 365)?
- How do you get your student job shifts now (app, email, WhatsApp, paper)?
- Does Frog already save web pages? Then reuse it.
