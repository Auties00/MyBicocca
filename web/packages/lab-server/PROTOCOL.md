# The Lab server

Keeps the indoor navigation data of a building (plan, beacons, checkpoints, routes, recordings) for
the web Lab, the Lab phones and `labtools`, and says who may do what on `admin.mybicocca.it`. Of
MyBicocca's own apps only the web app talks to it, to read the announcement.

- `src/protocol.ts` has every message as a type, `src/schema.ts` says what is accepted, and
  `test/examples.json` has one of each. The tests send those examples to the server.
- The code runs as the Cloudflare Worker `mybicocca-admin` (`web/apps/admin/wrangler.jsonc`), which
  also serves the web Lab. Each building is one Durable Object; zips, photos and backups are in R2.

## Who gets in

| Host                   | Who                | How                                                    |
| ---------------------- | ------------------ | ------------------------------------------------------ |
| `admin.mybicocca.it`   | people             | Cloudflare Access, whose token the Worker checks again |
| `lab-api.mybicocca.it` | phones, `labtools` | `Authorization: Bearer <token>`                        |
|                        | everyone           | Only the announcement and its images, see below        |

### What people may do

There are eight areas, each with the levels `none`, `view` and `edit` (`src/rights.ts`):

| Area            | `view`                                      | `edit`                                 |
| --------------- | ------------------------------------------- | -------------------------------------- |
| `map`           | The plan, its beacons and checkpoints, live | Change them                            |
| `recordings`    | The list of recordings                      | Download and delete them               |
| `phones`        | The paired phones and computers             | Pair and remove them                   |
| `insights`      | How the services, the crashes and usage are |                                        |
| `support`       | What the app with a support code did        |                                        |
| `announcements` | What the app shows to everyone              | Change it                              |
| `pulls`         | Pull requests, their checks and previews    |                                        |
| `people`        | Who comes here and what their tags allow    | Names, logins, tags, and who has which |

A new area belongs to nobody but the admins until someone puts it in a tag.

`recordings` and `phones` need `map: view`. A paired phone may change the map and send recordings, so
`phones: edit` needs both of those too. The server adds whatever is missing. Backups, and bringing one
back, take `edit` on the map and the recordings.

A **tag** is a named set of rights. Someone may do whatever any of their tags allows, and nothing
without one. Anyone new whom Access lets in gets the tag `viewer`, which can be changed but not
deleted.

An **admin** may always do everything, also in areas that come later. Those in `LAB_EDITORS` are admins
for good, so there is someone to start with (it kept its name from before there were tags). Admins
choose the others: only an admin makes someone an admin, takes that back, or changes an admin's tags,
which count again once they are no longer one. Nobody can step down by themselves, so one always stays.

- `GET /lab/api/me` says who is asking, with their `rights`, `person` and `tags`.
- `GET /lab/api/tags` lists the tags, `PUT /lab/api/tags/<id>` with `{"name", "hue", "rights"}` makes or
  changes one, and `DELETE` takes it from everyone.
- `GET /lab/api/people` lists everyone who has signed in. `PUT` with
  `{"order": [emails], "tags": [{"email", "tags": [ids], "admin"}]}` changes their order, their tags and
  who is an admin, all or nothing. Without `admin` that stays as it is.
- Nobody changes their own tags, and nobody gives, takes or changes a right that they don't have. So
  managing people is no way to get at the rest.
- Open pages hear of a change at once (`you`), and the connection of someone who may no longer see the
  map ends with code 4403.

Someone who signs in with two emails starts as two people. `PUT /lab/api/logins` with
`{"email", "person"}` makes them one: the login `email`, and any linked to it, become logins of
`person`. They are then known everywhere by that main email, and may do what any of their logins may.
What they do is still recorded under the login they used, which `logins` in the lists of people and
profiles leads back to them, so `{"email", "person": null}` separates them again. Whatever either side
gets or loses by it has to be the asker's own to give.

`GET /lab/api/profiles` gives everyone's name and picture to those who see the map or the people, and
their own to the others. Everyone changes their own, and those who manage people anyone's, with `PUT`
and `{"email", "name", "picture"}`, after sending the picture to `PUT /lab/api/pictures/<sha256>`
(JPEG, PNG or WebP, up to 200 kB). `POST /lab/api/linked-picture` with `{"url"}` answers with a picture
from another site, because browsers may not read those themselves.

