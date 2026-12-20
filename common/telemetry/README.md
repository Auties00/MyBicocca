# Telemetry

[`catalog.json`](catalog.json) is the complete vocabulary of the usage and performance data
MyBicocca may send: every journey (a timed action, such as booking an exam or a screen's content
loading), every event, every Web Vital, and every attribute with the values it may take. If a
name or value isn't in the catalog, it doesn't leave the device.

Every platform sends it the same way, to the same place: batches posted to the web app's relay
(`POST https://web.mybicocca.it/relay/x/telemetry`), which checks each entry against the catalog
and writes it to [Workers Analytics Engine](https://developers.cloudflare.com/analytics/analytics-engine/).
Crashes, and the breadcrumbs and handled errors that explain them, are the one thing that goes
elsewhere: to Firebase Crashlytics, from the native apps only.

## Generated code

Each platform's code names what it may send with types generated from the catalog by
[`common/codegen`](../codegen), as configured in [`codegen.json`](codegen.json). A platform's file
holds only the journeys, events and vitals whose `platforms` list it, and the attributes those use:

| Platform | File                                                                                                                         | Holds                                                                                               |
| -------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Android  | [`TelemetryCatalog.kt`](../../android/core/common/src/main/java/it/attendance100/mybicocca/core/observability/TelemetryCatalog.kt) | Enums `Journey`, `TelemetryEvent` and one per closed attribute (`Outcome`…), `Attr`, `TelemetryLimits` |
| iOS      | [`TelemetryCatalog.swift`](../../ios/DataApi/Sources/Telemetry/TelemetryCatalog.swift), module `Telemetry` of `DataApi`      | The same as `String` enums, `TelemetryAttribute`, `TelemetryLimits`                                |
| Web      | [`catalog.ts`](../../web/packages/telemetry/src/catalog.ts)                                                               | `as const` lists (`JOURNEYS`, `OUTCOMES`…) and their union types, `Attributes`, `LIMITS`            |

The generator checks the catalog first and writes nothing if it breaks a rule: every name is
snake_case and makes a distinct identifier on every platform, every attribute an entry uses is
defined, every platform is known, the limits the relay reads are there, and the attributes fit
one Analytics Engine data point. The relay needs no generated code: it reads `catalog.json` itself.

CI runs the generator with `--check` (the Codegen workflow's Generator job), so a catalog change
without its generated files, or a generated file edited by hand, fails the build.

## Adding a journey

1. Add it under `journeys` in `catalog.json`, with a description, the attributes it may carry
   (usually just `outcome`) and the platforms that send it. A new attribute, or a new value of
   an existing one, goes under `attributes`.
2. Run the generator from `common/codegen`, and commit the catalog and the generated files
   together:

   ```sh
   ../../android/gradlew :cli:run --args="telemetry"
   ```

3. Instrument it. On Android wrap the action in `Telemetry.trace(Journey.X) { ... }`, or use
   `Telemetry.start(...)` / `begin` and `finish` when it starts and ends in different places. On
   the web wrap it in `telemetry.trace('x', () => ...)`, or use `telemetry.start` / `begin` and
   `finish`. Both record the outcome from the error the action throws, if any.

The relay picks the new journey up from the JSON with no change of its own.

## What may be sent

- Only names and values from the catalog. Attributes with a `pattern` (`screen`, `feature`,
  `error_name`) take fixed names from the code: a screen's name, never its address; a query's
  feature, never its parameters; an error's class name, never its message. A native app's
  `request` journey carries only the service it went to and how it ended, never its address.
- Never ids (of a course, an exam, a booking…), URLs or paths that contain them, messages from a
  server or an exception, user names, student numbers, names, grades, tokens, cookies, or
  anything the user typed.
- Everything one install sends is grouped by its **diagnostic id**: 10 random
  [Crockford base32](https://www.crockford.com/base32.html) characters, never derived from
  anything about the user. The app shows it in Settings › Security (on the web, while usage
  data is on) as the **support code**, with a hyphen after the fifth character (`ABCDE-12345`);
  the data itself stores it without one (`ABCDE12345`). Turning usage data off replaces it, so
  what was sent before and after can't be tied together.

Usage and performance data is on by default on every platform and is turned off in
Settings › Security; turning it off drops whatever was waiting to be sent. On Android,
breadcrumbs and reports of errors the app recovered from go through Crashlytics and follow the
crash-reporting switch instead. Android's debug and demo builds send nothing, only logging to
Logcat what they would send, and neither does the web's demo build.

## The batch

Each platform posts the same JSON envelope (`TelemetryBatch` in
[`protocol.ts`](../../web/packages/relay/src/protocol.ts)), at most `limits.maxEventsPerBatch`
entries and `limits.maxBatchBytes` bytes, at most 30 batches a minute per diagnostic id:

```json
{
  "v": 1,
  "id": "ABCDE12345",
  "platform": "android",
  "app": "2.1.0-nightly",
  "entries": [
    { "type": "journey", "name": "exam_book", "ms": 812, "attributes": { "outcome": "ok" } },
    { "type": "event", "name": "screen_view", "attributes": { "screen": "exams" } }
  ]
}
```

The relay checks each entry against what the catalog allows `platform`: an entry with a name,
attribute or value it doesn't allow, or any key besides these, is dropped on its own; a wrong
envelope gets a 400.

## Finding one user's data

Ask for the support code (the bug report template has a line for it) and drop the hyphen.

- **Usage and performance data**, from every platform, is in the Analytics Engine dataset, indexed
  by the id: see below.
- **Android crashes**: Crashlytics gets the diagnostic id as its user id, and the support code as
  the custom key `support_code`, whether or not usage data is on. Search the Crashlytics console
  by user ID, or query the Crashlytics BigQuery export by `user.id`.

## The dataset

The relay writes one data point per entry to the dataset `mybicocca_telemetry` (Worker
binding `TELEMETRY`, see [`wrangler.jsonc`](../../web/apps/consumer/wrangler.jsonc)). Positions never
shift: an attribute an entry doesn't carry is written as an empty string.

| Column    | Holds                                                                       |
| --------- | --------------------------------------------------------------------------- |
| `index1`  | The diagnostic id                                                           |
| `blob1`   | Type: `journey`, `event` or `vital`                                         |
| `blob2`   | Name: the journey, event or vital                                           |
| `blob3`   | Platform: `android`, `ios` or `web`                                         |
| `blob4`   | App version                                                                 |
| `blob5`   | `outcome`                                                                   |
| `blob6`   | `source`                                                                    |
| `blob7`   | `service`                                                                   |
| `blob8`   | `career_pick`                                                               |
| `blob9`   | `screen`                                                                    |
| `blob10`  | `feature`                                                                   |
| `blob11`  | `error_name`                                                                |
| `blob12`  | Stack, reduced to file, line and column (`uncaught_error` only, else empty) |
| `double1` | Duration in ms (journey), the value (vital: ms, except `cls`), or 0 (event) |
| `double2` | 1, a count for `SUM()`                                                      |

A new attribute takes the next blob before the stack's; the relay's `ATTRIBUTE_BLOBS` sets the
order, and appending to it is the only change that keeps existing queries right.

Query it with the [SQL API](https://developers.cloudflare.com/analytics/analytics-engine/sql-api/),
using an API token with the Account Analytics Read permission:

```sh
curl "https://api.cloudflare.com/client/v4/accounts/$ACCOUNT_ID/analytics_engine/sql" \
  --header "Authorization: Bearer $API_TOKEN" \
  --data "SELECT timestamp, blob1 AS type, blob2 AS name, blob3 AS platform FROM mybicocca_telemetry LIMIT 10"
```

Analytics Engine may sample busy datasets; each row's `_sample_interval` says how many data
points it stands for, so weight counts and quantiles by it.

Everything one install sent, in order:

```sql
SELECT timestamp, blob1 AS type, blob2 AS name, blob3 AS platform, blob4 AS app,
       blob5 AS outcome, blob6 AS source, blob7 AS service, blob9 AS screen, blob10 AS feature,
       blob11 AS error_name, blob12 AS stack, double1 AS value
FROM mybicocca_telemetry
WHERE index1 = 'ABCDE12345'
ORDER BY timestamp
```

The 75th percentile of a journey, per day and platform:

```sql
SELECT toStartOfInterval(timestamp, INTERVAL '1' DAY) AS day, blob3 AS platform,
       quantileWeighted(0.75, double1, _sample_interval) AS p75_ms,
       SUM(_sample_interval) AS journeys
FROM mybicocca_telemetry
WHERE blob1 = 'journey' AND blob2 = 'exam_book' AND blob5 = 'ok'
  AND timestamp > NOW() - INTERVAL '30' DAY
GROUP BY day, platform
ORDER BY day, platform
```

Errors by kind and service over the last week:

```sql
SELECT blob5 AS outcome, blob7 AS service, SUM(_sample_interval * double2) AS errors
FROM mybicocca_telemetry
WHERE blob1 = 'event' AND blob2 = 'handled_error'
  AND timestamp > NOW() - INTERVAL '7' DAY
GROUP BY outcome, service
ORDER BY errors DESC
```

How the native apps' requests to each service fare:

```sql
SELECT blob7 AS service, blob5 AS outcome, SUM(_sample_interval) AS requests,
       quantileWeighted(0.5, double1, _sample_interval) AS p50_ms
FROM mybicocca_telemetry
WHERE blob1 = 'journey' AND blob2 = 'request'
  AND timestamp > NOW() - INTERVAL '7' DAY
GROUP BY service, outcome
ORDER BY requests DESC
```
