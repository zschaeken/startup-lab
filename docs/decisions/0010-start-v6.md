# 0010: Start v6: wat komt er nu, een zoekbalk voor alles, ongedaan maken

- Date: 2026-12-08
- Status: accepted (decided by the assistant while Zjef was asleep, on his request "make the decisions yourself"). Zjef can still reject parts.
- Builds on: 0008 (Start page)

## Context
Job 4 of `docs/product/fable-prompt.md`: make Start feel like a well made app, while staying calm. First how Start is used on a normal day:

- Morning, before leaving: "what is the first thing today and when?" The Vandaag card showed only Outlook lessons, so a shift or training was missing (V3). You had to read a card to find the first item.
- Between lessons: "what is next, and where?" and "open Canvas quickly". The link cards were wide (3 of 12 columns) and left holes next to cards of 4 columns (V10).
- Evening: "what must I hand in?" and "plan something for tomorrow". Adding an activity or changing a setting meant leaving Start. Shortcuts only worked in Agenda and were written nowhere (V13).
- Any moment: a card removed by mistake was gone, and the empty page only told you where to click.

## Decision
Built:
- **A "what is next" line** next to the date under the greeting: "Nu bezig tot 10:30", "Straks om 13:30", "Morgen om 08:30" or "Vandaag inleveren", with the title. A click opens the usual popover. Logic: `nextUp` in `start.ts`.
- **The Vandaag card shows everything of today** that is not over yet (lessons, own activities, other calendars), and it is called "Vandaag" in "Kaart toevoegen" too. The stored key stays `outlook`, so saved layouts keep working.
- **One search bar for everything, Ctrl K from any place.** It finds links, agenda items of this and next week, and actions (Nieuwe activiteit, Link toevoegen, Naar Agenda, Nu bijwerken, Start aanpassen, Agenda's koppelen, Achtergrond kiezen, Sjablonen, Instellingen). Without a search word it lists the actions, so you see what the bar can do. Arrow keys and Enter work. Logic: `searchStart` and `ACTIONS` in `start.ts`.
- **Undo after removing a card**: a small bar "Kaart weggehaald, Ongedaan maken" for six seconds, and Ctrl Z.
- **No holes in the grid**: a link card is 2 of 12 columns, so six fit on a row and they fill up next to cards of 4.
- **A narrow window**: under 760 px of page width the grid has 8 columns, under 500 px it has 4 (CSS container query, no JavaScript).
- **A useful empty page**: a short text and a button "Kaart toevoegen" that opens the menu.

Not built, on purpose:
- Card sizes (small, medium, large): it adds a choice to every card and a new layout format. The fixed sizes fill the grid now.
- A folder that opens in a popover: the folder card already scrolls.
- Right-click on a card: edit mode already does the same, and a hidden menu is easy to miss.
- A separate shortcut list: the search bar shows the actions instead.

## Alternatives
- A command bar as its own window in the middle of the screen (like Spotlight). Not chosen: one search field that does both keeps the page calmer and needs no new window.
- Search in Rust over all events. Not chosen: the two loaded weeks are already in memory, so the search costs nothing extra and needs no new command.

## Consequences
- No Rust change, no new package. The search runs over data that is already loaded.
- The undo bar uses one timer of six seconds that only exists while the bar is shown.
- Ctrl K is handled in `+page.svelte` and works in Agenda and Instellingen too (it goes to Start first).
- The Figma screens of Start were not redrawn for v6. The app is the source of truth for these parts until that is done.
