# Sidebar administration workspace

The dashboard uses the existing Pug/Bootstrap design system, a persistent desktop
sidebar and a Bootstrap offcanvas menu on mobile. The public site navigation and
other public pages are unchanged.

## Pages

| URL | Workspace |
| --- | --- |
| `/dashboard` | Overview: pending approvals, unanswered questions, session/draft counts, upcoming classes and live status |
| `/dashboard/sessions` | Sessions, instructors, subscribers and live-class actions |
| `/dashboard/registrations` | Pending approvals and active/expired registration records |
| `/dashboard/live-video` | Public homepage countdown and description |
| `/dashboard/questions` | Questions and answers |
| `/dashboard/articles` | Draft and published articles |
| `/dashboard/videos` | Recorded videos |
| `/dashboard/videos?tab=categories` | Video categories, under the same library navigation item |
| `/dashboard/admins` | Administrator accounts |

Each URL renders only its selected workspace and relevant modals, rather than
hiding all other lists. Navigation uses ordinary links, so refresh, bookmarks,
opening in a new tab, and browser Back work. `utils/dashboardSections.js` is the
single server-side navigation definition. Unknown sections return 404. All page
routes and their APIs retain the admin authentication middleware.

`views/admin_layout.pug` owns the sidebar and heading; `views/admin_dashboard.pug`
selects the workspace. Existing modal markup lives in `views/admin/modals`.
Registrations share the layout through `views/admin_session_reg.pug`.

## Loading and filtering

`dashboardShell.js` loads lightweight badge counts. `dashboardOverview.js` loads
the overview only. `adminDashboard.js` initializes the selected section's loaders
and only binds to controls present on that page. Sessions additionally fetch admin
choices and live status; videos fetch category choices. Other section data is not
requested. CRUD actions refresh only their section and the badge counts.

List searches and pages use `dashboardCollection.js`. Search/filter/page state is
stored in the URL and restored on history navigation. Responses from stale search
requests are ignored. Pages are clamped after deleting the last record on a page.
Loading, errors, empty results, and result counts have separate feedback states.

List APIs accept `page`, `limit` (default 20, maximum 100), and literal `q` searches
(maximum 100 characters). Question and article endpoints also accept `status`;
videos accept `category`. Pagination is applied in the database, with stable
sorting. Calls without `page` remain compatible with existing dropdowns. The
Answer Questions modal intentionally fetches the entire unanswered queue on open,
independently of the visible page. Large article editing remains in the existing
full-page editor.

Registration search supports names, sessions and payment references. Pending,
active, expired and all statuses are server-rendered and paginated. Approval
continues through the existing POST/redirect workflow, including SMS and inbox
notifications. A validated same-site return URL preserves the current filter.
Deleted-account/session registrations cannot be approved.

The old `/registrations/pending` GET redirects to the new workspace; its POST
remains compatible. Other deprecated management URLs now redirect to their
relevant section instead of the overview. Article-editor, admin-creation and
live-class exit links return to the appropriate section.

## Verification

Run `npm test`. Offline tests cover section isolation, route authentication,
pagination, escaped searches, filters, history, stale responses, the unanswered
queue, delete refreshes, registration returns, and existing session/reminder logic.
They never start `app.js`, load `.env`, or send real SMS. Database integration
tests remain in `npm run test:integration` and require a MongoDB test binary.

For a manual browser check, open each workspace on desktop and at a mobile
viewport. Check the mobile Menu button, Escape/backdrop dismissal, keyboard focus,
row-action dropdowns, modals, and filter history. No dependency installation or
database migration is required for this dashboard change.
