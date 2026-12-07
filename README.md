# Codivra Solutions CRM

A private Next.js App Router workspace backed by PostgreSQL. Admins handle intake and assignment. Sales staff work on their assigned opportunities, log calls from their existing SIM, and keep their follow-ups alongside customer history.

## Run locally

Use Node.js 22.12 or a newer supported LTS release, npm, and PostgreSQL. The Docker example binds PostgreSQL to loopback.

```powershell
npm ci
Copy-Item .env.example .env
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
docker compose up -d db
npm run db:setup
npx prisma generate
npm run db:seed
npm run dev
```

Run the secret command twice and put different values in `BETTER_AUTH_SECRET` and `WEBSITE_SECRET` before starting. Open http://localhost:3000. For local fictional data, use `admin@example.test`, `asha@example.test`, or `rohan@example.test` with `LocalCRM-demo-2026!`. Use a separate, empty database for production.

You can also set `DATABASE_URL` to an existing PostgreSQL instance. On a supported platform, `npm run db:local` runs the bundled development PostgreSQL binary in a dedicated terminal. For this option, set `DATABASE_URL=postgresql://crm:crm@127.0.0.1:55432/crm` and skip the Docker command. Keep that terminal open while using the app.

To create a real first Admin, set `CRM_ADMIN_EMAIL`, `CRM_ADMIN_PASSWORD` and optionally `CRM_ADMIN_NAME` in your shell, then run `npm run admin:create`. This also installs the default service catalog. Clear the password variable afterwards. To let the first Admin choose their own password, set `CRM_ADMIN_EMAIL` and run `npm run admin:invite`. Share the printed 24-hour setup link privately. Create other accounts through private invitations in Admin Settings. Copy and share the invitation privately during manual setup. Invitations are single-use and expire after 24 hours.

## Deployment

Use an existing Linux host that supports commercial use and a Node process. Give the application an HTTPS hostname, a PostgreSQL database with backups, and a service account with access to its environment file. Set `BETTER_AUTH_URL` to the public origin. Keep database credentials and provider secrets out of frontend code and proxy logs.

Deploy with `npm ci`, `npm run build`, and `npm run db:setup`. Run `npm start` behind your HTTPS reverse proxy and run `npm run worker` as a second service with automatic restart. Give the reverse proxy a bounded request body size, such as 11 MB for staff uploads, and rate-limit sign-in and public webhook traffic at the edge. Keep the database private. A typical service unit uses a working directory such as `/srv/codivra-crm`, `EnvironmentFile=/etc/codivra-crm.env`, `User=codivra`, and `Restart=on-failure`. Use separate units for `ExecStart=/usr/bin/npm start` and `ExecStart=/usr/bin/npm run worker`.

Review database backups, restore procedure, provider billing dashboards, and database retention on your chosen infrastructure. The app's counters cover CRM operations. Shared accounts, provider-side processing and storage, and provider quota periods can change the amount available.

## Website intake

See [server-side example](examples/website-intake.ts) and [sample payload](examples/website-intake.json). POST JSON to `/api/intake` with `Authorization: Bearer <WEBSITE_SECRET>`. Website submissions preserve metadata and create a new opportunity under the matched contact. Reuse the original `submissionId` on retries. A 201 is a new capture and 200 is a replay. 429 requests can retry after the indicated delay. Keep the existing enquiry delivery active and forward asynchronously from the website server. Route integration errors to the existing site's support or retry mechanism.

## Providers

### Manual and mock

Set each channel to `manual`, `mock`, or `live` through `RESEND_MODE` and `META_MODE`. Manual links open the device app. Staff record what happened separately. Mock mode never calls either email or WhatsApp provider. To exercise the PostgreSQL worker, enable mock mode and run:

```powershell
npm run mock -- meta +12025550101 "Can you send the quote?"
npm run mock -- resend lead0@example.test "Thanks for the proposal"
npm run worker -- --once
```

For a mock email reply by CRM token, append the mock outbound activity UUID to the command. Mock processing uses the same matching and queue path. Use fictional data for tests.

### Resend

Verify a sending domain and set `EMAIL_FROM`, `RESEND_API_KEY`, and `EMAIL_REPLY_DOMAIN`. Configure a dedicated inbound subdomain with the MX record shown in Resend. Preserve existing mail by leaving the primary domain's MX records in place. Ensure your receiving route accepts the `reply+<token>` local part. Register `/api/webhooks/resend` for incoming emails and outbound delivery, bounce and complaint events. Set `RESEND_WEBHOOK_SECRET` to the signing secret and switch to live only after testing the domain and inbound routing. The worker fetches the received email from Resend and renders it as text. With Cloudinary configured, it imports up to four supported images or clips per email and shows how many files were imported. [Resend attachment API](https://resend.com/docs/api-reference/emails/list-received-email-attachments)

