package it.attendance100.mybicocca.data.calendar.ics

import it.attendance100.mybicocca.data.calendar.CalendarColors
import it.attendance100.mybicocca.data.calendar.CalendarFormats
import it.attendance100.mybicocca.data.calendar.RecurrenceRule
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.ImportSkips
import it.attendance100.mybicocca.domain.model.calendar.ImportWarning
import it.attendance100.mybicocca.domain.model.calendar.ImportWarningCode
import it.attendance100.mybicocca.domain.model.calendar.UserEventStatus
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneOffset
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import java.time.temporal.ChronoUnit

/**
 * One event read from an iCalendar file, in Europe/Rome wall-clock time.
 *
 * @property recurrenceDate For a changed occurrence, the series day it replaces.
 * @property endTime Equal to [startTime] on the same day for an event with no end. An end at
 *   midnight is kept as 00:00 of the next day.
 * @property rrule The canonical rule string, see [RecurrenceRule.format].
 * @property status Upper-cased; CONFIRMED when missing or unknown.
 */
data class IcsEvent(
    val uid: String,
    val recurrenceDate: LocalDate?,
    val title: String,
    val notes: String?,
    val location: String?,
    val url: String?,
    val startDate: LocalDate,
    val endDate: LocalDate,
    val allDay: Boolean,
    val startTime: LocalTime?,
    val endTime: LocalTime?,
    val rrule: String?,
    val exDates: List<LocalDate>,
    val status: String,
    val sequence: Int,
    val lastModified: Instant?,
)

/**
 * The calendar a file describes.
 *
 * @property name X-WR-CALNAME, else the RFC 7986 NAME.
 * @property colorKey COLOR when it names an app colour, else X-APPLE-CALENDAR-COLOR matched to the
 *   nearest one.
 */
data class IcsCalendarInfo(val name: String?, val prodId: String?, val colorKey: CalendarColorKey?)

/**
 * @property events In file order; a rule turned into single events puts them at its series'
 *   position, by date.
 * @property warnings A [ImportWarningCode.TOO_MANY_EVENTS] warning, with an empty uid, comes first
 *   when reading stopped at [IcsReader.MAX_EVENTS].
 */
data class IcsParseResult(
    val calendar: IcsCalendarInfo,
    val events: List<IcsEvent>,
    val skipped: ImportSkips,
    val warnings: List<ImportWarning>,
) {
    val truncated: Boolean get() = warnings.any { it.code == ImportWarningCode.TOO_MANY_EVENTS }
}

/**
 * Reads iCalendar files from Google, Apple, Outlook and the like. It never throws: a broken event
 * is counted and skipped, and the rest of the file is read.
 *
 * Only VEVENTs are kept. Reminders, to-dos, journal entries and free/busy blocks are counted and
 * dropped, VTIMEZONE blocks are ignored (zones are resolved by name), and so is METHOD. Events the
 * app exported from a university calendar are skipped, because the app already shows them.
 */
object IcsReader {

    /** The largest file the import accepts. */
    const val MAX_BYTES = 2 * 1024 * 1024

    const val MAX_EVENTS = 5000

    /** Most single events one expanded rule may become. */
    const val EXPANSION_CAP = 500

    private val SYSTEM_UID = Regex("""^(lesson|exam|deadline|appointment|library)_.+@mybicocca$""")
    private val UNSUPPORTED = setOf("VTODO", "VJOURNAL", "VFREEBUSY")
    private val STATUSES = setOf(UserEventStatus.CONFIRMED.value, UserEventStatus.CANCELLED.value, UserEventStatus.TENTATIVE.value)
    private val DURATION = Regex("""([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?=\d)(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?""")
    private val DATE_TIME_PARTS = Regex("""(\d{8})T(\d{2})(\d{2})(\d{2})(Z?)""")
    private val DIGITS = Regex("""\d{1,9}""")

