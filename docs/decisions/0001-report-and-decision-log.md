# 0001: Keep a report log and decision records

- Date: 2026-12-07
- Status: accepted

## Context
The project is built with help from AI. AI has no memory between sessions, and I need to explain my choices later.

## Decision
Every change gets an entry in REPORT.md. Big choices get a record in docs/decisions/. CLAUDE.md holds the current state and rules.

## Alternatives
Only git commit messages: too short, no "why". A wiki: separate from the code, gets outdated.

## Consequences
A bit more work per commit. In return, anyone (or any AI) can pick up the project quickly.
