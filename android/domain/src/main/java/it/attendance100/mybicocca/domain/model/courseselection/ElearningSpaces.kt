package it.attendance100.mybicocca.domain.model.courseselection

import it.attendance100.mybicocca.domain.model.account.VerifiedElearningSession
import it.attendance100.mybicocca.domain.model.account.VerifiedEsse3Session

/** Whose course data is read. */
sealed interface CourseSession {
    /** The account the app is signed in to. */
    data object Active : CourseSession

    /**
     * A sign-in that onboarding has verified and not saved yet. [elearning] is null until the
     * e-learning step is done.
     */
    class Staged(
        val esse3: VerifiedEsse3Session,
        val elearning: VerifiedElearningSession? = null,
    ) : CourseSession
}

/** Where the student stands with a Moodle space. */
enum class ElearningEnrolment {
    Enrolled,

    /** Not enrolled, and the space lets students enrol themselves. */
    Open,

    /** Not enrolled, and the space does not take self enrolments: past editions are manual. */
    Closed,
}

/**
 * One Moodle space of a selected course.
 *
 * @property shortName Moodle's short name, which is also its id number.
 * @property studentsOwn A stream space that is the stream the student chose.
 * @property host A space of the course hosting a shared course: the one with the material.
 * @property enrolInstanceId The self enrolment method to enrol through, when [enrolment] is open.
 * @property url The space's page, opened in the browser when the app cannot enrol.
 */
data class ElearningSpace(
    val courseId: Int,
    val shortName: String,
    val name: String,
    val role: MoodleSpaceRole,
    val unitCode: String? = null,
    val variant: String? = null,
    val studentsOwn: Boolean = false,
    val host: Boolean = false,
    val enrolment: ElearningEnrolment,
    val enrolInstanceId: Int? = null,
    val url: String,
) {
    /** One of the spaces of the student's own split: the base, a module, their stream, the host's. */
    val belongsToStudent: Boolean get() = role != MoodleSpaceRole.Variant || studentsOwn

    /** A space the student belongs in and can still enrol in. */
    val canSubscribeAsOwn: Boolean get() = belongsToStudent && enrolment == ElearningEnrolment.Open
}

/** The Moodle spaces of one selected course; [spaces] is empty when the course has none. */
data class CourseElearningSpaces(
    val activityCode: String,
    val name: String,
    val spaces: List<ElearningSpace>,
    val courseYear: Int = 0,
    val academicYear: Int = 0,
)

/** One edition of one course: what the cached partitions are kept by. */
data class CourseEditionKey(
    val activityCode: String,
    val academicYear: Int,
)