    /**
     * Reads [bytes]. Rules the app cannot keep are expanded within a year before and two years after
     * [today].
     */
    fun read(bytes: ByteArray, today: LocalDate): IcsParseResult {
        val calendarProps = mutableListOf<IcsLine>()
        val outcomes = mutableListOf<Parsed>()
        var malformed = 0
        var unsupported = 0
        var alarms = 0
        var systemEvents = 0
        var eventsSeen = 0
        var truncated = false

        val stack = ArrayDeque<String>()
        var event: MutableList<IcsLine>? = null
        var eventDepth = -1
        var ignoredDepth = -1

        fun closeEvent(props: List<IcsLine>) {
            when (val outcome = finish(props)) {
                Outcome.Malformed -> malformed++
                Outcome.System -> systemEvents++
                is Outcome.Event -> outcomes += outcome.parsed
            }
        }

        for (raw in IcsText.lines(bytes)) {
            if (raw.isBlank()) continue
            val line = IcsText.parse(raw) ?: continue
            when (line.name) {
                "BEGIN" -> {
                    val component = line.value.trim().uppercase()
                    if (ignoredDepth != -1) {
                        stack.addLast(component)
                        continue
                    }
                    when {
                        component == "VEVENT" -> {
                            if (event != null) {
                                malformed++
                                while (stack.size >= eventDepth) stack.removeLast()
                            }
                            if (++eventsSeen > MAX_EVENTS) {
                                truncated = true
                                event = null
                                break
                            }
                            stack.addLast(component)
                            event = mutableListOf()
                            eventDepth = stack.size
                        }
                        component == "VCALENDAR" && event == null -> stack.addLast(component)
                        else -> {
                            if (component in UNSUPPORTED) unsupported++
                            if (component == "VALARM" && event != null) alarms++
                            stack.addLast(component)
                            ignoredDepth = stack.size
                        }
                    }
                }
                "END" -> {
                    val component = line.value.trim().uppercase()
                    if (component !in stack) continue
                    while (true) {
                        val top = stack.removeLast()
                        if (ignoredDepth != -1 && stack.size < ignoredDepth) ignoredDepth = -1
                        if (top == "VEVENT" && event != null && stack.size == eventDepth - 1) {
                            if (component == "VEVENT") closeEvent(event) else malformed++
                            event = null
                            eventDepth = -1
                        }
                        if (top == component) break
                    }
                }
                else -> when {
                    ignoredDepth != -1 -> Unit
                    event != null && stack.size == eventDepth -> event.add(line)
                    event == null && stack.all { it == "VCALENDAR" } -> calendarProps += line
                }
            }
        }
        if (event != null) malformed++

        val warnings = LinkedHashSet<ImportWarning>()
        if (truncated) warnings += ImportWarning(ImportWarningCode.TOO_MANY_EVENTS, "")
        val events = assemble(outcomes, today, warnings)
        return IcsParseResult(
            calendar = calendarInfo(calendarProps),
            events = events,
            skipped = ImportSkips(
                malformed = malformed,
                unsupportedComponents = unsupported,
                alarms = alarms,
                systemEvents = systemEvents,
            ),
            warnings = warnings.toList(),
        )
    }

    private fun calendarInfo(props: List<IcsLine>): IcsCalendarInfo {
        fun text(name: String) = props.firstOrNull { it.name == name }?.value?.let(IcsText::unescape)?.trim()?.ifEmpty { null }
        val colorKey = text("COLOR")?.let(CalendarColors::fromName)
            ?: text("X-APPLE-CALENDAR-COLOR")?.let(CalendarColors::nearest)
        return IcsCalendarInfo(
            name = text("X-WR-CALNAME") ?: text("NAME"),
            prodId = props.firstOrNull { it.name == "PRODID" }?.value?.trim()?.ifEmpty { null },
            colorKey = colorKey,
        )
    }

    /** One VEVENT before series and their changed occurrences are matched up. */
    private class Parsed(
        val event: IcsEvent,
        val rule: IcsRule?,
        val rdates: List<LocalDate>,
        val warnings: List<ImportWarning>,
    ) {
        val expands: Boolean get() = event.recurrenceDate == null && (rule is IcsRule.Expanded || rdates.isNotEmpty())
    }

    private sealed interface Outcome {
        data object Malformed : Outcome
        data object System : Outcome
        class Event(val parsed: Parsed) : Outcome
    }

    private sealed interface Moment {
        data class Day(val date: LocalDate) : Moment
        data class At(val time: ZonedDateTime) : Moment {
            val rome: ZonedDateTime get() = time.withZoneSameInstant(CalendarFormats.ROME)
        }

        fun romeDate(): LocalDate = when (this) {
            is Day -> date
            is At -> rome.toLocalDate()
        }
    }

    private class Duration(val days: Long, val seconds: Long)

