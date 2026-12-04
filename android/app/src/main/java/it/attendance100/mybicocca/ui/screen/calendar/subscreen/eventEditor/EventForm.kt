package it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventEditor

import it.attendance100.mybicocca.data.calendar.Occurrences
import it.attendance100.mybicocca.data.calendar.RecurrenceExpander
import it.attendance100.mybicocca.data.calendar.RecurrenceFrequency
import it.attendance100.mybicocca.data.calendar.RecurrenceRule
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CourseLink
import it.attendance100.mybicocca.domain.model.calendar.SeriesScope
import it.attendance100.mybicocca.domain.model.calendar.UserEventSeries
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.temporal.ChronoUnit

/*
 * The event editor's logic, apart from any screen: the form for a new event, a series or one
 * occurrence of it, what saving it writes and what a form gets wrong. The repeats are the presets
 * the web editor offers; a rule an import brought that fits none of them is kept as it is.
 */

const val EVENT_TITLE_MAX = 200
const val EVENT_COUNT_MAX = 999

enum class RepeatPreset { NONE, DAILY, WEEKLY, BIWEEKLY, MONTHLY, YEARLY, CUSTOM }

enum class RepeatEnd { NEVER, UNTIL, COUNT }

/**
 * What the editor shows.
 *
 * @property calendarId Null for the calendar saving creates, when the student has none that takes
 *   events yet.
 * @property startTime Kept while all-day, so turning it off brings the times back.
 * @property weekdays The days a weekly repeat falls on. The start's weekday is one of them whatever
 *   this says, as calendar apps want the first occurrence to follow the rule.
 * @property count As typed.
 * @property custom The rule [RepeatPreset.CUSTOM] keeps: one no preset covers.
 */
data class EventForm(
    val title: String,
    val calendarId: CalendarId?,
    val allDay: Boolean,
    val startDate: LocalDate,
    val startTime: LocalTime,
    val endDate: LocalDate,
    val endTime: LocalTime,
    val repeat: RepeatPreset = RepeatPreset.NONE,
    val weekdays: Set<DayOfWeek> = setOf(startDate.dayOfWeek),
    val ends: RepeatEnd = RepeatEnd.NEVER,
    val until: LocalDate = startDate.plusDays(30),
    val count: String = "10",
    val custom: RecurrenceRule? = null,
    val course: CourseLink? = null,
    val location: String = "",
    val notes: String = "",
)

/**
 * What the editor changes: a new event, a whole series (a one-off is a series of one), or one
 * occurrence of a repeating series, edited on its own already or not yet.
 */
sealed interface EditTarget {
    data object New : EditTarget

    /** [slotDate]: the occurrence it was opened from, when it was. */
    data class Series(val row: UserEventSeries, val slotDate: LocalDate? = null) : EditTarget

    data class Occurrence(
        val master: UserEventSeries,
        val slotDate: LocalDate,
        val override: UserEventSeries?,
    ) : EditTarget
}

/** What a form gets wrong, by field; all null when it can be saved. */
data class EventProblems(
    val title: TitleProblem? = null,
    val endBeforeStart: Boolean = false,
    val untilBeforeStart: Boolean = false,
    val countInvalid: Boolean = false,
) {
    val any: Boolean get() = title != null || endBeforeStart || untilBeforeStart || countInvalid
}

enum class TitleProblem { Required, TooLong }

/** Where a new event starts on [date]: the next full hour today, else nine in the morning. */
fun defaultStartMinute(date: LocalDate, now: LocalDateTime): Int {
    if (date != now.toLocalDate()) return 9 * 60
    val minute = now.hour * 60 + now.minute
    return minOf((minute / 60 + 1) * 60, 23 * 60)
}

/** A one-hour event on [date] from [startMinute], in [calendarId]. */
fun newEventForm(date: LocalDate, startMinute: Int, calendarId: CalendarId?): EventForm {
    val start = date.atStartOfDay().plusMinutes(startMinute.toLong())
    val end = start.plusHours(1)
    return EventForm(
        title = "",
        calendarId = calendarId,
        allDay = false,
        startDate = start.toLocalDate(),
        startTime = start.toLocalTime(),
        endDate = end.toLocalDate(),
        endTime = end.toLocalTime(),
    )
}

