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
| Lessons and my agenda | Outlook school calendar (r-number account) | Lessons are only in this calendar |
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

## Decisions that pick the stack (answered 2026-12-07)

| Question | Answer | Because |
|---|---|---|
| Phone version? | No, desktop only | Schoolwork happens on the computer. An iOS app costs money (Apple developer account) and time. |
| Where is data stored? | Locally on the PC | No server costs, privacy is simple. The repo is public, so users can run and change it themselves. |
| User accounts? | Not in the MVP | Only needed if there is ever a cloud version. |
| Offline? | Must work offline | Show the last synced data, with a clear "last updated" time per source and a warning when it is old. |

## How offline works (the "professional" part)
- Every sync saves the result in a local database. The app always reads from that database, never straight from the internet.
- Each source shows its status: "updated 5 min ago", "offline, data from yesterday 14:02", or "sync failed: wrong link".
- A failed sync never deletes old data. It only marks the source as out of date.
- Sync runs at start-up, every X minutes, and on a "sync now" button.

## Sources: what we know now
| Source | How | Status |
|---|---|---|
| Canvas deadlines | Canvas calendar feed (iCal link) | Tested with my own feed: 26 events, all assignments, mostly all-day dates. No lessons in this feed. Canvas writes `VALUE=DATE` twice in one line, so the parser must accept that. |
| Lessons | Outlook school account (r-number mail, Microsoft 365) | Lessons are in the school Outlook calendar. Two ways to connect, see below. |
| Student job (Randstad) | Separate Randstad app | Not known if it can export to a calendar. v1: manual entry. Later: maybe AI that reads a screenshot of the schedule. |
| Saved web pages | Frog (own browser extension) | Not checked yet, the external drive with the Frog repo was not connected. |

## Outlook school account: two options
1. **Published calendar link (try first).** Outlook on the web, Settings, Calendar, Shared calendars, "Publish a calendar". You get an ICS link, so it works exactly like the Canvas feed. No login code needed. Risk: the school can turn publishing off.
2. **Microsoft Graph API with login (fallback).** The app opens a Microsoft login window and gets read access to the calendar. Needs a free app registration in Microsoft Entra. Risk: many schools only allow apps that an admin approved. Then you get a "need admin approval" screen and this route is closed.

## Security rules
- A calendar feed link contains a private token. Anyone with the link can read the calendar. Links are only stored in the local app settings, never in the repo. `*.ics` is in `.gitignore`.
- Never put a real feed link in an issue, screenshot or commit.
