# 0008: Start page in place of the Links and Templates pages

- Date: 2026-12-08
- Status: accepted

## Context
The app had four places in the sidebar: Agenda, Templates, Links and Instellingen. Zjef plans many more features, and a tab per feature would make the sidebar long and busy. In Figma (page "★ Blok, huidig ontwerp") he chose a calm start page (Hub v5) and a structured Instellingen with search.

## Decision
- The sidebar holds only places you look at: Start and Agenda, with Instellingen at the bottom. Things you set up once go in Instellingen. Actions sit where you use them. A new feature does not get its own tab.
- Start replaces the Links page. Links are cards or folders (one folder per group) on Start, and you add or change them in a dialog from Start.
- Templates are called "sjablonen" in the UI. You make one with "Bewaar als sjabloon" in Nieuwe activiteit and manage them in Instellingen > Sjablonen. The Templates page is gone.
- The order of the cards on Start is stored as JSON in the table `preferences` (key `start_layout`, at most 20 KB). Until the user moves something, Start shows a default layout.
- New command `update_link`, because links can now be changed after adding them. A new URL clears the saved logo, so it is fetched again.
- Instellingen gets its own navigation with search in place of the sidebar (categories Algemeen, Weergave, Agenda's, Sjablonen, Over Blok).

## Alternatives
- Keep Links and Templates as tabs: simple, but it does not scale to more features.
- Store the layout in its own table: more work for a short list of names that is only read and written as a whole.
- A fixed start page without edit mode: less work, but Zjef wants to choose what he sees.

## Consequences
- Dragging cards uses pointer events, not HTML drag and drop. HTML drag and drop did not start in the Windows WebView during the test, and pointer events work the same on Windows and macOS without a Tauri setting.
- A link can exist without a card on Start. It is still found by the search on Start and inside its folder.
- Animations are a separate step for Fable (`docs/product/fable-prompt.md`).
