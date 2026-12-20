package it.attendance100.mybicocca.ui.screen.registry.state

import it.attendance100.mybicocca.domain.model.exam.BookedExam
import it.attendance100.mybicocca.domain.model.exam.ExamCall
import it.attendance100.mybicocca.domain.model.exam.ExamGrade
import it.attendance100.mybicocca.domain.model.exam.ExamResult
import it.attendance100.mybicocca.domain.model.exam.requiresStudentDecision
import it.attendance100.mybicocca.domain.model.tax.TaxInvoice
import it.attendance100.mybicocca.domain.model.tax.TaxStatus
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli.ext.italianTitleCase
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.LocalTime
import java.time.temporal.ChronoUnit
import java.util.EnumMap

/**
 * The four deadline streams, declared in the order same-day entries are listed on the
 * timeline (matching Web's `DEADLINE_SOURCES`).
 */
enum class DeadlineKind { RESULT, TAX, EXAM, BOOKING }

/**
 * Visual urgency of a deadline:
 * - [Overdue]: already past, due today, or an expired tuition invoice (`scheme.error`).
 * - [Urgent]: due within the next 7 days (`scheme.primary`).
 * - [Upcoming]: more than 7 days away (`scheme.onSurfaceVariant`).
 */
enum class DeadlineUrgency { Overdue, Urgent, Upcoming }

/** Chronological buckets used to group the timeline on Monday–Sunday week boundaries. */
enum class DeadlineSectionId { OVERDUE, THIS_WEEK, NEXT_WEEK, LATER }

/** One non-empty time-window section on the deadlines timeline. */
data class DeadlineSection(
    val id: DeadlineSectionId,
    val items: List<RegistryDeadline>,
)

/** Structured supporting detail formatted in the UI using localized resources. */
sealed interface DeadlineDetail {
    data class ExamResultDecision(val grade: ExamGrade) : DeadlineDetail
    data class TaxPayment(val amount: Double) : DeadlineDetail
    data class BookedExamShift(val time: LocalTime?, val room: String?) : DeadlineDetail
    data object BookingClosing : DeadlineDetail
}

/**
 * One entry on the scadenzario timeline. [kind] drives the localized kicker and filter chip,
 * [title] is the formatted headline (null when Esse3 omits it, falling back to a localized
 * kind label in the UI), [detail] carries structured supporting data for localized display,
 * and [onClick] routes to the owning sub-screen.
 */
data class RegistryDeadline(
    val date: LocalDate,
    val kind: DeadlineKind,
    val title: String?,
    val detail: DeadlineDetail?,
    val urgency: DeadlineUrgency,
    val onClick: () -> Unit,
    /**
     * True when the date is a cutoff to act by ("Entro N giorni" / "Due in N days"); false
     * when it is an event that takes place on that day ("Tra N giorni" / "In N days").
     */
    val byDeadline: Boolean = false,
    /** True when the underlying item is explicitly marked expired (e.g. [TaxStatus.EXPIRED]). */
    val expired: Boolean = false,
    /** The short name of the career the entry belongs to, when the student has two or more open. */
    val tag: String? = null,
)

/** Chronological ordering with same-day tie-breaking by [DeadlineKind] priority. */
val DEADLINE_ORDER: Comparator<RegistryDeadline> =
    compareBy<RegistryDeadline> { it.date }.thenBy { it.kind.ordinal }

/** Anything due within this many days (or overdue) counts as urgent for the banner summary. */
private const val URGENT_DAYS = 7L

/** How far ahead the timeline looks ("prossimi 30 giorni" in the header copy). */
private const val LOOK_AHEAD_DAYS = 30L

/**
 * Overdue items up to this many days back still surface, so a missed acceptance or
 * payment doesn't silently vanish from the timeline.
 */
private const val LOOK_BACK_DAYS = 7L

/** True for items that feed the Scadenze banner's urgent count (overdue/today and within 7 days). */
fun RegistryDeadline.isUrgent(): Boolean =
    urgency == DeadlineUrgency.Overdue || urgency == DeadlineUrgency.Urgent

