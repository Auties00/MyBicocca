package it.attendance100.mybicocca.data.notification

import android.content.Context
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.notification.GroupKey
import it.attendance100.mybicocca.core.notification.NotificationChannelId
import it.attendance100.mybicocca.core.notification.NotificationId
import it.attendance100.mybicocca.core.notification.NotificationRoute
import it.attendance100.mybicocca.core.notification.NotificationSpec
import it.attendance100.mybicocca.domain.model.exam.ExamCall
import it.attendance100.mybicocca.domain.model.exam.ExamResult
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.tax.TaxInvoice
import java.time.LocalDate

/** Notification copy for new university data, kept grade-free on the lock screen. */
internal object AcademicPaymentNotifications {

    fun examResults(context: Context, results: List<ExamResult>): List<NotificationSpec> =
        results.map { result ->
            val name = result.activityDescription.orEmpty().ifBlank { context.getString(R.string.notification_exam_unknown_course) }
            NotificationSpec(
                channel = NotificationChannelId.EXAM_RESULTS,
                id = NotificationId.Entity("exam-result", result.applicationListId?.toString() ?: result.publicationId.toString()),
                title = context.getString(R.string.notification_exam_result_title),
                text = context.getString(R.string.notification_exam_result_text, name),
                route = NotificationRoute.ExamResults,
                group = GroupKey("exam-results"),
            )
        }

    fun registrationWindows(context: Context, calls: List<ExamCall>): List<NotificationSpec> =
        calls.map { call ->
            val name = call.activityDescription.orEmpty().ifBlank { context.getString(R.string.notification_exam_unknown_course) }
            NotificationSpec(
                channel = NotificationChannelId.EXAM_REGISTRATION,
                id = NotificationId.Entity("exam-registration", "${call.key.courseOfStudyId}:${call.key.activityId}:${call.key.callId}"),
                title = context.getString(R.string.notification_exam_registration_title),
                text = context.getString(R.string.notification_exam_registration_text, name),
                route = NotificationRoute.ExamRegistration,
                group = GroupKey("exam-registration"),
            )
        }

    fun examRegistrationDeadline(context: Context, call: ExamCall, offsetMinutes: Int): NotificationSpec =
        NotificationSpec(
            channel = NotificationChannelId.EXAM_REGISTRATION,
            id = NotificationId.Entity(
                "exam-registration-deadline",
                "${call.key.courseOfStudyId}:${call.key.activityId}:${call.key.callId}:${call.enrollmentWindow.closesAt}:$offsetMinutes",
            ),
            title = context.getString(
                if (offsetMinutes == 0) R.string.notification_exam_registration_due_today_title
                else R.string.notification_exam_registration_due_soon_title,
            ),
            text = reminderBody(
                context,
                call.activityDescription.orEmpty().ifBlank { context.getString(R.string.notification_exam_unknown_course) },
                call.enrollmentWindow.closesAt.toString(),
                offsetMinutes,
            ),
            route = NotificationRoute.ExamRegistration,
        )

    fun examResultDeadline(context: Context, result: ExamResult, offsetMinutes: Int): NotificationSpec =
        NotificationSpec(
            channel = NotificationChannelId.EXAM_RESULTS,
            id = NotificationId.Entity(
                "exam-result-deadline",
                "${result.applicationListId ?: result.publicationId}:${result.acknowledgmentDeadline}:$offsetMinutes",
            ),
            title = context.getString(
                if (offsetMinutes == 0) R.string.notification_exam_result_due_today_title
                else R.string.notification_exam_result_due_soon_title,
            ),
            text = reminderBody(
                context,
                result.activityDescription.orEmpty().ifBlank { context.getString(R.string.notification_exam_unknown_course) },
                result.acknowledgmentDeadline.toString(),
                offsetMinutes,
            ),
            route = NotificationRoute.ExamResults,
        )

    fun bookedExamReminder(context: Context, event: CalendarEvent.Exam, offsetMinutes: Int): NotificationSpec =
        NotificationSpec(
            channel = NotificationChannelId.EXAM_CALENDAR,
            id = NotificationId.Entity("exam-calendar-reminder", "${event.id.value}:$offsetMinutes"),
            title = context.getString(R.string.notification_exam_calendar_reminder_title),
            text = reminderBody(context, event.title, event.date.toString(), offsetMinutes),
            route = NotificationRoute.Calendar,
        )

    fun newInvoices(context: Context, invoices: List<TaxInvoice>): List<NotificationSpec> =
        invoices.map { invoice ->
            NotificationSpec(
                channel = NotificationChannelId.PAYMENT_DEADLINES,
                id = NotificationId.Entity("invoice", invoice.id.value.toString()),
                title = context.getString(R.string.notification_payment_title),
                text = context.getString(R.string.notification_payment_text, invoice.title),
                route = NotificationRoute.Taxes,
                group = GroupKey("payments"),
            )
        }

    fun paymentDeadline(context: Context, invoice: TaxInvoice, dueDate: LocalDate, offsetMinutes: Int): NotificationSpec =
        NotificationSpec(
            channel = NotificationChannelId.PAYMENT_DEADLINES,
            id = NotificationId.Entity("payment-deadline", "${invoice.id.value}:$dueDate:$offsetMinutes"),
            title = context.getString(
                if (offsetMinutes == 0) R.string.notification_payment_deadline_today_title
                else R.string.notification_payment_deadline_soon_title,
            ),
            text = reminderBody(context, invoice.title, dueDate.toString(), offsetMinutes),
            route = NotificationRoute.Taxes,
            group = GroupKey("payments"),
        )

    fun timetableChange(context: Context, event: CalendarEvent): NotificationSpec =
        NotificationSpec(
            channel = NotificationChannelId.TIMETABLE_CHANGES,
            id = NotificationId.Entity("timetable-change", event.id.value),
            title = context.getString(R.string.notification_timetable_title),
            text = context.getString(
                if (event.status == it.attendance100.mybicocca.domain.model.calendar.EventStatus.CANCELLED)
                    R.string.notification_timetable_cancelled else R.string.notification_timetable_changed,
                event.title,
            ),
            route = NotificationRoute.Calendar,
        )

    fun lectureReminder(context: Context, eventId: String, title: String): NotificationSpec =
        NotificationSpec(
            channel = NotificationChannelId.LECTURE_REMINDERS,
            id = NotificationId.Entity("lecture-reminder", eventId),
            title = context.getString(R.string.notification_lecture_title),
            text = context.getString(R.string.notification_lecture_text, title),
            route = NotificationRoute.Calendar,
        )

    private fun reminderBody(context: Context, title: String, date: String, minutes: Int): String =
        if (minutes == 0) context.getString(R.string.notification_reminder_due_text, title, date)
        else context.getString(R.string.notification_reminder_deadline_text, title, date, formatReminderOffset(context, minutes))

    private fun formatReminderOffset(context: Context, minutes: Int): String = when {
        minutes == 0 -> context.getString(R.string.notification_reminder_due_day)
        minutes % 10080 == 0 -> context.resources.getQuantityString(R.plurals.notification_reminder_weeks_before, minutes / 10080, minutes / 10080)
        minutes % 1440 == 0 -> context.resources.getQuantityString(R.plurals.notification_reminder_days_before, minutes / 1440, minutes / 1440)
        minutes % 60 == 0 -> context.resources.getQuantityString(R.plurals.notification_reminder_hours_before, minutes / 60, minutes / 60)
        else -> context.resources.getQuantityString(R.plurals.notification_reminder_minutes_before, minutes, minutes)
    }
}
