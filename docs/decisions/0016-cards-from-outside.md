# 0016: Cards that fetch from outside (train, GitHub, own feeds), back-up and export

- Date: 2026-12-14
- Status: accepted. Update 2026-12-14: the GitHub card is removed again (Zjef did not want it). The lines about GitHub below are kept as history. Update 2026-12-14: the Trein card (iRail) is replaced by the card Openbaar vervoer (decision 0018).

## Context
Round 1 and 2 of `docs/product/ideas-prompt.md` add cards that need data from the internet: the next trains home (iRail), a public GitHub project and own RSS or Atom feeds. Until now only the calendar feeds, the logo of a site and the news card went outside. Zjef also wanted a back-up and an `.ics` export.

## Decision
- Each of these cards only fetches while it is on Home and Home is on screen. Nothing runs in the background sync and no timer is added: the page asks on the existing minute refresh, with a minimum gap (trains 5 minutes, GitHub 30 minutes, feeds 50 minutes in Rust). Rust also remembers train and GitHub answers for 2 and 30 minutes, in memory only.
- Only what the card needs goes out: the two station names to iRail, the project name to GitHub, the feed link to the feed site. Rust returns the raw JSON of iRail and GitHub, the window reads it (`lib/train.ts`, `lib/github.ts`) so it is tested with `npm test`.
- iRail: free, 3 requests per second per IP, a User-Agent with the app name and a contact (docs.irail.be, read on 2026-12-14).
- GitHub: no token, so only public projects and 60 requests per hour per IP. A private project needs a token stored on the laptop: not built, Zjef decides.
- Own feeds live in schema version 13 (`card_feeds`, `card_feed_items`), one card `feed:<id>` per feed, several allowed. A site link works too: Rust looks for the feed link in the page head. The window gets the host of the feed and the item links (http and https only), never the feed link.
- Back-up: `VACUUM INTO` plus the photo files, to `Documents\Onefold-backup\<date and time>`, the same folder the install script uses. Restore makes a safety back-up first.
- Export: a snapshot `Documents\Onefold-agenda.ics` with own activities, and on request the lessons and deadlines, in Europe/Brussels time. It does not update itself, the screen says so.

## Alternatives
- A phone calendar that keeps itself up to date (a link on the Worker): needs user data on a server, so it waits for Zjef's yes (round 5).
- NMBS or De Lijn directly: no open API for this. iRail is the open one.
- A GitHub token now: a secret on the laptop and a screen to manage it, for one card. Later if Zjef wants it.
- A feed crate or a back-up crate: against the lightweight rule. The news reader and SQLite already do the work.

## Consequences
- Three more outside services. A card that is not on Home costs nothing.
- A back-up holds the calendar links (tokens): the screen warns not to share the folder.
- Train and GitHub errors show inside the card, not in the error bar at the top.