/**
 * Groups [deadlines] into Monday–Sunday time-window sections (`Overdue`, `This week`,
 * `Next week`, `Later`), omitting empty sections while preserving item order within each.
 */
fun groupDeadlineSections(
    deadlines: List<RegistryDeadline>,
    today: LocalDate,
): List<DeadlineSection> {
    if (deadlines.isEmpty()) return emptyList()
    val daysToSunday = (DayOfWeek.SUNDAY.value - today.dayOfWeek.value).toLong()
    val buckets = EnumMap<DeadlineSectionId, MutableList<RegistryDeadline>>(DeadlineSectionId::class.java)
    for (item in deadlines) {
        val days = ChronoUnit.DAYS.between(today, item.date)
        val section = when {
            days < 0L || item.expired -> DeadlineSectionId.OVERDUE
            days <= daysToSunday -> DeadlineSectionId.THIS_WEEK
            days <= daysToSunday + 7L -> DeadlineSectionId.NEXT_WEEK
            else -> DeadlineSectionId.LATER
        }
        buckets.getOrPut(section) { mutableListOf() }.add(item)
    }
    return DeadlineSectionId.entries.mapNotNull { id ->
        buckets[id]?.takeIf { it.isNotEmpty() }?.let { DeadlineSection(id, it) }
    }
}

/**
 * Collapses the four feature streams into a single chronological deadline spine, clamped
 * to the look-back/look-ahead window and sorted by [DEADLINE_ORDER]. [today] is injected so
 * the computation stays pure and testable; the callbacks route each entry to its owning
 * sub-screen. The sources, in same-day priority order:
 * - exam outcomes still awaiting the student's accept/reject decision — the most
 *   time-critical entries;
 * - outstanding tuition instalments, where an expired instalment is always overdue
 *   regardless of the date window;
 * - upcoming booked-exam sittings — the bookings feed also carries the full past
 *   register, and a sat appello is not a deadline;
 * - booking windows about to close, excluding activities the student has already booked
 *   (other calls of an already-booked exam are fallbacks, not actionable deadlines),
 *   collapsed to one entry per activity keeping the soonest closing date, and restricted
 *   to activities in the student's piano di studi when [studyPlanCodes] is known.
 */