    private fun finish(props: List<IcsLine>): Outcome {
        fun first(name: String) = props.firstOrNull { it.name == name }
        fun text(name: String) = first(name)?.value?.let(IcsText::unescape)?.trim()

        val uid = first("UID")?.value?.trim().orEmpty()
        if (uid.isEmpty()) return Outcome.Malformed
        if (SYSTEM_UID.matches(uid)) return Outcome.System

        val warnings = mutableListOf<ImportWarning>()
        fun at(line: IcsLine, value: String = line.value) = moment(value, line.params, uid, warnings)

        val start = first("DTSTART")?.let { at(it) } ?: return Outcome.Malformed
        val end = first("DTEND")?.let { at(it) ?: return Outcome.Malformed }
        val duration = if (end != null) null else first("DURATION")?.let { duration(it.value) ?: return Outcome.Malformed }

        val allDay = start is Moment.Day
        val startDate: LocalDate
        val endDate: LocalDate
        var startTime: LocalTime? = null
        var endTime: LocalTime? = null
        when (start) {
            is Moment.Day -> {
                val exclusiveEnd = when {
                    end != null -> end.romeDate()
                    duration != null -> start.date.plusDays(duration.days + duration.seconds / SECONDS_PER_DAY)
                    else -> null
                }
                startDate = start.date
                endDate = exclusiveEnd?.minusDays(1)?.takeIf { it >= start.date } ?: start.date
            }
            is Moment.At -> {
                val from = start.rome
                val to = when {
                    end is Moment.At -> end.rome
                    end is Moment.Day -> end.date.atStartOfDay(CalendarFormats.ROME)
                    duration != null -> ZonedDateTime.of(from.toLocalDateTime().plusDays(duration.days), CalendarFormats.ROME)
                        .plusSeconds(duration.seconds)
                    else -> from
                }
                if (to.toInstant() < from.toInstant()) return Outcome.Malformed
                val fromLocal = from.toLocalDateTime().truncatedTo(ChronoUnit.MINUTES)
                val toLocal = to.toLocalDateTime().truncatedTo(ChronoUnit.MINUTES).coerceAtLeast(fromLocal)
                startDate = fromLocal.toLocalDate()
                startTime = fromLocal.toLocalTime()
                endDate = toLocal.toLocalDate()
                endTime = toLocal.toLocalTime()
            }
        }

        val recurrenceDate = first("RECURRENCE-ID")?.let { at(it)?.romeDate() ?: return Outcome.Malformed }
        val exDates = dates(props, "EXDATE") { line, value -> at(line, value) }
        val rdates = if (recurrenceDate == null) dates(props, "RDATE") { line, value -> at(line, value) } else emptyList()
        val rule = first("RRULE")?.takeIf { recurrenceDate == null }?.let { line ->
            when (val read = IcsRecurrence.read(line.value, startTime, hasRdates = rdates.isNotEmpty())) {
                IcsRule.Invalid -> {
                    warnings += ImportWarning(ImportWarningCode.INVALID_RULE, uid)
                    null
                }
                else -> read
            }
        }
        if (recurrenceDate == null && (rule is IcsRule.Expanded || rdates.isNotEmpty())) {
            warnings += ImportWarning(ImportWarningCode.EXPANDED_RULE, uid)
        }

        val status = first("STATUS")?.value?.trim()?.uppercase()?.takeIf { it in STATUSES } ?: UserEventStatus.CONFIRMED.value
        val event = IcsEvent(
            uid = uid,
            recurrenceDate = recurrenceDate,
            title = text("SUMMARY").orEmpty(),
            notes = text("DESCRIPTION")?.ifEmpty { null },
            location = text("LOCATION")?.ifEmpty { null },
            url = first("URL")?.value?.trim()?.ifEmpty { null },
            startDate = startDate,
            endDate = endDate,
            allDay = allDay,
            startTime = startTime,
            endTime = endTime,
            rrule = (rule as? IcsRule.Kept)?.rule?.format(),
            exDates = exDates,
            status = status,
            sequence = first("SEQUENCE")?.value?.trim()?.takeIf(DIGITS::matches)?.toInt() ?: 0,
            lastModified = first("LAST-MODIFIED")?.let { (moment(it.value, it.params, uid, null) as? Moment.At)?.time?.toInstant() },
        )
        return Outcome.Event(Parsed(event, rule, rdates, warnings))
    }

    private fun dates(props: List<IcsLine>, name: String, moment: (IcsLine, String) -> Moment?): List<LocalDate> =
        props.filter { it.name == name }.flatMap { line ->
            line.value.split(',').mapNotNull { value -> moment(line, value.substringBefore('/'))?.romeDate() }
        }

    /**
     * A DATE or DATE-TIME value. UTC and TZID times keep their instant; a TZID neither IANA nor
     * Windows knows, and a time with no zone, are read as Italian time with a warning.
     */
    private fun moment(value: String, params: Map<String, String>, uid: String, warnings: MutableList<ImportWarning>?): Moment? {
        val text = value.trim().uppercase()
        if (text.length == 8 && text.all(Char::isDigit)) return date(text)?.let(Moment::Day)
        if (params["VALUE"].equals("DATE", ignoreCase = true)) return null
        val local = dateTime(text) ?: return null
        if (text.endsWith("Z")) return Moment.At(local.atZone(ZoneOffset.UTC))
        val tzid = params["TZID"]?.trim()?.ifEmpty { null }
        val zone = if (tzid == null) {
            warnings?.add(ImportWarning(ImportWarningCode.FLOATING_TIME, uid))
            CalendarFormats.ROME
        } else {
            IcsZones.resolve(tzid) ?: CalendarFormats.ROME.also {
                warnings?.add(ImportWarning(ImportWarningCode.UNKNOWN_TIME_ZONE, uid))
            }
        }
        return Moment.At(ZonedDateTime.of(local, zone))
    }

