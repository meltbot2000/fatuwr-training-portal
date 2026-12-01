# Puff: FATUWR competition prep (workout log)

Workouts outside regular training are called **other workouts** in the app (the code
calls them `workouts`; regular trainings come from the portal).

A separate small app for squads preparing for a competition:

- **Log workouts** outside regular training (type: Run, Swim, Gym/Strength, HIIT, Mobility,
  Others; duration; notes). Only squad members
  of an upcoming competition can log.
- **Training attendance syncs in automatically** from the portal through its partner API
  (`API.md`).
- **Dashboard** for the squad: each squad member's regular trainings and
  other workouts, with period chips in one row: Prep (default, prep start to today) · the calendar year of the prep start (e.g. 2026) | one chip per month from prep start up to the competition month, plus a per-person
  timeline with workout details.
- **Admin** (only the login emails in `ADMIN_EMAILS`, default `tanmelanie@gmail.com`;
  **not** the portal's Admin role): create competitions (name, prep start, competition
  date) and pick the squad from portal members.

Sign-in uses the portal account (same emailed code), relayed through the API. There are no
separate accounts.

## Architecture

```
Browser ──bearer token──▶ workout-log (Express, this folder) ──▶ its own MySQL
                                 │  Bearer PORTAL_API_KEY
                                 ▼
                          portal /api/v1  (server/partnerApi.ts)
```

| Table | Owner | Notes |
|---|---|---|
| `workouts`, `competitions`, `squad_members` | this app | source of truth here |
| `members` | portal (cache) | name/photo/role keyed by portal `users.id`; refreshed each sync |
| `training_records` | portal (cache) | replaced per member, **only after a successful portal response**. An outage keeps the last good copy and shows a banner |

Sync runs every `SYNC_INTERVAL_MINUTES` (default 30) for members of active squads
(competition date ≥ today − 14 days). It also runs right after a squad member signs in,
when an admin adds someone, and on the admin "Sync now" button.

**Sync problems** are listed per person, with a plain-English reason, under Admin →
Training data. Syncs for one person never overlap (they share a run), and a portal blip
or a database deadlock gets one automatic retry before it is recorded as a failure.

**Trainings** = every portal session the person signed up for that has passed its sign-up
cutoff, whatever their role: regular training, swims only, first timer, **and trainer**
(coaching counts). Refunds and membership fees never count. See `API.md`.

**Numbers are always true; targets are judged on the period's averages.** Every number
(squad list, You and Team boxes, a person's page, the tank captions) is what people actually
did: trainings are always blue with the true count, other workouts are only what was logged.
Whether someone **met their targets** is judged on the selected period's weekly averages,
never week by week: trainings must reach the training target, and any trainings ABOVE it can
make up a shortfall in other workouts (`meetsTargets` in `src/stats.ts`). Someone who met
their targets overall gets a **tiny puffed-up Puff** after their name (and after "You").
Each number is green only when it meets its own target by itself. Puff's tank uses the same
rule over its 7 days for a fish's glow.

**Dashboard stats** (for the selected chip): **Team** shows the average trainings and other
workouts per person per week. **Individual** shows the viewer's totals and weekly averages.
The averages are coloured against the competition's **weekly targets**, set per competition in
Admin (default 2 trainings and 1 other workout; `competitions.target_trainings` /
`target_workouts`). Puff's team goal uses the same targets. **Targets can change part-way through prep** (Admin → "Targets change from", e.g. 1
training/week in Nov, 2 from 1 Dec; table `competition_target_changes`). A period is then
judged against the average of each elapsed day's targets (`targetsOver` in `src/stats.ts`),
shown as "avg target 1.5 + 1 /wk"; Puff uses the targets in force over its 7 days. Trainings must be **at least the target** a
week and other workouts **at least the target**. "Per week" means the total divided by the weeks
elapsed in the period, with a minimum of 1 week.

**Colours:** blue = trainings, purple = other workouts (bars and legend only).
Numbers are **green when a target is met** and otherwise the normal text colour. There's no
red for "below target": next to the series colours it read as part of the legend, and
red/green can't be told apart by colour-blind viewers. Red is kept for Delete and errors.

Counts are computed on read (`src/stats.ts`). Dates are `CHAR(10)` ISO strings and
"today" is Singapore time.

## Puff tab

The second tab. **Puff** (artwork in `public/puff/`, see `design/README.md`) shows the
whole squad's mood over the **last 7 days, rolling, never before prep start** (in the
first week of prep it covers just the days since prep started, and the goal is scaled to
those days): sessions logged (regular trainings
plus other workouts) ÷ a team goal of the competition's weekly targets per person (default
2 trainings + 1 other). Under 40% is
snoozing, 40–79% cruising, 80–99% puffed up, 100%+ sparkly (`PUFF` in `src/stats.ts`).

