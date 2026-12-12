# 0015: Download page moves to Cloudflare on onefold.zschaeken.com

- Date: 2026-12-12
- Status: accepted (replaces the hosting part of decision 0014)

## Context
Zjef bought zschaeken.com at Cloudflare for his portfolio and personal projects. He wants Onefold on a subdomain there, hosted by Cloudflare, and the Vercel project turned off. The CNAME for `onefold.couchfrog.com` was never needed anymore after that: couchfrog.com belongs to Frog and sits in another Cloudflare account.

## Decision
- The page is served by Cloudflare Worker `onefold` with static assets only, on custom domain `onefold.zschaeken.com`. Config: `wrangler.jsonc` in the repo root, assets directory `./site`.
- Deploy by hand: `npx wrangler@4 deploy` in the repo root (needs `npx wrangler@4 login` once). Automatic: Workers Builds linked to this repo, deploy command `npx wrangler deploy`, branch main.
- The Vercel project `onefold` is paused. `onefold-livid.vercel.app` and `onefold.couchfrog.com` no longer answer.
- `og:image` on the page points to `https://onefold.zschaeken.com/img/og.jpg`.

## Alternatives
- Keep Vercel and only point the subdomain at it: Zjef wanted his own projects off Vercel. Rejected.
- Cloudflare Pages: Cloudflare now advises Workers with static assets for new sites. Rejected.

## Consequences
- Links shared with the old vercel.app address are dead.
- Without Workers Builds, a push to main does not change the live page. Run the deploy command by hand then.
- The installers still come from GitHub releases, so nothing changes for a new version.