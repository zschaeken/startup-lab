# 0011: Start v7, a free grid with a style per card

- Date: 2026-12-09
- Status: accepted (built, waiting for Zjef's look at the real app)

## Context
Zjef did not like Start v6 enough. Cards followed a fixed order, so he could not put two link cards under each other. On a wide window the cards only got wider and stayed mostly empty. Dragging swapped cards in a list and felt choppy. The cards looked plain. The hover glow and shadow of 2026-12-09 made the first hover after every start stutter, and Zjef chose the option without stutter.

## Decision
- Every card has its own place and size in cells (`x`, `y`, `w`, `h`), saved in the `start_layout` JSON (version 2). Version 1 (only an order) is read and placed the way it looked.
- Cells have a fixed size. A wider window gets more columns, not wider cards.
- In edit mode you drag a card for real: it follows the mouse, swings on a spring from the point where you grabbed it, and the other cards slide away. Two cards of the same size swap, anything else is pushed down.
- You resize a card by its corner, within a minimum and maximum per kind.
- Each card has a style (Glas, Tint, Vol) and a colour. A link card takes its colour from its own logo by default, computed locally from the stored icon. A bar at the bottom of the page sets style and colour for the chosen card.
- Hover moves small things only (logo, arrow, the big faded logo). The card itself does not rise and has no glow or shadow layer.

## Alternatives
- Keep the order list and only add card sizes. Not chosen: you still cannot say where a card goes.
- A drag library (for example gridstack). Not chosen: the lightweight rule, and the maths is about 100 lines with tests.
- Fetch a preview image or theme colour from the site. Not chosen now: it needs new Rust code and network requests, and the logo already gives a colour. Can come later.
- Warm up the glow and shadow after the start. Not chosen: it removed about half of the stutter and cost a frozen frame at every start.

## Consequences
- Start can have gaps: a removed card leaves a hole until you move something there. Empty rows are removed.
- In a narrow window cards that do not fit move up in reading order. A change made in that state is saved the way it looks, so a wide arrangement can be lost by editing in a narrow window.
- The swing needs a `requestAnimationFrame` loop. It only runs while a card is held and still moves.
- The Figma Start screens are now two versions behind (v5).