    private fun date(text: String): LocalDate? = try {
        LocalDate.parse(text, DateTimeFormatter.BASIC_ISO_DATE)
    } catch (_: DateTimeParseException) {
        null
    }

    /** `yyyyMMddTHHmmss`, optionally with Z; a leap second reads as :59. */
    private fun dateTime(text: String): LocalDateTime? {
        val match = DATE_TIME_PARTS.matchEntire(text) ?: return null
        val (day, hour, minute, second) = match.destructured
        val date = date(day) ?: return null
        if (hour.toInt() > 23 || minute.toInt() > 59 || second.toInt() > 60) return null
        return LocalDateTime.of(date, LocalTime.of(hour.toInt(), minute.toInt(), minOf(second.toInt(), 59)))
    }

    /**
     * H, M and S are exact; D and W are calendar days. A negative one ends before it starts. Null
     * when malformed.
     */
    private fun duration(value: String): Duration? {
        val match = DURATION.matchEntire(value.trim().uppercase()) ?: return null
        val (sign, weeks, days, hours, minutes, seconds) = match.destructured
        if (listOf(weeks, days, hours, minutes, seconds).all { it.isEmpty() }) return null
        fun number(text: String) = text.ifEmpty { "0" }.toLong()
        val factor = if (sign == "-") -1 else 1
        return Duration(
            days = factor * (number(weeks) * 7 + number(days)),
            seconds = factor * (number(hours) * 3600 + number(minutes) * 60 + number(seconds)),
        )
    }

    /**
     * Matches changed occurrences to their series, whose days they replace, and expands the rules
     * the app cannot keep. A changed occurrence of an expanded series becomes a single event too.
     */
    private fun assemble(parsed: List<Parsed>, today: LocalDate, warnings: MutableSet<ImportWarning>): List<IcsEvent> {
        val replacedDays = parsed
            .mapNotNull { p -> p.event.recurrenceDate?.let { p.event.uid to it } }
            .groupBy({ it.first }, { it.second })
        val expandedUids = parsed.filter { it.expands }.mapTo(mutableSetOf()) { it.event.uid }
        return parsed.flatMap { p ->
            warnings += p.warnings
            val event = p.event
            when {
                event.recurrenceDate != null && event.uid in expandedUids ->
                    listOf(event.copy(uid = expandedUid(event.uid, event.recurrenceDate), recurrenceDate = null))
                event.recurrenceDate != null -> listOf(event)
                p.expands -> expand(p, replacedDays[event.uid].orEmpty(), today)
                event.rrule == null -> listOf(event.copy(exDates = emptyList()))
                else -> listOf(event.copy(exDates = (event.exDates + replacedDays[event.uid].orEmpty()).distinct().sorted()))
            }
        }
    }

    private fun expand(parsed: Parsed, replaced: List<LocalDate>, today: LocalDate): List<IcsEvent> {
        val event = parsed.event
        val span = ChronoUnit.DAYS.between(event.startDate, event.endDate)
        val windowStart = today.minusYears(1)
        val windowEnd = today.plusYears(2)
        val generated = when (val rule = parsed.rule) {
            is IcsRule.Expanded -> rule.spec.dates(event.startDate, from = windowStart)
            is IcsRule.Kept -> rule.rule.toSpec().dates(event.startDate, from = windowStart)
            IcsRule.Invalid, null -> sequenceOf(event.startDate)
        }.takeWhile { it <= windowEnd }.toList()
        val skip = (event.exDates + replaced).toSet()
        return (generated + parsed.rdates)
            .distinct()
            .sorted()
            .filter { it !in skip && it in windowStart..windowEnd }
            .take(EXPANSION_CAP)
            .map { day ->
                event.copy(
                    uid = expandedUid(event.uid, day),
                    startDate = day,
                    endDate = day.plusDays(span),
                    rrule = null,
                    exDates = emptyList(),
                )
            }
    }

    private fun expandedUid(uid: String, day: LocalDate) = "$uid#${CalendarFormats.basicDate(day)}"

    private const val SECONDS_PER_DAY = 86_400L
}
