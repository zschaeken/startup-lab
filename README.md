# startup-lab

Working name for a new start-up. The idea is not chosen yet. We find it in `docs/brainstorm/`.

## Status
Phase 1: MVP of Onefold (earlier names: Student Hub, Blok), a Windows desktop app that combines school calendar, deadlines, student job and other activities. See [REPORT.md](REPORT.md) for the latest state and [docs/product/hub-foundation.md](docs/product/hub-foundation.md) for the plan.

## Folder structure
| Folder | What goes in it |
|---|---|
| `docs/brainstorm/` | Raw ideas, problems, scoring of ideas |
| `docs/product/` | Product foundation: MVP scope, future upgrades, stack decisions |
| `docs/business/` | Lean canvas, target customer, roadmap |
| `docs/decisions/` | Decision records (why we chose X over Y) |
| `src/` | The product code |
| `tests/` | Tests for the code |
| `assets/` | Logos, images, mockups |
| `scripts/` | Helper scripts (sync, setup) |

## Key files
- `REPORT.md`: running log of every change. Updated with every commit.
- `CLAUDE.md`: rules and context for AI assistants working in this repo.
- `CHANGELOG.md`: short list of versions and what changed per version.

## Sync
```powershell
.\scripts\sync.ps1 "short message of what changed"
```
