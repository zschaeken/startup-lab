# 0014: Public download page and GitHub releases

- Date: 2026-12-09
- Status: accepted, hosting replaced by decision 0015

## Context
Onefold was only installed on Zjef's laptop. The Mac build was a private run artifact (decision 0003: nothing published). Zjef asked for a professional download page for Windows and Mac in the style of the app, on a subdomain of couchfrog.com or else on a new Vercel project.

## Decision
- The page is a static folder `site/` in this repo (plain HTML and CSS, no framework, no build step, no script or font from outside).
- Vercel project `onefold` is linked to this repo with root directory `site`. A push to main deploys it. Vercel skips the build when nothing in `site/` changed (`git diff --quiet HEAD^ HEAD -- .`).
- The installers are assets of a GitHub release with fixed names: `Onefold-Windows-setup.exe` and `Onefold-Mac.dmg`. The page links to `releases/latest/download/<name>`, so a new version needs no change to the page.
- Address: `onefold-livid.vercel.app` works now. `onefold.couchfrog.com` is added to the Vercel project and needs one CNAME record at Cloudflare, which only Zjef can add.
- The page tells the truth about the state: not signed (Windows SmartScreen, macOS Gatekeeper), and the Mac version was never tried by a person on a real Mac.

## Alternatives
- Installers inside the Vercel deployment: every version would need a commit of binary files. Rejected, git is not for binaries.
- Next.js or SvelteKit for the page: more to keep up to date for one page. Rejected.
- Waiting for code signing first: costs money and the project is a portfolio piece. The page explains the warning instead.

## Consequences
- Anyone can download the app now. The Mac tester rule from decision 0003 (only when the MVP is complete) no longer holds the Mac version back: it is public as "testversie".
- A new version means: build on Windows, download the dmg from the Mac build, `gh release create vX.Y.Z` with both files under the fixed names, and change the sizes and version on the page.
- The name is public now. The trademark check from decision 0009 (BOIP, EUIPO 018574003 in classes 25 and 35) is still not done and matters more.
- The pictures on the page come from `?demo=show`. Never use Zjef's own screen for them.
