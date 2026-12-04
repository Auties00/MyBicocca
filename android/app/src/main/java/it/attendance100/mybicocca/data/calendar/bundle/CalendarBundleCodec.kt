package it.attendance100.mybicocca.data.calendar.bundle

import it.attendance100.mybicocca.data.calendar.CalendarFormats
import it.attendance100.mybicocca.data.calendar.RecurrenceRule
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.UserEventStatus
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull

/** How many records of each kind a bundle had that could not be read. */
data class BundleSkips(val folders: Int = 0, val calendars: Int = 0, val settings: Int = 0, val events: Int = 0)

sealed interface BundleDecodeResult {
    data class Decoded(val bundle: CalendarBundle, val skipped: BundleSkips) : BundleDecodeResult

    data class Refused(val error: BundleError) : BundleDecodeResult
}

enum class BundleError(val code: String) {
    /** A newer app wrote it; this one must be updated to read it. */
    UNSUPPORTED_VERSION("unsupported-version"),

    NOT_A_BUNDLE("not-a-bundle"),
}

/**
 * Reads and writes [CalendarBundle] files. Reading is record by record: a record with a wrong type,
 * a missing required field or impossible dates is skipped and counted, and the rest is kept.
 * Unknown keys are dropped, and so is a colour name this build does not know. A null reads as a
 * missing field. The rules match the web codec's, which the shared fixtures hold both to.
 */
object CalendarBundleCodec {

    private enum class Kind { TEXT, WHOLE, FLAG, TEXTS, OBJECT }

    private val ORIGIN_KINDS = mapOf(
        "fileName" to Kind.TEXT, "icsName" to Kind.TEXT, "prodId" to Kind.TEXT, "copiedFrom" to Kind.TEXT,
        "importedAt" to Kind.TEXT,
    )
    private val COURSE_KINDS = mapOf("activityCode" to Kind.TEXT, "name" to Kind.TEXT)
    private val FOLDER_KINDS = mapOf(
        "id" to Kind.TEXT, "name" to Kind.TEXT, "sortOrder" to Kind.WHOLE, "collapsed" to Kind.FLAG,
        "createdAt" to Kind.TEXT, "updatedAt" to Kind.TEXT, "deletedAt" to Kind.TEXT,
    )
    private val CALENDAR_KINDS = mapOf(
        "id" to Kind.TEXT, "kind" to Kind.TEXT, "name" to Kind.TEXT, "description" to Kind.TEXT,
        "ownerId" to Kind.TEXT, "origin" to Kind.OBJECT, "createdAt" to Kind.TEXT, "updatedAt" to Kind.TEXT,
        "deletedAt" to Kind.TEXT,
    )
    private val SETTINGS_KINDS = mapOf(
        "calendarId" to Kind.TEXT, "colorKey" to Kind.TEXT, "visible" to Kind.FLAG, "folderId" to Kind.TEXT,
        "sortOrder" to Kind.WHOLE, "updatedAt" to Kind.TEXT,
    )
    private val EVENT_KINDS = mapOf(
        "id" to Kind.TEXT, "calendarId" to Kind.TEXT, "uid" to Kind.TEXT, "title" to Kind.TEXT, "notes" to Kind.TEXT,
        "location" to Kind.TEXT, "url" to Kind.TEXT, "course" to Kind.OBJECT, "startDate" to Kind.TEXT,
        "endDate" to Kind.TEXT, "allDay" to Kind.FLAG, "startTime" to Kind.TEXT, "endTime" to Kind.TEXT,
        "timeZone" to Kind.TEXT, "rrule" to Kind.TEXT, "exDates" to Kind.TEXTS, "seriesId" to Kind.TEXT,
        "recurrenceDate" to Kind.TEXT, "status" to Kind.TEXT, "sequence" to Kind.WHOLE, "createdAt" to Kind.TEXT,
        "updatedAt" to Kind.TEXT, "deletedAt" to Kind.TEXT,
    )
    private val NESTED_KINDS = mapOf("origin" to ORIGIN_KINDS, "course" to COURSE_KINDS)

