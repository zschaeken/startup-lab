# 0018: One card "Openbaar vervoer" that plans the trip itself (Transitous through our Worker)

- Date: 2026-12-14
- Status: built, waiting for Zjef's yes to the terms of Transitous (open source, not commercial). Replaces the cards Trein, Bus and Route of decisions 0016 and 0017.

## Context
Zjef did not want the fixed Route card (a bus stop, a station, a transfer time to fill in). He wants: "I am here and want to get to there by public transport", the app makes the route itself, shows the earliest option first and lets you pick a later one. And the Trein and Bus cards should be one card.

That needs a real journey planner. De Lijn's free product has none, iRail only knows trains, and Google's planner is a paid service. Transitous (transitous.org) is a free planner run by volunteers for all of Europe (MOTIS 2). Checked live on 2026-12-14: it knows the De Lijn stops, plans a trip from Gasthuisberg to Hasselt by itself (walk, bus 41, walk, IC, walk), gives live times for buses and trains where they exist, platforms, and a cursor for later trips.

Its terms (transitous.org/api, read on 2026-12-14):
- only for open source apps ("light prototype testing before that is fine"), and no commercial use;
- a User-Agent with app name, version and a contact;
- a visible link to transitous.org/sources, and the OpenStreetMap attribution;
- more than about 720 route requests a day, many users or automated requests: talk to them first (Matrix channel);
- they log IP address, time and the requested address (with the from and to places) for up to 2 days.

## Decision
- One card `travel` ("Openbaar vervoer"). Setup: two places, "Van" and "Naar", each searched and picked (a stop, a station, an address or a place). Stored as card data `travel` (name, municipality, kind, latitude and longitude of both).
- The card shows one trip of the planner at a time, the next one first (changed on 2026-12-14: the first version was a list of five rows, which Zjef found not clean). On top the departure and arrival in big digits and how long until you must leave, under it the trip as a timeline from top to bottom: stops with their hour, a coloured line per ride, dots for walking, the platform or track in a frame. Arrows at the bottom go to a later or earlier trip; at the end the arrow asks the next page. A button swaps from and to (the trip back), and is saved.
- The app asks our own Worker (`/api/reis/zoek?q=` and `/api/reis/plan?van=&naar=&verder=`), the Worker asks Transitous with the User-Agent `Onefold/0.1 (https://onefold.zschaeken.com)`. So Transitous sees the IP address of Cloudflare, not of the user, and the planner can be replaced in the Worker without a new app. The Worker returns a small own JSON and stores nothing.
- Points are rounded to 5 decimals (about a meter). What leaves the laptop: the search word for a place, or the two points of the trip.
- To stay light for Transitous: Cloudflare keeps a plan 60 seconds and a place search a day, Rust remembers a plan a minute, and the app asks a new plan at most every 5 minutes (`TRAVEL_EVERY_MS`), sooner only when fewer than 3 trips are left. Only while the card is on Home and Home is on screen.
- The old cards on someone's Home (`train`, `bus`, `route`) become `travel` at the same place (`RENAMED` in `start.ts`). Their old card data stays in the database but is not read anymore.
- Removed: `hub-core/src/train.rs`, `bus.rs`, `lib/train.ts`, `bus.ts`, `route.ts`, the commands `load_trains`, `search_bus_stops`, `load_buses`, and the De Lijn routes of the Worker.

## Open
- Transitous asks for open source: the repo is public but has no license yet. Zjef picks one (MIT is the simplest). Until then this counts as prototype testing.
- No commercial use. If Onefold ever earns money, the Worker must switch to a paid planner (Google Routes or another). Prices are not checked.
- The secret `DELIJN_KEY` on the Worker is not used anymore. Zjef can remove it (`npx wrangler@4 secret delete DELIJN_KEY`) or keep it for later.
- With many users the Worker sends all their plans to Transitous under one name: above about 720 plans a day, contact them first.

## Consequences
- One card instead of three, and any trip in Belgium (and Europe), not only one fixed route.
- Depends on a free service of volunteers that can stop serving any app. If it is down, the card shows "de routeplanner geeft nu geen antwoord" and the rest of the app keeps working.
- Train-only details of iRail (the moment after your last lesson) are gone: the card always plans from now.