### Phones and computers

Whoever may pair phones makes a code (`POST /lab/api/codes`), valid once and for ten minutes. The
phone trades it for its token with `POST /lab/api/pair` and `{"code", "name"}`. With every request a
device may say what it is in `X-Lab-Model`: a phone its model code, labtools `computer`.

## Data

Everything is an item with a `kind`, a permanent `id` made by whoever creates it, and `fields`.
Positions are metres in the plan frame, floors are plan names (`1i`, `T`, `1`). Two beacons may
broadcast the same ID by mistake, so never look one up by it to change it.

Every batch of edits makes a new **revision** of the building.

- `GET snapshot` returns everything, `?since=<rev>` only what changed after it (deleted items are
  marked), `?kinds=beacon,floor` only those kinds, `&layer=walls` only the lines of that layer, and `?at=<rev>` the data as it was then.
- `GET here` says who has the Lab open and which phones are connected.
- `POST changes` applies a batch completely or not at all. Setting a field to null clears it.
  - Send the same batch again, with the same `id`, whenever the answer got lost. It is applied once.
  - `base` is the newest revision the client had when the edit was made. If someone else changed the
    same field after it, the new value wins and the old one is kept as a **clash** for an editor.
  - A 400 means the batch will never be accepted; its `edit` says which edit is wrong.
- `GET live` is a WebSocket that reports changes. Send `ping` to keep it open. On `refresh`, or after
  a pause, ask for a snapshot since the last revision you have. A page may say where on the map it is
  with `{"type": "at", "at": {"floor", "x", "y", "item"}}`, or `null`; the other pages hear of it.
- `POST readings` takes what a phone last heard from beacons. It isn't part of the history.
- `PUT grids/<floor>` saves the walkable areas, which the web Lab works out from the plan. They are
  `stale` once the plan changed after `planRev`.

All of these are under `/lab/api/<building>/`.

## Recordings

Send the zip first (`PUT recordings/<id>/zip`, with its SHA-256 in `X-Lab-Sha256` and a
`Content-Length`), then the details (`PUT recordings/<id>/info`). Send the details again after an edit
on the phone: their `manifest` replaces the one in the zip.

## Backups

The night after a change, everything in the building's store is saved to R2 as
`backups/<building>/<time>.json.gz`: 60 days of them, plus the first of every month. To recover, send
one to `POST restore` of an empty building. Zips and photos are not inside. Cloudflare can also turn
the store back to any minute of the last 30 days.

## Pull requests

`GET /lab/api/pulls/<number>?commit=<sha>` passes on what the CI wrote next to a pull request's checks
page (`CI_PAGES`), because that site doesn't let a browser read its files: the previews, and for that
commit the results of each part, of the devices, and the screens without a screenshot. The parts and
their names are read from the page's own `checks.json`. The list of pull requests and their checks
come straight from GitHub's public API to the browser: without a key GitHub counts requests by address,
and this server shares its addresses with others.

## What the apps tell

Two other services know how the apps do. The keys for them are secrets (`DEPLOY.md`); without one, its
answers are a 501. Whatever they answer is kept for some minutes, as every visit would ask again.

- `GET /lab/api/insights/services`, `/usage` (`?platform=android`) and `/web-errors` come from the usage
  data that installs share ([its README](../../../common/telemetry/README.md)). A request counts as
  failed when the service didn't answer, answered with an error of its own, or with something the app
  can't read; not when the phone was offline or the service refused what was asked.
- `GET /lab/api/insights/crashes` comes from Firebase Crashlytics. That interface is still marked as
  alpha, so the page also links to Firebase.
- `POST /lab/api/support` with `{"code"}` gives what the install with that support code sent, and its
  crashes. The code is in the body because addresses end up in logs. Either part may be a `problem`
  instead, which is not the same as nothing found.

## The announcement

What the apps show over everything else, once. It is a parameter of Firebase Remote Config,
`admin_announcement`, where the Android app reads it. Its default value is for everyone, and conditions
can give some phones another one:

