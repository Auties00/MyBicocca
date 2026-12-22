package it.attendance100.mybicocca.domain.model.calendar

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.longOrNull
import java.io.ByteArrayOutputStream
import java.util.Base64
import java.util.zip.DataFormatException
import java.util.zip.Deflater
import java.util.zip.Inflater

/** Why a shared calendar link could not be opened. */
enum class CalendarLinkError(val code: String) {
    /** Not a shared calendar link, or one that was cut or changed. */
    MALFORMED("malformed"),

    /** Made by a newer version of the app. */
    NEWER_VERSION("newer_version"),

    /** A shared calendar with no course in it. */
    EMPTY("empty"),
}

sealed interface CalendarLinkResult {
    data class Decoded(val calendar: ExternalCalendarDefinition) : CalendarLinkResult

    data class Invalid(val error: CalendarLinkError) : CalendarLinkResult
}

/**
 * The share link of a calendar, version 1, as the web app writes and reads it too:
 * `https://web.mybicocca.it/calendario#<payload>`, where the payload is the calendar's canonical
 * JSON, deflated (raw, no zlib header) and in base64url without padding. The fragment never
 * reaches a server.
 *
 * The canonical JSON has its keys in a fixed order and no whitespace:
 * `{"f":"mybicocca.calendar","v":1,"n":name,"aa":year,"cds":code,"inc":"l"|"le","c":[course...]}`,
 * a course being `[adCod,name,offerYear,courseYear,programmeCode,stream,exerciseGroup,labGroup,[unitIds]]`
 * with its trailing nulls and empty list left out. Compressed bytes may differ between the apps;
 * the canonical JSON may not.
 *
 * Legacy `https://web.mybicocca.it/cartella#<payload>` links with `"f":"mybicocca.folder"` are
 * still accepted on decode for backwards compatibility.
 */
object ExternalCalendarLinkCodec {

    const val BASE = "https://web.mybicocca.it/calendario"

    private const val LEGACY_BASE = "https://web.mybicocca.it/cartella"
    private const val FORMAT = "mybicocca.calendar"
    private const val LEGACY_FORMAT = "mybicocca.folder"
    private const val VERSION = 1
    private const val MAX_JSON_BYTES = 16 * 1024
    private const val MIN_ROW = 4
    private const val MAX_ROW = 9

    private val json = Json

    /** The canonical JSON of [calendar]. */
    fun canonical(calendar: ExternalCalendarDefinition): String = json.encodeToString(JsonElement.serializer(), buildJsonObject {
        put("f", JsonPrimitive(FORMAT))
        put("v", JsonPrimitive(VERSION))
        put("n", JsonPrimitive(calendar.name.trim().take(ExternalCalendarDefinition.NAME_MAX)))
        put("aa", JsonPrimitive(calendar.academicYear))
        put("cds", JsonPrimitive(calendar.programmeCode))
        put("inc", JsonPrimitive(if (calendar.include.exams) "le" else "l"))
        put("c", buildJsonArray { calendar.courses.forEach { add(row(it)) } })
    })

    private fun row(course: ExternalCalendarCourse): JsonArray {
        val cells = mutableListOf<JsonElement>(
            JsonPrimitive(course.activityCode),
            JsonPrimitive(course.name),
            JsonPrimitive(course.offerYear),
            JsonPrimitive(course.courseYear),
            text(course.programmeCode),
            text(course.stream),
            text(course.exerciseGroup),
            text(course.labGroup),
            JsonArray(course.unitIds.map(::JsonPrimitive)),
        )
        while (cells.size > MIN_ROW && cells.last().let { it is JsonNull || (it is JsonArray && it.isEmpty()) }) {
            cells.removeAt(cells.lastIndex)
        }
        return JsonArray(cells)
    }

    /** [courses] as the rows a link writes them, for an external calendar kept on the device. */
    fun coursesJson(courses: List<ExternalCalendarCourse>): String =
        json.encodeToString(JsonElement.serializer(), JsonArray(courses.map(::row)))

    /** The courses [coursesJson] wrote; null when the text is not such a list. */
    fun parseCourses(text: String): List<ExternalCalendarCourse>? {
        val rows = runCatching { json.parseToJsonElement(text) }.getOrNull() as? JsonArray ?: return null
        return rows.map { course(it) ?: return null }
    }

    private fun text(value: String?): JsonElement = value?.let(::JsonPrimitive) ?: JsonNull

    /** The link that opens [calendar]. */
    fun encode(calendar: ExternalCalendarDefinition): String {
        val bytes = canonical(calendar).toByteArray(Charsets.UTF_8)
        val deflater = Deflater(Deflater.BEST_COMPRESSION, true)
        val compressed = try {
            deflater.setInput(bytes)
            deflater.finish()
            val out = ByteArrayOutputStream()
            val buffer = ByteArray(1024)
            while (!deflater.finished()) out.write(buffer, 0, deflater.deflate(buffer))
            out.toByteArray()
        } finally {
            deflater.end()
        }
        return "$BASE#" + Base64.getUrlEncoder().withoutPadding().encodeToString(compressed)
    }

    /** Whether [text] is a shared calendar link at all (new or legacy), whatever its payload holds. */
    fun isCalendarLink(text: String): Boolean {
        val trimmed = text.trim()
        val hash = trimmed.indexOf('#')
        if (hash < 0 || hash == trimmed.lastIndex) return false
        val base = trimmed.substring(0, hash).trimEnd('/')
        return base.equals(BASE, ignoreCase = true) || base.equals(LEGACY_BASE, ignoreCase = true)
    }

