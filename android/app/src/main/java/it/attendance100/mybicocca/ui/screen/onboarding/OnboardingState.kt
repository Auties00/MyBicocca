package it.attendance100.mybicocca.ui.screen.onboarding

import it.attendance100.mybicocca.domain.model.account.SignInFailure
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import it.attendance100.mybicocca.domain.model.courseselection.CourseCatalog
import it.attendance100.mybicocca.domain.model.courseselection.CourseElearningSpaces
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelection
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelectionDraft
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.LibraryLoginFeedback
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.LibraryLoginPhase

enum class OnboardingMode {
    FirstLaunch,
    AddAccount,
}

enum class OnboardingStep {
    Welcome,
    Theme,
    Esse3,

    /** The student picks the career the account works in. */
    Career,

    /** The student picks the courses whose lessons go in the calendar, and the split of each. */
    Courses,
    Elearning,

    /** The e-learning spaces of the picked courses, with the ones still to subscribe to. */
    ElearningCourses,
    Mensa,
    Affluences,
    AccountProtection,
    Notifications,
    Complete,
}

/**
 * What Affluences answered when the Library step opened. Asking is the only way to learn whether
 * an address has bookings, and it e-mails the sign-in link to those that do.
 */
enum class AffluencesBookings {
    Unchecked,
    Checking,

    /** The address has bookings and the sign-in link is on its way. */
    LinkSent,

    /** Nothing to link yet: the step only explains how linking will happen later. */
    None,

    /** The check itself failed, so the step offers the usual sign-in. */
    Unknown,
}

enum class ProtectionStage {
    AskLock,
    AskTimeout,
    AskPrivateScreen,
}

enum class ServiceConnectionState {
    Idle,
    Loading,
    AwaitingAction,
    Connected,
    Skipped,
}

/**
 * The Courses step: the courses of [careerId] once [catalog] has loaded, and what the student
 * checked so far. The catalog takes several Esse3 calls, so the step also shows it loading and
 * failing. While it loads, [catalog] may hold the plan alone ([CourseCatalog.outline]): enough to
 * list the courses, not to check them.
 */
data class CoursesStepState(
    val careerId: CareerId? = null,
    val loading: Boolean = false,
    val error: Throwable? = null,
    val catalog: CourseCatalog? = null,
    val draft: CourseSelectionDraft = CourseSelectionDraft(),
) {
    /** The selection to save with the account; null when the courses never loaded. */
    val selection: CourseSelection? get() = catalog?.takeIf { !it.outline }?.let(draft::toSelection)
}

/**
 * The Elearning courses step: the Moodle spaces of the picked courses.
 *
 * @property selection The selection [courses] were found for, so a changed one is looked up again.
 * @property subscribing The spaces being subscribed to right now, by Moodle course id.
 * @property failed The spaces whose last subscription did not go through, by Moodle course id.
 */
data class ElearningCoursesStepState(
    val selection: CourseSelection? = null,
    val loading: Boolean = false,
    val error: Throwable? = null,
    val courses: List<CourseElearningSpaces>? = null,
    val subscribing: Set<Int> = emptySet(),
    val failed: Set<Int> = emptySet(),
) {
    /** The spaces of the student's own split that are still open to subscribe to. */
    val subscribable get() = courses.orEmpty().flatMap { it.spaces }.filter { it.canSubscribeAsOwn }
}

data class AccountProtectionDraft(
    val lockEnabled: Boolean = false,
    val timeoutMinutes: Int = 5,
    val secureScreen: Boolean = false,
)