/** The preset [rule] reads as on a series starting on [startDate]. */
fun presetOf(rule: RecurrenceRule?, startDate: LocalDate): RepeatPreset {
    if (rule == null) return RepeatPreset.NONE
    return when {
        rule.frequency == RecurrenceFrequency.DAILY && rule.interval == 1 -> RepeatPreset.DAILY
        // A weekly rule that skips the start's own weekday is kept as imported.
        rule.frequency == RecurrenceFrequency.WEEKLY && rule.interval <= 2 &&
            (rule.byDay.isEmpty() || startDate.dayOfWeek in rule.byDay) ->
            if (rule.interval == 1) RepeatPreset.WEEKLY else RepeatPreset.BIWEEKLY
        rule.frequency == RecurrenceFrequency.MONTHLY && rule.interval == 1 &&
            (rule.byMonthDay ?: startDate.dayOfMonth) == startDate.dayOfMonth -> RepeatPreset.MONTHLY
        rule.frequency == RecurrenceFrequency.YEARLY && rule.interval == 1 -> RepeatPreset.YEARLY
        else -> RepeatPreset.CUSTOM
    }
}

/** The form of [row] with its first occurrence on [startDate] and the repeat of [rrule]. */
private fun formOf(row: UserEventSeries, startDate: LocalDate, rrule: String?): EventForm {
    val rule = rrule?.let(RecurrenceRule::parse)
    val repeat = presetOf(rule, startDate)
    val fallback = newEventForm(startDate, 9 * 60, null)
    return EventForm(
        title = row.title,
        calendarId = row.calendarId,
        allDay = row.allDay,
        startDate = startDate,
        startTime = row.startTime ?: fallback.startTime,
        endDate = startDate.plusDays(ChronoUnit.DAYS.between(row.startDate, row.endDate)),
        endTime = row.endTime ?: fallback.endTime,
        repeat = repeat,
        weekdays = rule?.byDay?.takeIf { it.isNotEmpty() } ?: setOf(startDate.dayOfWeek),
        ends = when {
            rule?.count != null -> RepeatEnd.COUNT
            rule?.until != null -> RepeatEnd.UNTIL
            else -> RepeatEnd.NEVER
        },
        until = rule?.until ?: fallback.until,
        count = (rule?.count ?: 10).toString(),
        custom = rule.takeIf { repeat == RepeatPreset.CUSTOM },
        course = row.course,
        location = row.location.orEmpty(),
        notes = row.notes.orEmpty(),
    )
}

/** The form the editor opens on for [target]. */
fun formFor(target: EditTarget): EventForm? = when (target) {
    EditTarget.New -> null
    is EditTarget.Series -> formOf(target.row, target.row.startDate, target.row.rrule)
    is EditTarget.Occurrence -> target.override?.let { formOf(it, it.startDate, null) }
        ?: formOf(target.master, target.slotDate, null)
}

/**
 * A new event like the occurrence of [master] on [firstDate], or like its changed occurrence
 * [override]: its content and times on that day, with the series' repeat from that day.
 */
fun duplicateForm(master: UserEventSeries, override: UserEventSeries?, firstDate: LocalDate): EventForm =
    formOf(override ?: master, firstDate, master.rrule)

/**
 * [form] starting on [date] at [time]: the end keeps the event's length, and the repeat's weekdays
 * take the new start's.
 */
fun EventForm.withStart(date: LocalDate, time: LocalTime): EventForm {
    val weekdaysFollow = weekdays == setOf(startDate.dayOfWeek)
    val moved = copy(
        startDate = date,
        startTime = time,
        weekdays = if (weekdaysFollow) setOf(date.dayOfWeek) else weekdays + date.dayOfWeek,
    )
    if (allDay) return moved.copy(endDate = date.plusDays(ChronoUnit.DAYS.between(startDate, endDate).coerceAtLeast(0)))
    val length = ChronoUnit.MINUTES.between(startDate.atTime(startTime), endDate.atTime(endTime)).coerceAtLeast(0)
    val end = date.atTime(time).plusMinutes(length)
    return moved.copy(endDate = end.toLocalDate(), endTime = end.toLocalTime())
}

fun EventForm.problems(): EventProblems {
    val title = title.trim()
    val endBeforeStart = if (allDay) {
        endDate < startDate
    } else {
        endDate.atTime(endTime) < startDate.atTime(startTime)
    }
    val repeats = repeat != RepeatPreset.NONE
    return EventProblems(
        title = when {
            title.isEmpty() -> TitleProblem.Required
            title.length > EVENT_TITLE_MAX -> TitleProblem.TooLong
            else -> null
        },
        endBeforeStart = endBeforeStart,
        untilBeforeStart = repeats && ends == RepeatEnd.UNTIL && until < startDate,
        countInvalid = repeats && ends == RepeatEnd.COUNT && countOf(count) == null,
    )
}

private fun countOf(text: String): Int? = text.trim().takeIf { it.all(Char::isDigit) }?.toIntOrNull()?.takeIf { it in 1..EVENT_COUNT_MAX }

