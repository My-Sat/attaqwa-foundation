# RealtimeKit live classes

This branch adds a staged replacement for the interactive Jitsi classroom. It does not change the home-page video or the offline lessons. The default provider remains `jitsi` until RealtimeKit is configured and tested. Existing active Jitsi classes continue on Jitsi even if the environment setting changes; switch providers only when no class is running.

## Step 1: Cloudflare setup

1. In the Cloudflare account, open **Realtime > RealtimeKit** and create a separate app for testing. Record its App ID. The existing Stream customer code and Stream Write token do not grant RealtimeKit access. [Cloudflare quickstart](https://developers.cloudflare.com/realtime/realtimekit/quickstart/)
2. In that app's Presets editor, create or select an **instructor** preset that allows camera, microphone, screen sharing, and host controls. Create or select a **student** preset that allows camera and microphone but **does not allow ending the meeting or kicking all participants**. Record the exact preset names. [Preset guide](https://developers.cloudflare.com/realtime/realtimekit/concepts/preset/)
3. Create a separate Cloudflare API token with **Realtime > Realtime Admin** permission, scoped to this account. Keep it server-side. Never paste it into chat, browser code, or Git. [API-token guidance](https://developers.cloudflare.com/realtime/realtimekit/faq/)
4. Add the variables below to the environment where RealtimeKit will run. `CLOUDFLARE_ACCOUNT_ID` may already be present for offline lessons. The API token must stay server-side.

```dotenv
LIVE_CLASS_PROVIDER=realtimekit
CLOUDFLARE_ACCOUNT_ID=your_cloudflare_account_id
CLOUDFLARE_REALTIMEKIT_APP_ID=your_realtimekit_app_id
CLOUDFLARE_REALTIMEKIT_API_TOKEN=your_new_realtime_admin_api_token
CLOUDFLARE_REALTIMEKIT_ADMIN_PRESET=exact_instructor_preset_name
CLOUDFLARE_REALTIMEKIT_STUDENT_PRESET=exact_student_preset_name
```

The app creates a new Cloudflare meeting each time an admin starts a class. It issues a short-lived participant token only after the existing admin or approved-registration check. Admin **End Live Class** sets the Cloudflare meeting to `INACTIVE`, disconnecting participants and blocking old join tokens. The **Exit Class** control only leaves the current participant. Student access is rechecked while the class page is open. [Cloudflare meeting lifecycle](https://developers.cloudflare.com/realtime/realtimekit/faq/)

## Production rollout

1. Do not start a local server against the production MongoDB database for a trial class. Starting the app can run access, session, and offline-lesson reminder workers, and starting a class changes the same live-class record used by Render. Use a separate database and test accounts if a local trial is needed.
2. Deploy this branch with `LIVE_CLASS_PROVIDER=jitsi` or unset so the existing class service remains in use. Configure `CLOUDFLARE_REALTIMEKIT_APP_ID`, `CLOUDFLARE_REALTIMEKIT_API_TOKEN`, `CLOUDFLARE_REALTIMEKIT_ADMIN_PRESET`, and `CLOUDFLARE_REALTIMEKIT_STUDENT_PRESET` as Render secret environment variables. Reuse the existing `CLOUDFLARE_ACCOUNT_ID` if it is for the same Cloudflare account.
3. When no class is active, switch Render to `LIVE_CLASS_PROVIDER=realtimekit` and deploy/restart. Existing active classes retain their stored provider, so do not switch during a class.
4. If skipping a preproduction multi-person trial, use a controlled first class with an admin and a small number of approved students. This carries a higher risk of live audio, video, or browser issues. Keep the admin dashboard open so the class can be ended if needed.
5. To roll back, end any active RealtimeKit class first, then set `LIVE_CLASS_PROVIDER=jitsi` and redeploy. Do not merely flip the flag while a RealtimeKit meeting is active: the active class keeps its stored provider until ended.

## Step 2: Local test

1. Start the app with `npm run devstart` (on a PowerShell machine with script execution disabled, use `npm.cmd run devstart`). The local MongoDB connection must be working.
2. As an admin, start a session from **Dashboard > Sessions**, then enter it. Confirm microphone and camera setup, audio, and screen sharing.
3. Join from at least two approved student accounts on separate devices or browsers. Check that all three can hear each other, and that an unapproved or expired user cannot join.
4. Have a student click **Exit Class**. Confirm that the others remain connected. Rejoin that student.
5. Have the admin click **End Live Class** in the dashboard. Confirm everyone is disconnected and old meeting tokens cannot rejoin. Start another class and confirm it gets a different meeting ID.
6. Test mobile browsers and a weak network. Compare sound quality against Jitsi; a provider change cannot fix every device or network issue.

Run automated tests with `npm.cmd test` when a test run is desired. A multi-person check remains the safer path before a full rollout. Keep the original Jitsi setting as a rollback option. RealtimeKit participant-minute charges are separate from the Hosted Videos bundle; check [current pricing](https://developers.cloudflare.com/realtime/realtimekit/platform/pricing/).