    /** A UTC instant as both apps write it; offsets and looser forms are refused. */
    private val INSTANT = Regex("""\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,9})?)?Z""")
    private val DATE = Regex("""\d{4}-\d{2}-\d{2}""")

    private val json = Json {
        ignoreUnknownKeys = true
        explicitNulls = false
        encodeDefaults = true
        prettyPrint = true
    }

    fun encode(bundle: CalendarBundle): String = json.encodeToString(CalendarBundle.serializer(), bundle)

    fun decode(bytes: ByteArray): BundleDecodeResult = decode(bytes.toString(Charsets.UTF_8).removePrefix("﻿"))

    fun decode(text: String): BundleDecodeResult {
        val root = try {
            json.parseToJsonElement(text) as? JsonObject
        } catch (_: SerializationException) {
            null
        } ?: return BundleDecodeResult.Refused(BundleError.NOT_A_BUNDLE)
        val format = (root["format"] as? JsonPrimitive)?.takeIf { it.isString }?.content
        val version = (root["version"] as? JsonPrimitive)?.takeUnless { it.isString }?.doubleOrNull
        if (format != CalendarBundle.FORMAT || version == null || version % 1.0 != 0.0 || version < 1) {
            return BundleDecodeResult.Refused(BundleError.NOT_A_BUNDLE)
        }
        if (version > CalendarBundle.VERSION) return BundleDecodeResult.Refused(BundleError.UNSUPPORTED_VERSION)
        val lists = listOf("folders", "calendars", "settings", "events")
        if (lists.any { root.containsKey(it) && root[it] !is JsonArray }) return BundleDecodeResult.Refused(BundleError.NOT_A_BUNDLE)

        val folders = records(root["folders"], FOLDER_KINDS, BundleFolder.serializer(), ::validFolder)
        val calendars = records(root["calendars"], CALENDAR_KINDS, BundleCalendar.serializer(), ::validCalendar)
        val settings = records(root["settings"], SETTINGS_KINDS, BundleSettings.serializer(), ::validSettings)
        val events = records(root["events"], EVENT_KINDS, BundleEvent.serializer(), ::validEvent)
        val generator = root["generator"] as? JsonObject
        val purpose = string(root["purpose"])
        val bundle = CalendarBundle(
            purpose = if (purpose == CalendarBundle.PURPOSE_BACKUP) purpose else CalendarBundle.PURPOSE_SHARE,
            exportedAt = string(root["exportedAt"]).orEmpty(),
            generator = BundleGenerator(
                platform = string(generator?.get("platform")).orEmpty(),
                appVersion = string(generator?.get("appVersion")).orEmpty(),
            ),
            timeZone = string(root["timeZone"]) ?: "Europe/Rome",
            folders = folders.first,
            calendars = calendars.first,
            settings = settings.first,
            events = events.first,
        )
        return BundleDecodeResult.Decoded(
            bundle,
            BundleSkips(folders.second, calendars.second, settings.second, events.second),
        )
    }

    private fun string(element: JsonElement?): String? = (element as? JsonPrimitive)?.takeIf { it.isString }?.content

    private fun <T> decodeOrNull(serializer: KSerializer<T>, element: JsonElement): T? = try {
        json.decodeFromJsonElement(serializer, element)
    } catch (_: SerializationException) {
        null
    } catch (_: IllegalArgumentException) {
        null
    }

    /** The readable records of [element] and how many were not. */
    private fun <T> records(
        element: JsonElement?,
        kinds: Map<String, Kind>,
        serializer: KSerializer<T>,
        validate: (T) -> T?,
    ): Pair<List<T>, Int> {
        val array = element as? JsonArray ?: return emptyList<T>() to 0
        val kept = array.mapNotNull { item ->
            (item as? JsonObject)?.let { typed(it, kinds) }?.let { decodeOrNull(serializer, it) }?.let(validate)
        }
        return kept to array.size - kept.size
    }

