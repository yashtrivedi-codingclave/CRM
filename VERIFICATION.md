# CRM verification

Verification uses fictional records in an isolated PostgreSQL database on loopback. The browser test opens Admin and two separate Sales sessions. It uses real authentication, browser form submissions, HTTP routes, Prisma and the durable worker.

## Reproduce

Start PostgreSQL and Next.js using the [README](README.md). Seed fictional accounts and select Mock for Meta and Resend. With the app reachable, set `CRM_TEST_BROWSER` to the Chrome or Edge executable and run `npm run verify`. The command creates fictional leads and mock events in the test database. Set `CRM_TEST_SCREENSHOT` to an optional output path. Run `npm run check` for TypeScript and `npm run build` for the production bundle.

## Build and database
The production Next.js build and its TypeScript check passed. Both checked-in migrations were applied to local PostgreSQL. Prisma's schema comparison reported no differences. The dependency audit reported zero known vulnerabilities at verification time.

## Acceptance checks

| Flow | Verification |
| --- | --- |
| Website quote and replay | Local HTTP intake returned 201 on first receipt and 200 on replay. One capture remains and original requirements appear in the timeline. |
| Initial assignment and scoped access | Browser checked one assigned Sales user and a second Sales user. The second user was denied the lead page, lead data API, media route and CSV export. |
| WhatsApp matching | The mock Meta payload passed through the worker into the matching lead timeline. Two open opportunities produced an ambiguous capture. |
| SIM call workflow | Browser checked the `tel:` link and submitted the call form at a mobile viewport. Discussion, budget, commitment and follow-up persisted. Physical handset dialing needs a device check. |
| Email reply matching | A mock outbound proposal was followed by a mock inbound reply linked by its CRM reply token. The worker attached it to the same lead. |
| Media authorization | Local unauthorized request returned 404 for an existing fixture asset tied to another user's lead. The positive Cloudinary delivery check requires an authenticated asset in Codivra's account. |
| Free allowance and provider failures | Manual and mock modes are available. Live guards, quotas and draft retention are implemented. Account limits, signatures, provider acceptance, timeout reconciliation, delivery and remote media behavior require a live setup check. |
| Reassignment | The previous Sales owner lost page and API access. The new owner gained access and received the open follow-up. The call retained the original author's ID. |
| CSV import | A browser check uploaded a file, mapped a nonstandard contact-name column, previewed the valid row, imported it and confirmed the saved opportunity in PostgreSQL. |
| Local credentials and database | Prisma migration, fictional seed, and local browser sign-in ran with no paid provider credentials. |
| Future calling | Existing Call IDs and authored notes can stay in place. The schema has optional provider identifiers, status events and recording metadata. |

## Neon and Cloudinary setup

Both checked-in CRM migrations were applied to an empty Neon database. Prisma reported no schema differences. The running local app uses Neon and Cloudinary. The original demonstration database and its settings were preserved separately.

The Cloudinary account accepted an authenticated image upload and served it using a signed private download URL. The test asset was removed afterward. This provider check used a temporary image and did not exercise the signed-in CRM upload screen.

## Live setup and remaining limitations

The initial browser suite used fictional data and no live provider credentials. There is no public deployment or live testing for Meta and Resend. Local mock events enter the durable queue directly to exercise processing. Signed public webhook delivery, actual account allowances, provider status events, final email deliverability, and private image/video retrieval should be checked against the configured accounts before enabling live mode.

The current release uses a single workspace and one connected WhatsApp business number. WhatsApp Business app Coexistence history and attaching files directly to outbound replies are pending. Staff can share a document link explicitly. The worker can ingest supported inbound email and WhatsApp images and videos after provider setup. Other inbound attachment types stay with the provider. Browser calling, call recordings and transcripts remain future work. The configuration and deployment guide covers the V1 manual alternatives and conditions for live activation.
