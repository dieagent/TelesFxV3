# Handoff status — main

Updated: 29 Dec 2026, about 5:25 AM IST.

## Done on `main`

`main` is `30e461912aa71855981e85207a4dec7789ce69fd` (`Merge pull request #12`).

- PR #12 is merged. It includes the e2e harness from PR #10, hub navigation fixes, Back/Home on non-home screens, edit-or-delete on callback navigation, and `BUGS.md` with 0 remaining findings after the last local `npm run test:e2e`.
- Rich copy from PR #11 is on `main`: `src/copy/**`, `content/copy/variants.en.json`, and `POST /api/telegram/preview-rich`.
- Supabase `copy_variants` exists and has 1088 rows.
- `publication_enabled` is `false`. `signal_publish_mode` is `manual`.
- Production health at `https://teles-fx-v3.vercel.app/api/health` returned Live, mid `3602.84`, 2 decimals.

## Deployed

Production alias: `https://teles-fx-v3.vercel.app`

Latest ready production deployment: `dpl_21UfxrQXcQ1R9Pn7uiC4UgnUdCj6` (`https://teles-fx-v3-3niim2ha0-teles-ads.vercel.app`), created 2026-12-28 23:52 UTC.

That deployment is **not** commit `30e4619`. Its `src/lib/copy/send.ts` is the pre-PR-12 rich sender (`sendCopy` still delegates to `sendCopyToChat`). PR #12 navigation fixes are on `main` and are not confirmed live.

Vercel CLI deploy was skipped: `vercel whoami` reports logged out, and a full file upload is not a quick deploy.

## Half-done

- Live smoke of `/start`, Live Market, Chart, Calendar, VIP, Back/Home, and the timeframe switcher was not run after PR #12.
- Owner `7049127887` was not sent the 11 v5 card previews, the rotation demo, or the fixed-screen previews in this handoff.
- PR #10 is still open. Its harness landed through PR #12. Later PR #10 commits only merge `main` back into the QA branch.
- PR #5 is still open and stale. Its rich-message and emoji-import work is already superseded on `main`.
- PR #13 (`cursor/start-home-copy-47c2`, head `6e4698d`) is open and not on `main`. It changes `/start`, drops slogan headings, keeps the brand in the footer, and colors main CTA buttons. Base shown on the PR is still `a4c7b7f`, so it needs a rebase onto `30e4619` before merge.

## Known bugs and gaps

- Production is behind `main`. Do not treat the live bot as PR #12 until a new production deploy finishes.
- Hub navigation now edits rich blocks with `editMessageText`. It does not call `editMessageMedia`.
- If rich-block send fails, `present.ts` falls back to HTML without the photo and buttons in that fallback path.
- Legacy handlers in `src/lib/bot/bot.ts` still contain em-dash placeholders. Hub callbacks usually intercept those paths, but the dead code is still there.
- `docs/HANDOFF.md` is stale. It still tells the next agent to merge PR #10 and fix the old UI bugs.
- This environment cannot log in to the Vercel CLI. Previous production deploys used the Vercel API file upload.

## Next steps

1. Deploy `main` at `30e4619` to Vercel project `teles-fx-v3`, then confirm production serves the PR #12 `send.ts`.
2. Live-smoke `@TelesFxV3bot` and send owner `7049127887` the card, rotation, and fixed-screen previews. Keep publication off.
3. Rebase and review PR #13, then merge only if CI is green and the nav fixes stay intact.
4. Close PR #10 and PR #5 after confirming nothing unique is left on those branches.
5. Update `docs/HANDOFF.md` so it matches this status.
