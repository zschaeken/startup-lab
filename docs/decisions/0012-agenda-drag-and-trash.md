# 0012: Drag and drop in the Agenda, with a trash of 30 days

- Date: 2026-12-09
- Status: accepted (built, in the installed app since the build of 2026-12-09 18:44)

## Context
Zjef wants to change the time of an activity by dragging it, and to delete by dragging to a trash can. The trash must keep what was deleted for a while, in case it was an accident. This must also work for items from a linked agenda (Canvas, Outlook). Those come from a feed: every update replaces all events of that source, so the app cannot simply change or delete them.

## Decision
- In the week view every block with a start and end time can be dragged (pointer events). It snaps to 15 minutes and keeps its length. A drop outside the grid changes nothing.
- A trash button in the Agenda toolbar is the drop target and opens the list of what is in the trash ("Terugzetten").
- Own activities: a move changes the activity itself. A delete sets `deleted_at` (soft delete).
- Feed events: the app stores what the user did next to the feed, keyed by the item key. Table `moves` holds the new time plus the source time at that moment (`original_start`). Table `hidden` holds trashed events with their title and time.
- A move only counts while the source still has the event at `original_start`. When the school moves the lesson itself, the source wins.
- Trash keeps things 30 days (`TRASH_DAYS`). After that own activities are really deleted. A trashed feed event leaves the list but stays hidden for as long as the source still offers it.
- No confirm question before deleting. An undo bar (6 seconds, Ctrl Z) and the trash replace it. Only a weekly series still asks "Alleen deze / Deze en volgende", in the popover.

## Alternatives
- Change feed events in table `events`. Not chosen: the next update overwrites it.
- Copy a moved lesson into an own activity and hide the original. Not chosen: the lesson would lose its link with the source (room changes, cancellations).
- Keep a moved lesson moved for ever, also when the source changes. Not chosen: a real change by the school is more important than an old drag.
- HTML drag and drop. Not chosen: it does not start in the Windows WebView (same as on Start).
- A trash zone that appears at the bottom while dragging. Not chosen: nothing new may appear at the moment of picking up, and a button that is always there is also the way into the list.

## Consequences
- Schema version 9: column `activities.deleted_at`, tables `moves` and `hidden`. Renaming or deleting an agenda takes them along (`FEED_KEY_TABLES`).
- Every query on activities that shows them must filter `deleted_at IS NULL`.
- The drag copy is a small layer that is always there (invisible), so the first pick-up builds little: measured in the installed app, the first pick-up after a start has a slowest frame of 67 ms, later drags none over 30 ms.
- Not in this version: dragging in the month view, dragging to another week, dragging whole-day items and deadlines, resizing a block, a swing like on Start.