    /** The calendar [link] carries; a link with padding in its payload or legacy URL/format is read too. */
    fun decode(link: String): CalendarLinkResult {
        val trimmed = link.trim()
        if (!isCalendarLink(trimmed)) return invalid(CalendarLinkError.MALFORMED)
        val payload = trimmed.substringAfter('#', missingDelimiterValue = "")
        if (payload.isEmpty()) return invalid(CalendarLinkError.MALFORMED)
        val compressed = try {
            Base64.getUrlDecoder().decode(payload)
        } catch (_: IllegalArgumentException) {
            return invalid(CalendarLinkError.MALFORMED)
        }
        val text = inflate(compressed) ?: return invalid(CalendarLinkError.MALFORMED)
        val root = try {
            json.parseToJsonElement(text)
        } catch (_: Exception) {
            return invalid(CalendarLinkError.MALFORMED)
        } as? JsonObject ?: return invalid(CalendarLinkError.MALFORMED)
        val format = root.string("f")
        if (format != FORMAT && format != LEGACY_FORMAT) return invalid(CalendarLinkError.MALFORMED)
        val version = (root["v"] as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull
            ?: return invalid(CalendarLinkError.MALFORMED)
        if (version > VERSION) return invalid(CalendarLinkError.NEWER_VERSION)
        if (version != VERSION) return invalid(CalendarLinkError.MALFORMED)
        val name = root.string("n") ?: return invalid(CalendarLinkError.MALFORMED)
        val year = root.int("aa") ?: return invalid(CalendarLinkError.MALFORMED)
        val programme = root.string("cds") ?: return invalid(CalendarLinkError.MALFORMED)
        val exams = when (root.string("inc")) {
            "l" -> false
            "le" -> true
            else -> return invalid(CalendarLinkError.MALFORMED)
        }
        val rows = root["c"] as? JsonArray ?: return invalid(CalendarLinkError.MALFORMED)
        if (rows.isEmpty()) return invalid(CalendarLinkError.EMPTY)
        if (rows.size > ExternalCalendarDefinition.COURSES_MAX) return invalid(CalendarLinkError.MALFORMED)
        val courses = rows.map { course(it) ?: return invalid(CalendarLinkError.MALFORMED) }
        return CalendarLinkResult.Decoded(
            ExternalCalendarDefinition(
                name = name.trim().take(ExternalCalendarDefinition.NAME_MAX),
                academicYear = year,
                programmeCode = programme,
                include = ExternalCalendarInclude(lessons = true, exams = exams),
                courses = courses,
            ),
        )
    }

    private fun course(element: JsonElement): ExternalCalendarCourse? {
        val row = element as? JsonArray ?: return null
        if (row.size !in MIN_ROW..MAX_ROW) return null
        fun stringAt(index: Int): String? = (row.getOrNull(index) as? JsonPrimitive)?.takeIf { it.isString }?.content
        fun intAt(index: Int): Int? = (row.getOrNull(index) as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull
        fun optionalAt(index: Int): Result<String?> = when (val cell = row.getOrNull(index)) {
            null, JsonNull -> Result.success(null)
            is JsonPrimitive -> if (cell.isString) Result.success(cell.content) else Result.failure(IllegalArgumentException())
            else -> Result.failure(IllegalArgumentException())
        }
        val unitIds = when (val cell = row.getOrNull(8)) {
            null, JsonNull -> emptyList()
            is JsonArray -> cell.map { (it as? JsonPrimitive)?.takeIf { p -> !p.isString }?.longOrNull ?: return null }
            else -> return null
        }
        return ExternalCalendarCourse(
            activityCode = stringAt(0)?.takeIf { it.isNotBlank() } ?: return null,
            name = stringAt(1) ?: return null,
            offerYear = intAt(2) ?: return null,
            courseYear = intAt(3) ?: return null,
            programmeCode = optionalAt(4).getOrElse { return null },
            stream = optionalAt(5).getOrElse { return null },
            exerciseGroup = optionalAt(6).getOrElse { return null },
            labGroup = optionalAt(7).getOrElse { return null },
            unitIds = unitIds,
        )
    }

    /** The inflated text, or null when it is not raw DEFLATE data or inflates past the limit. */
    private fun inflate(bytes: ByteArray): String? {
        val inflater = Inflater(true)
        return try {
            // Raw inflation wants one byte past the data to tell where it ends.
            inflater.setInput(bytes + 0)
            val out = ByteArrayOutputStream()
            val buffer = ByteArray(1024)
            while (!inflater.finished()) {
                val count = inflater.inflate(buffer)
                if (count == 0 && (inflater.needsInput() || inflater.needsDictionary())) return null
                out.write(buffer, 0, count)
                if (out.size() > MAX_JSON_BYTES) return null
            }
            out.toByteArray().toString(Charsets.UTF_8)
        } catch (_: DataFormatException) {
            null
        } finally {
            inflater.end()
        }
    }

    private fun JsonObject.string(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content

    private fun JsonObject.int(key: String): Int? = (this[key] as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull

    private fun invalid(error: CalendarLinkError) = CalendarLinkResult.Invalid(error)
}