/** The rule [this] repeats by, or null. */
fun EventForm.rule(): RecurrenceRule? {
    val count = if (ends == RepeatEnd.COUNT) countOf(count) else null
    val until = if (ends == RepeatEnd.UNTIL) until.takeIf { it >= startDate } else null
    fun plain(frequency: RecurrenceFrequency, interval: Int = 1, byDay: Set<DayOfWeek> = emptySet()) =
        RecurrenceRule(frequency, interval = interval, byDay = byDay, count = count, until = until)
    return when (repeat) {
        RepeatPreset.NONE -> null
        RepeatPreset.DAILY -> plain(RecurrenceFrequency.DAILY)
        RepeatPreset.WEEKLY, RepeatPreset.BIWEEKLY -> plain(
            RecurrenceFrequency.WEEKLY,
            interval = if (repeat == RepeatPreset.WEEKLY) 1 else 2,
            byDay = weekdays + startDate.dayOfWeek,
        )
        RepeatPreset.MONTHLY -> plain(RecurrenceFrequency.MONTHLY)
        RepeatPreset.YEARLY -> plain(RecurrenceFrequency.YEARLY)
        RepeatPreset.CUSTOM -> custom?.copy(count = count, until = until)
    }
}

/** What [this] means, whatever it keeps for fields that do not apply: two forms that save the same are the same. */
private fun EventForm.meaning() = listOf(
    title.trim(),
    calendarId,
    allDay,
    startDate,
    endDate,
    startTime.takeUnless { allDay },
    endTime.takeUnless { allDay },
    rule()?.format(),
    course?.activityCode,
    location.trim(),
    notes.trim(),
)

fun EventForm.sameAs(other: EventForm): Boolean = meaning() == other.meaning()

/**
 * The row saving [form] over [target] writes, and the scope to write it with. A new event goes into
 * [calendarId] (the form's, or the one just created for it) with a fresh [newId]. Editing one
 * occurrence that has no changed copy yet passes the series with the occurrence's content: the
 * repository then has the series skip that day and keeps the content as a changed occurrence.
 */
fun seriesToSave(
    target: EditTarget,
    form: EventForm,
    accountId: AccountId,
    calendarId: CalendarId,
    newId: () -> String,
    now: Instant,
): Pair<UserEventSeries, SeriesScope> {
    fun UserEventSeries.withContent(rrule: String?) = copy(
        title = form.title.trim(),
        notes = form.notes.trim().ifEmpty { null },
        location = form.location.trim().ifEmpty { null },
        course = form.course,
        startDate = form.startDate,
        endDate = form.endDate,
        allDay = form.allDay,
        startTime = form.startTime.takeUnless { form.allDay },
        endTime = form.endTime.takeUnless { form.allDay },
        rrule = rrule,
    )
    val rrule = form.rule()?.format()
    return when (target) {
        EditTarget.New -> UserEventSeries(
            accountId = accountId,
            id = newId(),
            calendarId = calendarId,
            // The repository gives a new event the uid of its id.
            uid = "",
            title = "",
            startDate = form.startDate,
            endDate = form.endDate,
            allDay = form.allDay,
            startTime = null,
            endTime = null,
            createdAt = now,
            updatedAt = now,
        ).withContent(rrule) to SeriesScope.All
        is EditTarget.Series -> target.row.copy(calendarId = calendarId).withContent(rrule) to SeriesScope.All
        is EditTarget.Occurrence -> {
            val override = target.override
            if (override != null) {
                override.withContent(null) to SeriesScope.All
            } else {
                target.master.withContent(null) to SeriesScope.Only(target.slotDate)
            }
        }
    }
}

/**
 * Where the occurrence a save wrote is now: its first day and its id, for showing it again. A
 * series edited from one of its occurrences shows that one, or the next one when the edit moved it.
 */
fun savedOccurrence(target: EditTarget, saved: UserEventSeries): Pair<LocalDate, CalendarEventId> {
    val seriesId = saved.seriesId
    val slot = saved.recurrenceDate
    if (seriesId != null && slot != null) return saved.startDate to Occurrences.eventId(seriesId, slot)
    val from = (target as? EditTarget.Series)?.slotDate
    val date = if (from != null && from > saved.startDate && saved.rrule != null) {
        RecurrenceExpander.starts(
            startDate = saved.startDate,
            endDate = saved.endDate,
            rule = RecurrenceRule.parse(saved.rrule),
            exDates = saved.exDates,
            rangeStart = from,
            rangeEnd = from.plusDays(366),
        ).firstOrNull { it >= from } ?: saved.startDate
    } else {
        saved.startDate
    }
    return date to Occurrences.eventId(saved.id, date)
}
