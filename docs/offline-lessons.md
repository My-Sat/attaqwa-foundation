# Offline class lessons

Instructors can attach private video, audio, and PDF materials to a single scheduled class occurrence. Active subscribers see the most recently released lessons first under **Class > View materials**, including newly published corrections. A published occurrence suppresses the one-hour *live class* reminder for that occurrence; later occurrences are unaffected.

## Configure local and Render environments

Add these names as environment variables, with values from your own Cloudflare account. Never commit real values to Git.

| Variable | Value |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account ID. |
| `CLOUDFLARE_STREAM_API_TOKEN` | Account-scoped token with Stream Write permission. |
| `CLOUDFLARE_STREAM_CUSTOMER_CODE` | Code from a Hosted Videos embed URL, the part after `customer-` and before `.cloudflarestream.com`. |
| `R2_BUCKET_NAME` | `attaqwa-private-lessons` |
| `R2_ACCESS_KEY_ID` | R2 token's Access Key ID, **not** its Token value. |
| `R2_SECRET_ACCESS_KEY` | R2 token's Secret Access Key. |
| `R2_ENDPOINT` | Optional. Defaults to `https://<CLOUDFLARE_ACCOUNT_ID>.r2.cloudflarestorage.com`. |
| `TZ` | `Africa/Accra` on both local and Render so scheduled occurrences have the same clock time. |
| `OFFLINE_LESSON_NOTIFICATIONS_IN_WEB` | Optional. Set `false` on the web service only when a separate process runs `npm run reminders:offline`. |

`SITE_URL` should be the public HTTPS site URL for SMS links. Set the same environment variables in the Render web service before deploying; restart the service after editing them. Do not enable R2 public access.

The R2 bucket's CORS policy must allow your deployed origins and local development origin, and allow `PUT`, `GET`, and `HEAD` with the `Content-Type` header. CORS is a browser permission, not an access-control substitute: the bucket stays private and the server checks every subscriber request before issuing a short-lived URL.

## Instructor workflow

1. In **Dashboard > Sessions**, open the session's three-dot menu and choose **Offline materials**. Assigned instructors can manage that session. On legacy sessions with no assigned instructors, any admin can manage it.
2. Choose an upcoming class date (up to 30 occurrences ahead), or a completed class date from the last 90 days. A replacement requires explicit confirmation that the live class was missed. An in-progress class cannot be replaced.
3. Open the draft and enter a material title, choose its type, then select a file. For video, confirm the maximum length. **Upload material** becomes available only after valid inputs; upload video to Stream, or audio/PDF to R2. If a video is still processing, Step 2 checks its status automatically while the draft is open. Use **Check material status** to check immediately. A failed upload can be removed and retried. Once a material is saved, the entry form collapses under **Add another material** and Publish becomes the primary next step. Other drafts stay collapsed so you can focus on one at a time.
4. **Publish lesson** appears separately once materials have been added, and is enabled only when at least one material is ready and none are unfinished. A future occurrence is scheduled for release at its start time; it is not visible or accessible to subscribers before then. A missed-class replacement is released immediately on publication. At release, the worker queues one inbox and one SMS notification per active subscriber. If the worker wakes late, access still unlocks on time and notifications catch up on the next run.
5. Before release, **Cancel scheduled release** returns a published lesson to draft so you can adjust materials. Once release/notification fan-out begins, it cannot be cancelled. After the class has ended, use **Archive and replace** to remove a released lesson from the student library and create a correction draft for the same occurrence. Upload corrected materials and choose **Publish correction**. Students receive a new inbox message and SMS when that correction is published. Archived versions remain visible to instructors as read-only history; student progress and archived source files are retained.

## Retiring a class session

Use **Dashboard > Sessions > three-dot menu > Archive** when a class session has registrations or offline lesson history. Archived sessions appear under the **Archived sessions** filter. The action retains registrations, released lessons, progress, and archived lesson versions. Active subscribers can still open released materials until their access expires, but the session no longer accepts registrations, live classes, timetable edits, new offline lessons, or one-hour live-class reminders. The recurring timetable slot becomes available for another session. Archived sessions are read-only and cannot be restored or hard-deleted through the dashboard.

Before archiving, end any active live class, resolve pending registrations and their payments, finish or remove all offline drafts, and resolve future scheduled releases. The server will refuse the archive and explain which condition remains. **Delete** is reserved for an active session with no registrations or offline lesson/history records; it permanently removes that empty session. Archiving does not delete media from Stream or R2, so storage charges can continue.

Video uploads use Cloudflare's direct tus endpoint. Audio and PDF uploads use 15-minute R2 PUT URLs. Subscriber access uses a signed Stream token or short-lived R2 GET URL capped by the subscription expiry. Do not paste the raw Stream video ID or R2 object key into public pages.

## Student workflow

Open **Class > View materials** on an approved, unexpired subscription. The app marks a material **In progress** when opened. Audio completion is recorded when playback ends; video and PDF completion can be marked with **Mark complete**. This is a study aid, not evidence of attendance or a tamper-proof watch metric.

## Operational notes

- Empty ordinary drafts can be deleted; correction drafts cannot be deleted, so an archived lesson always has a path to replacement. Sessions with active or archived offline lessons cannot be deleted through the dashboard. Timetable changes are blocked while upcoming offline lessons exist; cancel scheduled releases and remove future drafts first. Archive-and-replace uses a MongoDB transaction to preserve a read-only snapshot and turn the active lesson into a correction draft atomically; the deployment must use a transaction-capable MongoDB replica set. Correction notifications use a new revision, so stale notification jobs from the archived version are skipped. Archiving an individual lesson stops new access links and hides that version from the app, but previously issued Stream tokens can remain valid for up to two hours and R2 URLs for up to 15 minutes. Archived media remains stored and billable until a separate retention/deletion policy is introduced.
- The app does not have reliable historical proof of whether a live class was delivered. Instructors must confirm a missed class before creating and publishing a replacement. Existing published lessons without `availableAt` remain available for backward compatibility.
- The notification worker runs once per minute while the web process is awake. If a service sleeps, it catches up after waking. It creates idempotent inbox messages and does not blindly retry SMS with an unknown outcome; review `OfflineLessonNotification` records with `smsStatus: "unknown"` against Hubtel.
- Stream token generation uses Cloudflare's `/token` endpoint. For very large audiences, replace it with a Stream signing key to avoid token API rate limits.
- Test with one short video, one audio file and one PDF before using production materials. Confirm upload, readiness, signed playback, R2 CORS, denied access after expiry, and SMS delivery on both local and deployed origins.
