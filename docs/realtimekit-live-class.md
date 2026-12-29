# RealtimeKit live classes

RealtimeKit is the only provider for interactive live classes. Home-page videos and offline lessons use separate services. The old `LIVE_CLASS_PROVIDER` setting is ignored and can be removed from Render and local environment variables.

## Configuration

Create a RealtimeKit app in the Cloudflare account. Its `group_call_host` preset should allow instructor controls; `group_call_participant` should allow student audio and video without host controls. Create an account-scoped API token with Realtime Admin permission. Keep the token server-side.

```dotenv
CLOUDFLARE_ACCOUNT_ID=your_cloudflare_account_id
CLOUDFLARE_REALTIMEKIT_APP_ID=your_realtimekit_app_id
CLOUDFLARE_REALTIMEKIT_API_TOKEN=your_new_realtime_admin_api_token
CLOUDFLARE_REALTIMEKIT_ADMIN_PRESET=group_call_host
CLOUDFLARE_REALTIMEKIT_STUDENT_PRESET=group_call_participant
```

The app creates a new Cloudflare meeting each time an admin starts a class. It issues a short-lived participant token only after the existing admin or approved-registration check. Admin **End Live Class** sets the Cloudflare meeting to `INACTIVE`, disconnecting participants and blocking old join tokens. The **Exit Class** control only leaves the current participant. Student access is rechecked while the class page is open.

If configuration is missing, class startup fails rather than falling back to another provider. A historical active class record without a meeting ID cannot issue join tokens; an admin can end it and start a new RealtimeKit class.

## Deployment and verification

1. Configure the variables as Render secrets. Reuse the existing `CLOUDFLARE_ACCOUNT_ID` if it belongs to the same Cloudflare account. Remove the obsolete `LIVE_CLASS_PROVIDER` variable when convenient.
2. Deploy when no class is active, since deployment may disconnect participants. Do not run a local server against the production MongoDB database for trial classes; background workers and class actions share production state.
3. Start a class as admin and join from two approved student accounts on separate devices or browsers. Verify camera, microphone, screen sharing, and that an unapproved or expired user cannot join.
4. Have one student exit and rejoin; the other participants should remain connected. End the class as admin and confirm that all participants are disconnected and old join tokens no longer work.
5. Run `npm.cmd test` for the automated suite. RealtimeKit participant-minute charges are separate from the Hosted Videos bundle; check [current pricing](https://developers.cloudflare.com/realtime/realtimekit/platform/pricing/).