fun buildRegistryDeadlines(
    today: LocalDate,
    examResults: List<ExamResult>,
    invoices: List<TaxInvoice>,
    bookings: List<BookedExam>,
    examCalls: List<ExamCall>,
    onOpenExamResults: () -> Unit,
    onOpenTaxes: () -> Unit,
    onOpenBookedExams: () -> Unit,
    studyPlanCodes: Set<String>? = null,
    tag: String? = null,
): List<RegistryDeadline> {
    val deadlines = mutableListOf<RegistryDeadline>()

    examResults.asSequence()
        .filter { it.requiresStudentDecision(today) }
        .forEach { result ->
            val due = result.acknowledgmentDeadline ?: return@forEach
            deadlines += RegistryDeadline(
                date = due,
                kind = DeadlineKind.RESULT,
                title = formatCourseTitle(result.activityDescription),
                detail = DeadlineDetail.ExamResultDecision(result.grade),
                urgency = urgencyFor(today, due),
                onClick = onOpenExamResults,
                byDeadline = true,
                tag = tag,
            )
        }

    invoices.asSequence()
        .filter { it.status == TaxStatus.PENDING || it.status == TaxStatus.EXPIRED }
        .forEach { invoice ->
            val due = invoice.expiration ?: return@forEach
            val expired = invoice.status == TaxStatus.EXPIRED
            deadlines += RegistryDeadline(
                date = due,
                kind = DeadlineKind.TAX,
                title = invoice.title.trim().takeIf { it.isNotEmpty() },
                detail = DeadlineDetail.TaxPayment(invoice.amount),
                urgency = urgencyFor(today, due, expired = expired),
                onClick = onOpenTaxes,
                byDeadline = true,
                expired = expired,
                tag = tag,
            )
        }

    val upcomingBookings = bookings.asSequence()
        .mapNotNull { booking -> booking.examDateTime?.toLocalDate()?.let { it to booking } }
        .filter { (date, _) -> !date.isBefore(today) }
        .toList()
    val bookedActivities = upcomingBookings.mapTo(HashSet()) { (_, booking) -> booking.key.activityId }

    upcomingBookings.forEach { (date, booking) ->
        val time = booking.examDateTime?.toLocalTime()
            ?.takeIf { it.hour != 0 || it.minute != 0 }
        val room = booking.classroomDescription?.trim()?.takeIf { it.isNotEmpty() }
        deadlines += RegistryDeadline(
            date = date,
            kind = DeadlineKind.EXAM,
            title = formatCourseTitle(booking.activityDescription)
                ?: formatCourseTitle(booking.examCallDescription),
            detail = if (time != null || room != null) {
                DeadlineDetail.BookedExamShift(time = time, room = room)
            } else {
                null
            },
            urgency = urgencyFor(today, date),
            onClick = onOpenBookedExams,
            byDeadline = false,
            tag = tag,
        )
    }

    examCalls.asSequence()
        .filter { it.isInStudyPlan(studyPlanCodes) && it.key.activityId !in bookedActivities }
        .mapNotNull { call -> call.enrollmentWindow.closesAt?.let { it to call } }
        .filter { (closes, _) -> !closes.isBefore(today) }
        .groupBy { (_, call) ->
            call.activityDescription?.trim()?.takeIf { it.isNotEmpty() }
                ?: call.activityCode?.trim()?.takeIf { it.isNotEmpty() }
                ?: ""
        }
        .forEach { (_, group) ->
            val (closes, call) = group.minByOrNull { it.first } ?: return@forEach
            deadlines += RegistryDeadline(
                date = closes,
                kind = DeadlineKind.BOOKING,
                title = formatCourseTitle(call.activityDescription)
                    ?: formatCourseTitle(call.callDescription),
                detail = DeadlineDetail.BookingClosing,
                urgency = urgencyFor(today, closes),
                onClick = onOpenBookedExams,
                byDeadline = true,
                tag = tag,
            )
        }

    val from = today.minusDays(LOOK_BACK_DAYS)
    val to = today.plusDays(LOOK_AHEAD_DAYS)
    return deadlines
        .filter { !it.date.isBefore(from) && !it.date.isAfter(to) }
        .sortedWith(DEADLINE_ORDER)
}

/**
 * Formats an ALL-CAPS Esse3 course name into readable Italian title case while preserving
 * names that already carry intentional mixed casing.
 */
internal fun formatCourseTitle(raw: String?): String? {
    val trimmed = raw?.trim()?.takeIf { it.isNotEmpty() } ?: return null
    return if (trimmed.any { it.isLowerCase() }) trimmed else italianTitleCase(trimmed)
}

/**
 * Whether the call's activity belongs to the student's piano di studi. Fail-open: with no
 * plan available ([planCodes] null or empty) or no activity code on the call there is
 * nothing to check against, so the call stays visible rather than silently vanishing.
 */
private fun ExamCall.isInStudyPlan(planCodes: Set<String>?): Boolean {
    if (planCodes.isNullOrEmpty()) return true
    val code = activityCode?.trim()?.uppercase()?.takeIf { it.isNotEmpty() } ?: return true
    return code in planCodes
}

private fun urgencyFor(
    today: LocalDate,
    date: LocalDate,
    expired: Boolean = false,
): DeadlineUrgency {
    val days = ChronoUnit.DAYS.between(today, date)
    return when {
        expired || days <= 0L -> DeadlineUrgency.Overdue
        days <= URGENT_DAYS -> DeadlineUrgency.Urgent
        else -> DeadlineUrgency.Upcoming
    }
}
