package it.attendance100.mybicocca.data.calendar.ics

import it.attendance100.mybicocca.data.calendar.CalendarFormats
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** What the reader made of a file, in the shape of the shared `.expected.json` fixtures and the web's ParsedCalendar. */
internal fun IcsParseResult.toFixtureJson(): JsonObject = JsonObject(
    mapOf(
        "calendar" to JsonObject(
            mapOf(
                "name" to text(calendar.name),
                "prodId" to text(calendar.prodId),
                "colorKey" to text(calendar.colorKey?.key),
            ),
        ),
        "events" to JsonArray(events.map { it.toFixtureJson() }),
        "skipped" to JsonObject(
            mapOf(
                "malformed" to JsonPrimitive(skipped.malformed),
                "unsupportedComponents" to JsonPrimitive(skipped.unsupportedComponents),
                "alarms" to JsonPrimitive(skipped.alarms),
                "systemEvents" to JsonPrimitive(skipped.systemEvents),
            ),
        ),
        "warnings" to JsonArray(
            warnings.map { JsonObject(mapOf("code" to JsonPrimitive(it.code.code), "uid" to JsonPrimitive(it.uid))) },
        ),
    ),
)

private fun IcsEvent.toFixtureJson(): JsonElement = JsonObject(
    mapOf(
        "uid" to JsonPrimitive(uid),
        "recurrenceDate" to text(recurrenceDate?.toString()),
        "title" to JsonPrimitive(title),
        "notes" to text(notes),
        "location" to text(location),
        "url" to text(url),
        "startDate" to JsonPrimitive(startDate.toString()),
        "endDate" to JsonPrimitive(endDate.toString()),
        "allDay" to JsonPrimitive(allDay),
        "startTime" to text(startTime?.let(CalendarFormats::formatTime)),
        "endTime" to text(endTime?.let(CalendarFormats::formatTime)),
        "rrule" to text(rrule),
        "exDates" to JsonArray(exDates.map { JsonPrimitive(it.toString()) }),
        "status" to JsonPrimitive(status),
        "sequence" to JsonPrimitive(sequence),
        "lastModified" to text(lastModified?.let(CalendarFormats::formatInstant)),
    ),
)

private fun text(value: String?): JsonElement = value?.let(::JsonPrimitive) ?: JsonNull
