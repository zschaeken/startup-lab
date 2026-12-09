# 0013: News card on Start, with an own feed reader

- Date: 2026-12-09
- Status: accepted (built, Rust side confirmed by the Mac build, not in the installed app yet)

## Context
Zjef asked for more cards on Start, first of all a news card with an image. It must follow the interests of the user, change about every two hours, look professional and go deep in a niche, mixed with short news.

Until now the app only talked to the calendar feeds the user linked himself, and to the site root of a link for its logo. News is the first thing that fetches from sites the user did not type in.

## Decision
- The user picks topics (8 for now). Each topic has a fixed list of sources (33 RSS and Atom feeds, all checked on 2026-12-09), and he can add own feeds. Nothing is fetched while nothing is chosen, and nothing while the news card is not on Start.
- The feeds are read by an own small reader in `hub-core/src/news.rs` (tags, CDATA, entities). No XML crate.
- "Depth" comes from the feed: with the whole text in the feed, 600 words or more is a long piece and the reading time is words divided by 220. Without the text, the default of the source counts.
- The image is only an address (https). The window loads it itself, so the CSP allows `img-src https:`. The app stores no pictures.
- Fetching is a separate command (`refresh_news`), called by the page after "bijwerken" and when Start opens, at most once per 50 minutes. It is not part of `sync_now` and not part of the background sync, so the agenda never waits for a news site.
- The two-hour change needs no timer: the page picks from the stored pieces with the block number of the clock (`lib/news.ts`). A small arrow steps to the next piece.
- Stored per piece: link, source, topic, title, a summary of at most 280 characters, image address, date, reading time. At most 10 per source, 30 days.

## Alternatives
- A feed crate (`feed-rs` or `rss`): more complete, but it pulls in an XML parser and more, against the lightweight rule. The fields we need are few, and wild feeds are sloppy anyway.
- An AI summary or ranking per interest: needs an account, a key and money per user. Not for a local app without accounts.
- A news API: one company in between that sees every request, and most cost money.
- Free text interests with a search engine behind them: no free and legal way to do that well.
- Fetching the picture in Rust and storing it: heavier (megabytes in the database) for no gain.
- Fetching inside `sync_now`: simpler, but "bijwerken" would wait up to 10 seconds per slow news site.

## Consequences
- With the news card on Start, the chosen news sites and their image servers see the IP address of the user, like a normal visit. The window "Nieuws aanpassen" says so. Images are requested without a referrer.
- `img-src https:` is wider than before: any https picture may load in the window. Scripts and other content stay blocked.
- The source list will age. A source that stops answering shows up in the window ("Geen antwoord van"). The list lives in one array, with a test that every topic has a source.
- Headlines and summaries are shown with the name of the source and open the original page. The app shows a short part only, never the full text.
- The reader is lenient: a feed it cannot read gives no items and counts as a miss. After three misses in a row a round stops (probably no internet).