The published Free quota is 100 emails daily and 3,000 monthly. The CRM defaults are 50 and 1,500 outbound reservations. Incoming and other account activity can consume the provider allowance. Lower `EMAIL_DAILY_CAP` and `EMAIL_MONTHLY_CAP` as needed. Share invitations manually whenever provider capacity is unavailable. [Resend pricing](https://resend.com/pricing)

### Meta WhatsApp

Configure a WhatsApp Business account and phone number through Meta. Set `META_VERSION` to the Graph API version chosen for the integration, `META_PHONE_ID`, `META_TOKEN`, `META_APP_SECRET`, and a separate random `META_VERIFY_TOKEN`. Use `/api/webhooks/meta` for verification and signed messages and subscribe the app to the business account's messages webhook. Confirm the actual account and number on Meta before enabling live. The worker verifies the configured phone ID after the handler authenticates the webhook.

The subscription-free reply path requires an open 24-hour customer service window and free allowance available for this number. Meta publishes 1,000 free service messages per number per month. Meta blocks delivery after the allowance runs out when no payment method is attached. Before enabling replies, verify there is no payment method in Meta Billing Hub and set `META_FREE_ONLY_CONFIRMED=true`. Set `META_BILLING_TIMEZONE` to the account's billing timezone and set `META_FREE_MONTHLY_CAP` to a conservative share of the allowance. The default is zero. The app reserves one slot per CRM request in that billing month. Leave room for activity outside the CRM. The CRM only submits free-form text replies. [Meta pricing documentation](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)

If staff use the WhatsApp Business app, check account and region eligibility for official Coexistence through Meta onboarding. Continue using the manual workflow until app-originated event handling and historical sync have been implemented and verified for the account. [Meta Coexistence onboarding](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users)

### Cloudinary

Create a Free product environment, set its credentials in `CLOUDINARY_URL`, and confirm authenticated upload and private download in your account. Staff can upload JPEG, PNG and WebP images up to 4 MB and MP4 clips up to 10 MB. The CRM proxies authenticated media through a lead-authorized route. Use a document host with restricted access for proposals and save the link from a lead. File hosts must grant access to staff independently. Sending a link to a customer is a separate action.

Cloudinary's Free plan publishes 25 credits for storage, bandwidth, and transformations. `MEDIA_MONTHLY_BYTES` controls upload bytes, not Cloudinary credits. Monitor remaining credits, storage, and egress in the provider dashboard. [Cloudinary plans](https://cloudinary.com/documentation/billing_and_plans)

## Reporting definitions

Dates and task windows display in Asia/Kolkata. Reports select nonarchived leads created in the chosen range. The pipeline shows current stages. Funnel milestones count leads with a stage recorded as current or in the timeline, and leads can skip milestones. Stage aging uses the latest entry into the current stage, falling back to creation when stage history is missing. Source conversion divides won leads by all leads from that source. The closed-lead win rate divides wins by wins plus losses. Estimated open value and actual won value are grouped by currency. First recorded response uses the earliest qualifying response for each of the 500 latest selected leads with available activity.

An assigned open lead appears in the owner's first-response notifications after one elapsed hour. After four elapsed hours it appears in Admin escalations, including when it is unassigned. Qualifying responses are accepted outbound email or WhatsApp messages, connected outbound calls or outbound calls with a callback requested, and manual interactions recorded as outbound. Reminders appear in the CRM on page load. They do not send email or push notifications.

Saved lead views are private to the account that created them. Admins can select up to 25 visible leads per bulk assignment, which also transfers open follow-ups. Proposal versions retain a private document URL, amount, currency, and outline. Mark a version sent after sharing it externally, then record the customer's decision as accepted or declined.

## Client operations

- **Projects** shows handoffs created when a deal moves to Won. Admins can assign delivery ownership separately from sales ownership. The handoff includes kickoff, client assets, sales commitments and the onboarding checklist.
- **Clients** groups accessible opportunities by company name, or by contact when the company is blank. Use the client profile to find contacts, prior deals, proposal documents and project handoffs.
- **Invoices and payments** on a lead tracks advances and milestone invoices. Enter the due date, currency and optional private invoice link, then record partial or full payments as receipts. Balances are grouped by currency.
- **Renewals** on a lead tracks a service's next renewal and reminder window. Open **Notifications** to see upcoming or overdue renewals. Record the next due date after renewing, or end tracking when a service ends.
- **Automatic lead routing** in Admin Settings supports a fixed active sales owner, least open workload, or keeping a lead unassigned. Service rules override the workspace default. This applies to newly created intake and to leads Admin saves with Automatic assignment. Admin can override the owner when creating or reassigning a lead.
- **Follow-ups** supports both follow-ups and meetings. Enable the private calendar link and add it by URL in Google Calendar on desktop for a one-way subscription. Google controls refresh timing. For time-sensitive notifications, use **Add to Google Calendar** on an individual task and configure its reminder when saving. Replacing or disabling the feed revokes the previous URL.
- **Forecast** groups monthly expected pipeline value, probability-weighted value, won deals and actual receipts by currency. Set the expected close date and optional probability on the opportunity. A blank probability uses the stage default.

## Future upgrades

The `Call` record has a stable internal ID, with optional provider, provider call ID, connection timestamp, provider events, duration and recording metadata. A later browser softphone adapter can provision short-lived SDK credentials for signed-in staff, authorize the selected lead, store the provider ID on a new call, and append signed lifecycle events to the same record. Keep the call outcome and call notes workflow linked to that ID. Check Indian mobile coverage, allowed caller ID, microphone support, and pricing before choosing a provider. Gate any recording behind consent, retention and restricted access. An infrastructure move needs a PostgreSQL backup and restore, the same migration history, and the same Cloudinary environment or a planned asset migration.

Raise a quota only after confirming account capacity. Keep outbound generation, provider acceptance and delivery as independent states. Where a timeout is ambiguous, check the provider before retrying the send.

See [verification report](VERIFICATION.md) for test results and remaining limitations.
