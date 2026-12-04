package it.attendance100.mybicocca.data.calendar.bundle

import it.attendance100.mybicocca.data.calendar.CalendarFormats
import it.attendance100.mybicocca.data.calendar.RecurrenceRule
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.intOrNull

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
 * Unknown keys are dropped, and so is a colour name this build does not know.
 */
object CalendarBundleCodec {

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
        val version = (root["version"] as? JsonPrimitive)?.takeUnless { it.isString }?.intOrNull
        if (format != CalendarBundle.FORMAT || version == null || version < 1) {
            return BundleDecodeResult.Refused(BundleError.NOT_A_BUNDLE)
        }
        if (version > CalendarBundle.VERSION) return BundleDecodeResult.Refused(BundleError.UNSUPPORTED_VERSION)

        val folders = records(root["folders"], BundleFolder.serializer(), ::validFolder)
        val calendars = records(root["calendars"], BundleCalendar.serializer(), ::validCalendar)
        val settings = records(root["settings"], BundleSettings.serializer(), ::validSettings)
        val events = records(root["events"], BundleEvent.serializer(), ::validEvent)
        val bundle = CalendarBundle(
            purpose = string(root["purpose"]) ?: CalendarBundle.PURPOSE_SHARE,
            exportedAt = string(root["exportedAt"]),
            generator = (root["generator"] as? JsonObject)?.let { decodeOrNull(BundleGenerator.serializer(), it) },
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
    private fun <T> records(element: JsonElement?, serializer: KSerializer<T>, validate: (T) -> T?): Pair<List<T>, Int> {
        val array = element as? JsonArray ?: return emptyList<T>() to 0
        val kept = array.mapNotNull { item -> (item as? JsonObject)?.let { decodeOrNull(serializer, it) }?.let(validate) }
        return kept to array.size - kept.size
    }

    private fun validFolder(folder: BundleFolder): BundleFolder? = folder.takeIf {
        it.id.isNotBlank() && instants(it.createdAt, it.updatedAt) && optionalInstant(it.deletedAt)
    }

    private fun validCalendar(calendar: BundleCalendar): BundleCalendar? = calendar.takeIf {
        it.id.isNotBlank() && instants(it.createdAt, it.updatedAt) && optionalInstant(it.deletedAt) &&
            optionalInstant(it.origin?.importedAt)
    }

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
        if (!instants(event.createdAt, event.updatedAt) || !optionalInstant(event.deletedAt)) return null
        val start = CalendarFormats.parseDate(event.startDate) ?: return null
        val end = CalendarFormats.parseDate(event.endDate) ?: return null
        if (end < start) return null
        if (event.exDates.any { CalendarFormats.parseDate(it) == null }) return null
        if (event.recurrenceDate != null && CalendarFormats.parseDate(event.recurrenceDate) == null) return null
        if (event.rrule != null && RecurrenceRule.parse(event.rrule) == null) return null
        var endTime = event.endTime
        if (!event.allDay) {
            val startTime = CalendarFormats.parseTime(event.startTime) ?: return null
            val finish = if (event.endTime == null) startTime else CalendarFormats.parseTime(event.endTime) ?: return null
            if (start == end && finish < startTime) return null
            endTime = CalendarFormats.formatTime(finish)
        }
        return event.copy(uid = event.uid?.takeIf { it.isNotBlank() } ?: "${event.id}@mybicocca", endTime = endTime)
    }

    private fun instants(vararg values: String) = values.all { CalendarFormats.parseInstant(it) != null }

    private fun optionalInstant(value: String?) = value == null || CalendarFormats.parseInstant(value) != null
}
