# 0017: Bus card through our own Cloudflare Worker (De Lijn key stays on the server)

- Date: 2026-12-14
- Status: replaced by 0018 on 2026-12-14 (one card that plans the trip itself through Transitous). The De Lijn routes are gone from the Worker. Before that: accepted (Zjef chose option C), live since 2026-12-14 with Zjef's key.

## Context
The Trein card uses iRail, which only knows trains (NMBS). Zjef asked for the buses to the station too. De Lijn has open data ("Open Data Free" on data.delijn.be), but only with a personal subscription key. Limits per key (pasted by Zjef from the portal): 864.000 calls per day, 6.000 per minute per product, 240 per minute for the Kern APIs.

A key in the app is not secret: the repo is public and anyone can unpack the setup. Then someone else could use up the limits under Zjef's account.

Three options were weighed:
- A: a button that opens a route planner. No key, no live bus times.
- B: every user requests an own key and pastes it in Instellingen. A big hurdle for other users.
- C: the key lives on our own Worker (onefold.zschaeken.com), the app asks the Worker. Chosen by Zjef.

## Decision
- `worker/index.js` (the Worker that already serves `site/`) gets two routes: `/api/bus/haltes?q=` (search a stop by name) and `/api/bus/vertrek?halte=` (live departures at one stop). It runs only for paths without a file, so the download page is unchanged.
- The key is a Worker secret (`npx wrangler@4 secret put DELIJN_KEY`), set by Zjef himself. It is never in the repo, never in the app and never in an address (it goes in the header `Ocp-Apim-Subscription-Key`).
- The Worker returns a small own JSON (`haltes`: nummer, naam, gemeente; `vertrek`: lijn, bestemming, gepland, verwacht, geschrapt), so the app does not depend on the shape of the De Lijn answer. The public line number needs one extra call per line, cached for a week.
- Cloudflare's cache keeps departures 30 seconds, stop searches one day. Many users at the same stop then cost De Lijn one call per 30 seconds.
- What leaves the laptop: the search word for a stop, or the stop number. Nothing else. The Worker stores nothing (no log, no database).
- The app asks only while the Bus card is on Home and Home is on screen, at most every 2 minutes (`BUS_EVERY_MS`). Rust remembers an answer for one minute.
- Endpoint shape (paths, fields, the header) comes from the source of `pydelijn` (github.com/bollewolle/pydelijn, `client.py`), because the De Lijn docs pages gave 404. It notes that the live API sends `real-timeTijdstip` where the docs say `doorkomstTijdstip`: the Worker reads both.

## Update 2026-12-14: card Route (bus and train together)
- Zjef asked for bus and train combined, like Google Maps. A planner for any trip needs a real route planner (not in the free De Lijn product, too heavy for a Worker, or Google's paid service), so the card is a fixed route instead: bus from stop A to stop B, train from station C to D (or train first, then bus).
- `/api/bus/vertrek?halte=A&naar=B` gives every bus at A with its `aankomst` at B. The Worker finds the same trip (day, line and trip number from `doorkomstId`) in the departures at B. Checked live: Leuven Station perron 2 to Gasthuisberg Kliniek perron 2, line 43, 12 to 14 minutes.
- At the last stop of a line De Lijn shows no arrivals (checked: line 42 at Tienen Station). For a bus that ends at the station, the user fills in the ride time once (field "Busrit min").
- The window combines (`lib/route.ts`, `combine`): every first trip with the first second trip you still catch after the transfer time. The train is asked from the first bus arrival plus the transfer. A button opens the same route in Google Maps (only the names of start and end go to Google, and only on a click).

## Not done
- A planner for any trip, door to door.
- A rate limit per user on the Worker. The cache and the input checks keep it small for now. If the Worker gets abused: add the Workers rate limiting binding.

## Consequences
- Onefold now has a small server part. If the Worker is down or the key is missing, the card says "de busdienst van Onefold werkt nog niet" and the rest of the app keeps working.
- Checked against the real API on 2026-12-14 (raw answers read through `wrangler dev --remote`, the key never left Cloudflare): the field names of pydelijn are right. The search service gives no municipality, and a bus without a live position has no `real-timeTijdstip` (status GEENREALTIME), then the card shows the scheduled time.
- If Onefold gets many users, the 240 calls per minute of the Kern API can become the limit. De Lijn can raise it on request.