```json
{ "show": true, "id": "…", "title": "…", "message": "plain text", "html": "<p>…</p>" }
```

`html` is what is written. `message` is made from it, for versions of the app from before there was
any HTML, which show it in a dialog that doesn't scroll. The apps ignore names they don't know, so
the same in another language can come beside these.

The HTML is a small part of the real one (`src/html.ts`): `p`, `h3`, `ul`, `ol` with `li`, and `img`
between them; in their text `strong`, `em`, `u`, `a` and `br`. Each app draws it in its own look. The
server never passes on what it was sent: it reads it into these parts and writes it again from them, also
when someone typed it in Firebase.

An **audience** is `everyone`, or phones with the Android app: `nightly`, `release`, or the name of one
version, like `1.2.0-nightly.7`. Each has an announcement of its own, and all of them can be shown at once.

- A phone reads one value: that of the first condition in Firebase's list that fits it and has one, or
  else the default. So while there is one for nightlies, no nightly sees the one for everyone, not even
  after closing its own. The most exact should win, so the condition of a version has to come before
  those of nightlies and releases.
- `src/settings.ts` finds the conditions by what they say, whatever they are called, and adds one only
  if none fits. It moves the condition of a version only when one of the others is in its way, and refuses
  (422) if that would change what another setting gives to someone. Settings in a group called `Archived`
  don't count, as no app reads them. It never deletes a condition.
- Stopping the announcement of an audience takes its value away. Leaving one with `"show": false` would
  hide the one for everyone from these phones.
- Whatever it doesn't know (percentages, countries, experiments) is passed on as it is, and only changed
  in Firebase. All other settings are sent back as they were.

The requests:

- `GET /lab/api/announcements` gives what everyone gets, and in `others`, in the order that counts, what
  only some phones get. `PUT` with `{"version", "to", "shown": true, "title", "html", "again"}` changes the
  one for the audience `to`, and with `{"version", "to", "shown": false}` stops it. The `version` is the
  one that was read. An app shows it again only if its id is new, which is what `again` makes.
- `GET /lab/api/announcement-versions` lists the versions of the Android app that were used in the last
  seven days, from the usage data, to choose one from.
- `POST /lab/api/announcement-images` with the bytes of a WebP or JPEG image, at most 1 MB and 1600
  pixels, gives its `src`, `width` and `height`. The admin page makes it that small. What it is and how
  big is read from the bytes. An `img` needs an image that was sent, and an `alt`.

Two addresses on `lab-api.mybicocca.it` are open to everyone, without a token. They tell nothing else,
set no cookies, and nothing is kept about who asks:

- `GET /announcement` gives `{"announcement": {"id", "title", "html"}}`, or null in it if nothing is
  shown to everyone; those for some phones aren't told. Only the web app may read it from a page (`WEB_ORIGIN`). Google is asked at most every five
  minutes, however many ask here, and every minute while it doesn't answer; until then what was last known
  stays. A change on the admin site is there within a minute, one in Firebase within six. If nothing was ever
  known it answers 503, and the web app shows nothing.
- `GET /announcement/images/<sha256>` gives an image. These are in R2 under `announcements/`, and nothing else
  in the bucket can be reached this way. An image never changes under its name, so it is kept for a year.

## Who did what

`GET /lab/api/deeds` lists changes to tags, people, phones, recordings and the announcement, and that
someone looked up a support code (not which one). Everyone hears only of the areas they may see. The
newest 2000 are kept. Changes to the map have their own history; `GET /lab/api/<building>/edited`
counts them by person and day.

## Running it here

`npm run dev:admin` in `web/` starts the admin site together with this server, signed in as a test
admin; `LAB_DEV_USER=<another email>` signs in as someone else. The data stays in `apps/admin/.wrangler/lab`; delete that folder to start empty. It needs
Node 22.19 or newer.

Cloudflare and Google are played by `dev/elsewhere.ts` there and in the tests, with invented numbers and
the support code `DEM0C-0DE42`. Nothing announced on this computer reaches a student. The web app's dev
server (`npm run dev:demo -w @mybicocca/consumer` needs no sign-in) shows what this one announces.
