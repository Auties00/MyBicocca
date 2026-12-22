# Common

Everything here is shared by the Android, iOS and web apps.

- [`api/`](api) describes the university services the apps talk to, one folder per API.
- [`codegen/`](codegen) turns those descriptions into the Kotlin, Swift and TypeScript code the
  apps use, and the data they ship.
- [`screenshots/`](screenshots) holds the images the READMEs share.
- [`fixtures/`](fixtures) holds test data that the Android and web tests both read, so the two
  implementations are held to the same files.
- [`telemetry/`](telemetry) is the catalog of the usage and performance data the apps may send:
  every journey, event and attribute value. `codegen/` turns it into each app's telemetry types,
  and the web relay, where every app sends its data, drops anything it doesn't name.

## The APIs

| Folder               | Service                                                           |
|----------------------|-------------------------------------------------------------------|
| `esse3`              | Esse3: careers, exams, fees and self-declarations; course ratings  |
| `moodle`             | Moodle's web services and file downloads/uploads                  |
| `moodle-web`         | Moodle's pages: course catalog, video players, attendance         |
| `kaltura`            | Kaltura, which streams the lecture recordings                     |
| `easystaff-agenda`   | Agenda Web and EasyBadge: timetables, exams, rooms, attendance    |
| `easystaff-planning` | Portale Planning: appointments at the student desks               |
| `affluences`         | Affluences: library study room bookings                           |
| `compass`            | Compass / Fresh & Natural: canteen menus and takeaway orders      |
| `coffeecapp`         | CoffeecApp (BitX): vending machines, wallet top-ups and NFC tags  |

Each folder has a `codegen.json`, which says how to read the spec and where to write the code,
plus the spec files themselves, and a `tests.yaml`, which says how to test the API against the
real service. Some APIs need a few extra files. Esse3, for example, keeps a glossary that gives
its Italian names readable English ones, and an `effects.json` saying what each of its writes
does. An API that ships data, such as the course catalog, keeps it in `resources/`, which
`--resources` fetches again.

## Changing an API

1. Edit the spec in `api/<api>`. An operation that isn't a GET also needs its effect: whether
   it only reads, or changes something and how much.
2. Run the generator from `codegen/`:

   ```sh
   ../../android/gradlew :cli:run --args="api/<api>"
   ```

3. Commit the spec and the generated code together. CI fails if they don't match.
4. Run the API's live tests, which the generator updated too, to see the change work against the
   real service.

See the [codegen README](codegen) for everything a spec can describe, and how the live tests
work.