data class OnboardingUiState(
    val mode: OnboardingMode = OnboardingMode.FirstLaunch,
    val stepIndex: Int = 0,
    val emailInput: String = "",
    val emailError: Boolean = false,
    val esse3Error: SignInFailure? = null,
    val esse3CredentialsRejected: Boolean = false,
    val protection: AccountProtectionDraft = AccountProtectionDraft(),
    val protectionStage: ProtectionStage = ProtectionStage.AskLock,
    val protectionStageForward: Boolean = true,
    val esse3Password: String = "",
    val esse3State: ServiceConnectionState = ServiceConnectionState.Idle,
    /** Verified, still on the Esse3 sheet while the password manager offers to save. */
    val esse3AwaitingSave: Boolean = false,
    /** The careers of the account that signed in to Esse3. */
    val careers: List<Career> = emptyList(),
    val selectedCareerId: CareerId? = null,
    val courses: CoursesStepState = CoursesStepState(),
    val elearningCourses: ElearningCoursesStepState = ElearningCoursesStepState(),
    val elearningState: ServiceConnectionState = ServiceConnectionState.Idle,
    /** The Moodle account the browser signed in as, shown so a wrong one can be changed. */
    val elearningUsername: String? = null,
    val affluencesState: ServiceConnectionState = ServiceConnectionState.Idle,
    val affluencesPhase: LibraryLoginPhase = LibraryLoginPhase.EnterEmail,
    val affluencesFeedback: LibraryLoginFeedback? = null,
    val affluencesEmailInput: String = "",
    val affluencesEditingEmail: Boolean = false,
    /** Non-null when Affluences answered `not_found`: shown as a friendly first-time state, not an error. */
    val affluencesNoBookingsEmail: String? = null,
    val affluencesBookings: AffluencesBookings = AffluencesBookings.Unchecked,
    /** The address [affluencesBookings] is about, which stays put while another one is typed. */
    val affluencesCheckedEmail: String = "",
    val mensaEmailInput: String = "",
    val mensaPassword: String = "",
    val mensaState: ServiceConnectionState = ServiceConnectionState.Idle,
    /** Verified, still on the Mensa sheet while the password manager offers to save. */
    val mensaAwaitingSave: Boolean = false,
    /** Signed in with the temporary password a reset e-mailed: the sheet offers to replace it. */
    val mensaTemporaryPassword: Boolean = false,
    val mensaPasswordChanging: Boolean = false,
    val mensaPasswordChangeFailed: Boolean = false,
    val committing: Boolean = false,
    val completed: Boolean = false,
    val navigatingForward: Boolean = true,
    val error: OnboardingError? = null,
    /** Set once when the flow starts: the step is pointless where the permission is held or absent. */
    val askNotifications: Boolean = true,
) {
    val steps: List<OnboardingStep>
        get() = when (mode) {
            OnboardingMode.FirstLaunch ->
                if (askNotifications) FIRST_LAUNCH_STEPS else FIRST_LAUNCH_STEPS - OnboardingStep.Notifications
            OnboardingMode.AddAccount -> ADD_ACCOUNT_STEPS
        }

    val currentStep: OnboardingStep
        get() = steps[stepIndex.coerceIn(0, steps.lastIndex)]

    val canGoBack: Boolean
        get() = stepIndex > 0 ||
            (currentStep == OnboardingStep.AccountProtection && protectionStage != ProtectionStage.AskLock)

    val normalizedEmail: String
        get() = normalizeEmail(emailInput)

    val isEmailValid: Boolean
        get() = isValidEmail(emailInput)

    val effectiveAffluencesEmail: String
        get() = affluencesEmailInput.ifBlank { normalizedEmail }

    val effectiveMensaEmail: String
        get() = mensaEmailInput.ifBlank { normalizedEmail }

    val trackedStepNumber: Int
        get() = steps.filterNot { it == OnboardingStep.Welcome }.indexOf(currentStep) + 1

    val trackedStepTotal: Int
        get() = steps.count { it != OnboardingStep.Welcome }

    val currentSegmentFill: Float
        get() = if (currentStep == OnboardingStep.AccountProtection) {
            when (protectionStage) {
                ProtectionStage.AskLock -> 1f / 3f
                ProtectionStage.AskTimeout -> 2f / 3f
                ProtectionStage.AskPrivateScreen -> 1f
            }
        } else {
            1f
        }

    /** Some service is already signed in, so leaving the flow would throw that away. */
    val hasSignedIn: Boolean
        get() = listOf(esse3State, elearningState, mensaState, affluencesState)
            .any { it == ServiceConnectionState.Connected }

    val hasInFlightWork: Boolean
        get() = esse3State == ServiceConnectionState.Loading ||
            esse3AwaitingSave ||
            elearningState == ServiceConnectionState.Loading ||
            affluencesState == ServiceConnectionState.Loading ||
            mensaState == ServiceConnectionState.Loading ||
            mensaAwaitingSave ||
            mensaPasswordChanging ||
            committing

    companion object {
        const val CAMPUS_DOMAIN = "campus.unimib.it"

        val FIRST_LAUNCH_STEPS = listOf(
            OnboardingStep.Welcome,
            OnboardingStep.Theme,
            OnboardingStep.Esse3,
            OnboardingStep.Career,
            OnboardingStep.Courses,
            OnboardingStep.Elearning,
            OnboardingStep.ElearningCourses,
            OnboardingStep.Mensa,
            OnboardingStep.Affluences,
            OnboardingStep.AccountProtection,
            OnboardingStep.Notifications,
            OnboardingStep.Complete,
        )

        val ADD_ACCOUNT_STEPS = listOf(
            OnboardingStep.Esse3,
            OnboardingStep.Career,
            OnboardingStep.Courses,
            OnboardingStep.Elearning,
            OnboardingStep.ElearningCourses,
            OnboardingStep.Mensa,
            OnboardingStep.Affluences,
        )

        /**
         * The career a sign-in starts on: the active one with the latest enrolment year. An account
         * with no active career starts on its latest one, so the step always has a selection.
         */
        fun preselectedCareer(careers: List<Career>): CareerId? {
            val pool = careers.filter { it.status == CareerStatus.ACTIVE }.ifEmpty { careers }
            return pool.maxWithOrNull(compareBy({ it.academicYearEnrollmentId }, { it.academicYear }))?.id
        }

        fun normalizeEmail(raw: String): String {
            val trimmed = raw.trim().lowercase()
            if (trimmed.isEmpty()) return ""
            return if ('@' in trimmed) trimmed else "$trimmed@$CAMPUS_DOMAIN"
        }

        /**
         * Whether two sign-ins are the same university account. Only the part before the @ is
         * compared, since one account can appear under more than one university domain.
         */
        fun isSameAccount(a: String, b: String): Boolean {
            val left = normalizeEmail(a).substringBefore('@')
            return left.isNotEmpty() && left == normalizeEmail(b).substringBefore('@')
        }

        fun isValidEmail(raw: String): Boolean {
            val trimmed = raw.trim()
            if (trimmed.isEmpty() || trimmed.any(Char::isWhitespace)) return false
            if ('@' !in trimmed) return true
            val at = trimmed.indexOf('@')
            if (at <= 0 || at != trimmed.lastIndexOf('@')) return false
            val domain = trimmed.substring(at + 1)
            val dot = domain.indexOf('.')
            return dot > 0 && dot < domain.lastIndex
        }
    }
}
