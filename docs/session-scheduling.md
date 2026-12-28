# Session scheduling

For instructor assignment, recurring one-hour notifications, and worker deployment,
see [Session reminders](session-reminders.md).

Both dashboard session endpoints (`POST /api/admin/class-sessions` and
`PUT /api/admin/class-sessions/:id`) validate and save through
`services/classSessionSchedule.js`.

## Timetable rules

- All class sessions share one recurring timetable, regardless of the alert admin.
- Daily and weekly occurrences, duration, and midnight/week-boundary crossings
  are checked. A class ending exactly when another starts is allowed.
- Weekly sessions have one start time per selected weekday. Daily sessions retain
  one start time. Existing weekly sessions without `dayTimes` keep using their
  original `startTime` for every selected day; no data migration is required.
- An edit excludes its own record, but is checked against every other session.
- There is no recurrence end date. Different first dates do not make an
  otherwise overlapping weekly pattern safe. Access duration is a student's
  enrollment validity, not an end date for the class schedule.
- Comparisons use the same weekday and clock-time fields as the existing
  timetable, without converting them to the viewer's browser timezone.
- Existing conflicts are not deleted or silently rescheduled. Editing an
  existing conflicting session requires choosing a non-conflicting schedule.

## Conflict response and UI

A rejected save returns HTTP 409 with `code: SESSION_SCHEDULE_CONFLICT`,
`conflicts` (session IDs, titles, schedules, readable time ranges), and up to
three `suggestions`. Suggestions keep the entered days, frequency and duration.
They are not reservations; every subsequent save checks current availability.

The Add/Edit Session modal preserves form values, shows the conflicts, and
offers suggested times or controls to change the time/days manually. Weekly
suggestions update only the affected weekday times while preserving the other
days. Selecting a suggestion does not save automatically; the admin must review
and save again. If
the timetable is full for that pattern, the modal explains that the days,
frequency or duration need to change. The existing Cancel button remains
available. There is no force-save option.

The weekly API payload includes `weekDays` and matching `dayTimes`, for example
`"weekDays":[1,3],"dayTimes":[{"day":1,"time":"09:00"},{"day":3,"time":"14:30"}]`.
Every selected day requires exactly one valid `HH:mm` time; duplicate, missing,
or unselected days are rejected. Daily payloads use `scheduleStartTime` and
`dayTimes: []`. Old clients that omit `dayTimes` may still submit the previous
shared `scheduleStartTime` format.

## Database requirement

MongoDB must support transactions (a replica set or sharded cluster, such as
MongoDB Atlas). A standalone local MongoDB server is not sufficient. Configure
a local replica set for development; there is intentionally no unsafe fallback.
An unsupported deployment receives HTTP 503 rather than saving an unchecked
session.

A single document in `sessionscheduleguards` is initialized automatically. Every
create/edit transaction writes that guard before checking and saving. This
serializes concurrent timetable changes across application instances, avoiding
the race where both admins observe a free slot. Transient transaction conflicts
are retried by the MongoDB driver. No production data migration is required.

Do not write class schedules directly to MongoDB from new application features;
use the scheduling service so they participate in this protection.

## Tests

- `npm run test:unit`: overlap, validation, template and DOM feedback tests.
- `npm test`: all offline tests, including controller/service tests with database
  operations stubbed to verify validation, rollback, and transaction usage.
- `npm run test:integration`: HTTP/controller tests against a disposable local
  MongoDB replica set, including concurrent create/edit requests. These are
  separate because the first binary download can be large (around 600 MB on
  Windows).

Tests do not load `.env` or connect to the application's database. The integration
test tool downloads a MongoDB test binary on first run, requiring network access
and the platform's MongoDB runtime prerequisites. Use Node.js 20 or newer.
