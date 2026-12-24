# One-hour class reminders

## Recipients and behaviour

- In Dashboard > Live Videos > Add/Edit Session, select one or more **Instructors**.
  These admins receive class reminders without buying a student subscription.
  The existing approval-alert admin is a separate responsibility. Selecting an
  instructor does not restrict which admins can approve registrations or start classes.
- Students qualify only when approved and their access expires **after** the
  scheduled class start. Pending, expired, deleted-account and other-session
  registrations do not qualify. Multiple registrations for the same student
  do not produce duplicate reminders for the same occurrence.
- SMS and inbox reminders are sent for every daily/weekly occurrence. Admins
  now have the same navbar message dropdown and inbox, scoped to their own account.
- Existing sessions are not assigned teachers automatically. Edit them to choose
  instructors; active students still receive reminders in the meantime. New
  sessions and session edits require at least one instructor.
- Messages include the session, scheduled time and timezone, duration, and a link
  to the student's Class page or the instructor's dashboard. They do not start
  classes automatically. Instructor reminders say to start the class.
- A run discovers occurrences within the next hour. A healthy worker targets
  approximately 60 minutes before class, subject to scan duration, load and SMS
  delivery latency. After downtime, or approval/assignment during that hour,
  it sends a catch-up reminder with the actual remaining minutes. Nothing is
  sent for an occurrence that has already started.
- Schedules, approvals, account existence and instructor assignments are checked
  again before delivery. Already-sent notifications cannot be recalled when an
  admin changes a schedule; a new start time is a new occurrence.

## Production setup on Render

The web app runs the new worker by default while its process is running. A web
process that sleeps or is stopped cannot execute timers. For independent,
reliable scheduling, deploy **one** of these additional services from this repo:

1. Recommended: a Render **Cron Job**, build command `npm ci`, schedule
   `* * * * *`, command `npm run reminders:sessions -- --once`.
2. Alternatively, a Render **Background Worker**, build command `npm ci`, start
   command `npm run reminders:sessions`. It runs immediately and waits 60 seconds
   after each completed scan before the next one; scans do not overlap locally.

See [Render cron setup](https://render.com/docs/cronjobs) and
[background workers](https://render.com/docs/background-workers). Cron commands
exit after each run; the background worker runs continuously. These are separate
Render services and can incur hosting charges. This code change does not create
or configure a Render service for you.

Configure the new service with the same values as the web service:

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | Same database as the web app |
| `HUBTEL_CLIENT_ID` | Existing SMS credentials |
| `HUBTEL_CLIENT_SECRET` | Existing SMS credentials |
| `HUBTEL_SENDER_ID` | Approved sender |
| `HUBTEL_SMS_ENDPOINT` | Existing endpoint; defaults to `https://smsc.hubtel.com/v1/messages/send` |
| `SITE_URL` | Public HTTPS URL used in reminder links |
| `TZ` | Same timezone on **both** services; use `Africa/Accra` for the current Ghana timetable |

After configuring the standalone service, set `SESSION_REMINDERS_IN_WEB=false`
on the **web** service to avoid redundant scans. Duplicate protection still works
if multiple instances run. Do not change `TZ` without checking existing session
times and first dates: the existing timetable uses server-local calendar values,
not each visitor's timezone. The Add/Edit form displays the server's timezone.

The old 24-hour access-expiry reminder worker remains unchanged and still runs
in the web process; this standalone command handles class-start reminders only.

## Delivery safety and operations

`sessionreminders` persists one primary key per session, occurrence, account role
and account ID. Inbox and SMS states are independent. Workers claim work with
atomic, majority-acknowledged writes, so routine retries, process restarts and
concurrent workers do not duplicate sends. Inbox writes use a stable message ID
and can safely recover after interruptions. Reminder records expire after 90 days;
delivered inbox messages are not removed by that cleanup.

Hubtel acceptance is not a guarantee of handset delivery. The reminder sender
checks the provider status, retains the provider message ID where supplied, and
never uses a GET-to-POST retry. See [Hubtel delivery and response codes](https://code.hubtel.com/docs/guides/sms-delivery).

- Explicitly safe failures (rate limiting, DNS/refused connections, missing
  configuration, provider status 12 for low credit) retry with bounded backoff,
  at most five attempts, and only before class start. Invalid recipients and
  other explicit permanent rejections are terminal failures.
- Timeouts, ambiguous responses and interrupted external sends become `unknown`.
  They are **not** automatically resent: Hubtel might already have accepted them.
  Inspect worker logs and Hubtel before manually deciding whether to resend.
- Exactly-once delivery across MongoDB and an external SMS gateway is not
  guaranteed. A crash after claiming but before sending can leave an unsent
  reminder flagged for review. This deliberately favours avoiding duplicate SMS.
- Query `sessionreminders` by `smsStatus: 'failed'` or `'unknown'` to investigate
  failures. Logs identify the reminder and a safe error code, not credentials,
  phone numbers or message contents. SMS/inbox failures do not undo approvals.
- Enable Render failure notifications and monitor these delivery states and logs,
  not only process exit codes. Individual provider failures may coexist with a
  successful scan. Keep sufficient Hubtel credit and valid international numbers.

No new dependency or database migration is required. Mongoose creates the new
collection and indexes; the primary-key uniqueness used for deduplication does
not depend on background index creation.

## Verification

`npm test` runs offline schedule, reminder, provider-response, inbox ownership,
controller and dashboard DOM tests. They do not load `.env`, contact Hubtel, or
connect to the production database.

`npm run test:integration` additionally uses a disposable MongoDB replica set for
real database concurrency checks; it requires a local/downloadable MongoDB binary.
The integration tests also stub SMS sends. Do not run the reminder CLI against
production just to test it: it sends real notifications to all eligible recipients.
