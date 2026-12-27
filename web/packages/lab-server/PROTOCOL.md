# The Lab server

Keeps the indoor navigation data of a building (plan, beacons, checkpoints, routes, recordings) for
the web Lab, the Lab phones and `labtools`. MyBicocca itself never talks to it.

- `src/protocol.ts` has every message as a type, `src/schema.ts` says what is accepted, and
  `test/examples.json` has one of each. The tests send those examples to the server.
- The code runs as the Cloudflare Worker `mybicocca-admin` (`web/apps/admin/wrangler.jsonc`), which
  also serves the web Lab. Each building is one Durable Object; zips, photos and backups are in R2.

## Who gets in

| Host                   | Who                | How                                                    |
| ---------------------- | ------------------ | ------------------------------------------------------ |
| `admin.mybicocca.it`   | people             | Cloudflare Access, whose token the Worker checks again |
| `lab-api.mybicocca.it` | phones, `labtools` | `Authorization: Bearer <token>`                        |

Anyone new whom Access lets in is a viewer: they see the data and the list of recordings, but change
and download nothing. `GET /lab/api/people` lists everyone who has signed in, and an editor changes
their order and roles with `PUT` and `{"order": [emails], "roles": [{"email", "role"}]}`, all or
nothing. The emails in `LAB_EDITORS` are always editors, so there is someone to start with.

Someone who signs in with two emails starts as two people. An editor makes them one with
`PUT /lab/api/logins` and `{"email", "person"}`: the login `email`, and any linked to it, become logins
of `person`. They are then known everywhere by that main email, and may edit if any of their logins
may. What they do is still recorded under the login they used, which `logins` in the lists of people
and profiles leads back to them, so `{"email", "person": null}` separates them again.

`GET /lab/api/profiles` gives everyone's name and picture, to viewers too. Everyone changes their own,
and editors anyone's, with `PUT` and `{"email", "name", "picture"}`, after sending the picture to `PUT /lab/api/pictures/<sha256>`
(JPEG, PNG or WebP, up to 200 kB). `POST /lab/api/linked-picture` with `{"url"}` answers with a picture
from another site, because browsers may not read those themselves.

An editor makes a code in the web Lab (`POST /lab/api/codes`), valid once and for ten minutes. The
phone trades it for its token with `POST /lab/api/pair` and `{"code", "name"}`. With every request a
device may say what it is in `X-Lab-Model`: a phone its model code, labtools `computer`.

## Data

Everything is an item with a `kind`, a permanent `id` made by whoever creates it, and `fields`.
Positions are metres in the plan frame, floors are plan names (`1i`, `T`, `1`). Two beacons may
broadcast the same ID by mistake, so never look one up by it to change it.

Every batch of edits makes a new **revision** of the building.

- `GET snapshot` returns everything, `?since=<rev>` only what changed after it (deleted items are
  marked), and `?at=<rev>` the data as it was then.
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

## Running it here

`npm run dev:admin` in `web/` starts the web Lab together with this server, signed in as a test
editor. The data stays in `apps/admin/.wrangler/lab`; delete that folder to start empty. It needs
Node 22.19 or newer.
