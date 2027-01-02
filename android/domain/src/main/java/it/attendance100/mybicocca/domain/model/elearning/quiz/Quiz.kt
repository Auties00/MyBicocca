package it.attendance100.mybicocca.domain.model.elearning.quiz

import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import java.time.Duration
import java.time.Instant

/**
 * A quiz of an e-learning course, as listed by Moodle's mod_quiz_get_quizzes_by_courses web
 * service. At this university quizzes are typically unlimited-attempt self-assessments with no
 * deadlines, so resuming or starting an attempt is the student's primary action. Listed among
 * the course detail's activities and shown in full in the quiz detail sheet.
 *
 * @property id Moodle quiz instance id.
 * @property courseId Course the quiz belongs to.
 * @property cmId Course-module id of the activity, when known; used for deep links.
 * @property name Quiz title as set by the teacher.
 * @property intro Description HTML, when set.
 * @property timeOpen When the quiz opens for attempts; null when always open.
 * @property timeClose When the quiz stops accepting attempts; null when it never closes.
 * @property timeLimitSeconds Per-attempt time limit; null when untimed.
 * @property overdueHandling What becomes of an attempt still open at its end; null when it isn't known.
 * @property gracePeriodSeconds Extra time to submit after the end; null when the quiz gives none or it isn't known.
 * @property maxAttempts Maximum number of attempts, when limited.
 * @property passGrade Grade needed to pass, when known.
 * @property sumGrades Total of the question marks available, when reported.
 * @property maxGrade Maximum grade of the quiz on its displayed scale (Moodle rescales the
 * question marks onto this ceiling); the denominator results render against.
 * @property preferredBehaviour Raw Moodle question-behaviour key (e.g. deferredfeedback).
 * @property reviewBeforeBitmask Raw Moodle review-options bitmask in force before the quiz
 * closes, when known.
 * @property reviewAfterBitmask Raw Moodle review-options bitmask in force after the quiz
 * closes, when known.
 */
data class Quiz(
    val id: QuizId,
    val courseId: CourseId,
    val cmId: Int?,
    val name: String,
    val intro: String?,
    val timeOpen: Instant?,
    val timeClose: Instant?,
    val timeLimitSeconds: Long?,
    val overdueHandling: OverdueHandling?,
    val gracePeriodSeconds: Long?,
    val maxAttempts: Int?,
    val passGrade: Double?,
    val sumGrades: Double?,
    val maxGrade: Double?,
    val preferredBehaviour: String?,
    val reviewBeforeBitmask: Int?,
    val reviewAfterBitmask: Int?,
)

/** When the time for [attempt] is up, by the platform or else the quiz's own settings; null without an end. */
fun Quiz.endOf(attempt: QuizAttempt): Instant? {
    attempt.endsAt?.let { return it }
    val limit = timeLimitSeconds?.takeIf { it > 0 }
    return listOfNotNull(limit?.let { attempt.timeStart?.plusSeconds(it) }, timeClose).minOrNull()
}

/** Until when [attempt], whose time is up, can be submitted; null when that isn't known. */
fun Quiz.submitBy(attempt: QuizAttempt): Instant? = gracePeriodSeconds?.let { endOf(attempt)?.plusSeconds(it) }

/** Whether the platform submits an attempt by itself at its end; false also when that isn't known. */
val Quiz.submitsByItself: Boolean get() = overdueHandling == OverdueHandling.AutoSubmit

/** Whether [left] is counted down: like on the site, until a mere closing date only in its last hour. */
fun Quiz?.countsDown(left: Duration): Boolean = (this?.timeLimitSeconds ?: 0) > 0 || left.toHours() < 1

/** How long an attempt begun at [now] lasts: the quiz closes also on one that has time left. Null when nothing is counted down. */
fun Quiz.timeToAnswer(now: Instant): Duration? {
    val end = listOfNotNull(timeLimitSeconds?.takeIf { it > 0 }?.let(now::plusSeconds), timeClose).minOrNull() ?: return null
    return Duration.between(now, end).coerceAtLeast(Duration.ZERO).takeIf(::countsDown)
}