**The tank:** one fish per squad member. Glowing and puffed means they met both weekly
targets, small and swimming means some sessions, and dozing on the sand means none yet.
**Height** is the tank's 7 days, in thirds: glowing fish (met both targets) at the top, fish
with some sessions in the middle, dozing fish on the sand. **Left to right** is sessions
since prep started (trainings + other workouts). The order is never broken, across the whole
tank: fish are placed from fewest to most sessions, each into one of the two rows of its
third, and shift right only by the least needed to avoid overlapping, never past anyone with
more (`tankLayout` in `public/app.js`; a unit test checks this on random squads). A key under
the tank explains both. Saving a workout shows a wiggling Puff.

## On phones (home-screen web app)

- **Staying signed in:** login sets an **HttpOnly, SameSite=Strict cookie from the server**
  (`wl_session`, path `/amager/`, 90 days), renewed every time the app opens (`/api/me`), so
  only 90 days without opening it signs someone out. The server accepts the Bearer token or
  this cookie. Page storage alone wasn't enough: iOS clears a home-screen app's
  localStorage, and Safari caps cookies written by page JavaScript at 7 days. Removing the
  home-screen icon still wipes its storage, so re-adding it means signing in once more.
- **Getting new versions:** assets are served as `app.js?v=<hash>`. The app asks
  `/api/version` whenever it's reopened and reloads itself if a new version is live.
  Pull down at the top of the page to reload by hand (home-screen app only).
- `manifest.webmanifest` makes "Add to Home Screen" open `/amager/` full-screen with the
  cruising-Puff icon.

## Access

Only **squad members** and **viewers** (of any competition) and **this app's admins** can
sign in. **Viewers** (Admin → search → "+ Viewer"; table `competition_viewers`) can see the
Dashboard and Puff, can't log workouts, and are never shown or counted: not in the squad
list, team averages, Puff's goal or the tank. Someone is either in a competition's squad or a
viewer of it, never both (adding one way removes the other). Admins
are the login emails in `ADMIN_EMAILS` (default `tanmelanie@gmail.com`), checked against the
email the person just verified a code for. Being an Admin in the portal grants nothing here. Everyone else gets "This app is only for the competition squad". This is checked at
login and on every request, so removing someone from the squad locks them out immediately.

## URL: fatuwr.up.railway.app/amager

Railway can't send a *path* of one domain to another service, so the **portal forwards
`/amager/*`** to this service over Railway's private network (`server/workoutLogProxy.ts`).
This service runs with `BASE_PATH=/amager` and needs **no public domain of its own**.

On first boot it creates the **Amager Cup** competition (10 Apr 2027, prep start 1 Nov
2026 as a placeholder; change it in Admin if needed) and queues the initial squad names
(`src/seed.ts`). This runs once only (`app_meta` marker), so later Admin edits stick.

**Squad names → portal accounts** (`src/invites.ts`): a name is added automatically only
when exactly one portal account has it as its first or full name. The portal search is a
substring match, so "Rei" alone would also hit "Andrei". Names with no match, or several,
wait in Admin → **Still to match**, with the candidates as one-tap buttons. They are
retried at every sync, so someone who signs up to the portal later is picked up.

## Deploy (Railway, same project as the portal)

1. **New MySQL service** (call it `workout-db`). Keep it separate from the portal's DB.
2. **New service** from this GitHub repo, named `workout-log`:
   - Settings → Source → **Root Directory `/workout-log`**. Railway then picks up this
     folder's `Dockerfile` and `railway.toml`.
   - Variables:
     - `DATABASE_URL` = `${{workout-db.MYSQL_URL}}`
     - `PORTAL_URL` = `http://${{thorough-adventure.RAILWAY_PRIVATE_DOMAIN}}:${{thorough-adventure.PORT}}`
       (the portal's **private** address; `thorough-adventure` is the portal's service name).
       Unset, it falls back to the public `https://fatuwr.up.railway.app`, which works but
       goes out over the internet and through Railway's edge on every sync. That was the live
       setting until 2026-11-05.
     - `PORTAL_API_KEY` = a long random string (`openssl rand -hex 32`)
     - `SESSION_SECRET` = a different long random string
     - `BASE_PATH` = `/amager`
     - `PORT` = `3100` (fixed, so the private URL below is predictable)
   - Do **not** generate a public domain.
3. **Portal service** variables:
   - `WORKOUT_LOG_API_KEY` = the same value as `PORTAL_API_KEY` above
   - `WORKOUT_LOG_URL` = `http://${{workout-log.RAILWAY_PRIVATE_DOMAIN}}:3100`
4. Wait for both deploys, then open `https://fatuwr.up.railway.app/amager`, sign in as a
   admin email → Admin → check "Still to match".

Until step 3 is done, `/amager` answers "not configured yet" and the portal is otherwise
unaffected.

## Local dev

```bash
cp .env.example .env   # fill in, point PORTAL_URL at a local portal
npm install
npm run dev            # http://localhost:3100
npm test               # unit tests
npm run check          # typecheck
```