    /**
     * [record] with its nulls and unknown keys dropped, or null when a known field has the wrong
     * JSON type: kotlinx would read "3" as a number and "true" as a flag, which the web refuses.
     */
    private fun typed(record: JsonObject, kinds: Map<String, Kind>): JsonObject? {
        val out = LinkedHashMap<String, JsonElement>()
        for ((key, value) in record) {
            if (value is JsonNull) continue
            out[key] = when (kinds[key] ?: continue) {
                Kind.TEXT -> value.takeIf { it is JsonPrimitive && it.isString } ?: return null
                Kind.FLAG -> value.takeIf { it is JsonPrimitive && !it.isString && it.booleanOrNull != null } ?: return null
                Kind.WHOLE -> {
                    val number = (value as? JsonPrimitive)?.takeUnless { it.isString }?.doubleOrNull ?: return null
                    if (number % 1.0 != 0.0 || number < 0 || number > Int.MAX_VALUE) return null
                    JsonPrimitive(number.toInt())
                }
                Kind.TEXTS -> value.takeIf { list -> list is JsonArray && list.all { it is JsonPrimitive && it.isString } } ?: return null
                Kind.OBJECT -> typed(value as? JsonObject ?: return null, NESTED_KINDS.getValue(key)) ?: return null
            }
        }
        return JsonObject(out)
    }

    private fun validFolder(folder: BundleFolder): BundleFolder? = folder.takeIf {
        it.id.isNotBlank() && it.name.isNotBlank() && instants(it.createdAt, it.updatedAt) && optionalInstant(it.deletedAt)
    }

    /** A missing or blank kind is a plain local calendar; an unknown one is kept. */
    private fun validCalendar(calendar: BundleCalendar): BundleCalendar? = calendar.takeIf {
        it.id.isNotBlank() && it.name.isNotBlank() && instants(it.createdAt, it.updatedAt) &&
            optionalInstant(it.deletedAt) && optionalInstant(it.origin?.importedAt)
    }?.let { it.copy(kind = it.kind.trim().ifEmpty { "LOCAL" }) }

    private fun validSettings(settings: BundleSettings): BundleSettings? {
        if (settings.calendarId.isBlank() || !instants(settings.updatedAt)) return null
        return settings.copy(colorKey = settings.colorKey?.takeIf { CalendarColorKey.fromKey(it) != null })
    }

    /**
     * A timed event needs a valid start time; its end time, when given, must be valid and not before
     * the start on a one-day event. Without an end time it is a point in time.
     */
    private fun validEvent(event: BundleEvent): BundleEvent? {
        if (event.id.isBlank() || event.calendarId.isBlank()) return null
        if (event.course != null && (event.course.activityCode.isBlank() || event.course.name.isBlank())) return null
        if (!instants(event.createdAt, event.updatedAt) || !optionalInstant(event.deletedAt)) return null
        val start = date(event.startDate) ?: return null
        val end = date(event.endDate) ?: return null
        if (end < start) return null
        val exDates = event.exDates.map { date(it) ?: return null }.distinct().sorted()
        val recurrenceDate = event.recurrenceDate?.ifEmpty { null }
        if (recurrenceDate != null && date(recurrenceDate) == null) return null
        if (event.rrule != null && RecurrenceRule.parse(event.rrule) == null) return null
        var startTime: String? = null
        var endTime: String? = null
        // Times mean nothing on an all-day event, so they are dropped unread.
        if (!event.allDay) {
            val from = CalendarFormats.parseTime(event.startTime) ?: return null
            val until = if (event.endTime == null) from else CalendarFormats.parseTime(event.endTime) ?: return null
            if (start == end && until < from) return null
            startTime = CalendarFormats.formatTime(from)
            endTime = CalendarFormats.formatTime(until)
        }
        return event.copy(
            uid = event.uid?.takeIf { it.isNotBlank() } ?: "${event.id}@mybicocca",
            startTime = startTime,
            endTime = endTime,
            exDates = exDates.map { it.toString() },
            recurrenceDate = recurrenceDate,
            status = UserEventStatus.of(event.status).value,
        )
    }

    private fun date(value: String) = value.takeIf(DATE::matches)?.let(CalendarFormats::parseDate)

    private fun instant(value: String) = INSTANT.matches(value) && CalendarFormats.parseInstant(value) != null

    private fun instants(vararg values: String) = values.all(::instant)

    private fun optionalInstant(value: String?) = value == null || instant(value)
}
