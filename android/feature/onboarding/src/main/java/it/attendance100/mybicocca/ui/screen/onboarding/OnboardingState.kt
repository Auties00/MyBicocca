package it.attendance100.mybicocca.ui.screen.onboarding

import it.attendance100.mybicocca.domain.model.account.SignInFailure
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppLoginError
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.inDisplayOrder
import it.attendance100.mybicocca.domain.model.career.isOpen
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarDefinition
import it.attendance100.mybicocca.domain.repository.OfferedProgramme
import it.attendance100.mybicocca.domain.model.courseselection.CourseCatalog
import it.attendance100.mybicocca.domain.model.courseselection.CourseElearningSpaces
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelection
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelectionDraft
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport.CalendarImportState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.LibraryLoginFeedback
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.LibraryLoginPhase

enum class OnboardingMode {
    FirstLaunch,
    AddAccount,
}

enum class OnboardingStep {
    Welcome,
    Language,
    Theme,
    Esse3,

    /**
     * The student ticks the careers to follow: each gets its courses and its calendars shown. Left
     * out for an account with one career.
     */
    Career,

    /**
     * The student picks, for each followed career, the courses whose lessons go in the calendar,
     * and the split of each.
     */
    Courses,
    Elearning,

    /** The e-learning spaces of the courses picked in every followed career, with the ones still to subscribe to. */
    ElearningCourses,

    /** Optional: calendars friends shared, opened from a link or a QR code. */
    SharedCalendars,
    Mensa,
    Affluences,
    CoffeecApp,

    /** NFC tag emulation setup: only in the flow once the CoffeecApp sign-in succeeded. */
    CoffeecAppNfc,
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
 * The Elearning courses step: the Moodle spaces of the courses picked in every followed career.
 *
 * @property selections The selection of each career [courses] were found for, so a changed one is
 *   looked up again.
 * @property subscribing The spaces being subscribed to right now, by Moodle course id.
 * @property failed The spaces whose last subscription did not go through, by Moodle course id.
 */
data class ElearningCoursesStepState(
    val selections: Map<CareerId, CourseSelection>? = null,
    val loading: Boolean = false,
    val error: Throwable? = null,
    val courses: List<CourseElearningSpaces>? = null,
    val subscribing: Set<Int> = emptySet(),
    val failed: Set<Int> = emptySet(),
) {
    /** The spaces of the student's own split that are still open to subscribe to. */
    val subscribable get() = courses.orEmpty().flatMap { it.spaces }.filter { it.canSubscribeAsOwn }
}

/**
 * A shared calendar from a friend, waiting to be added with the account.
 *
 * @property programme What the public offer says of its programme, when it could be read.
 */
data class StagedSharedCalendar(
    val definition: ExternalCalendarDefinition,
    val programme: OfferedProgramme?,
)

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
    /** The careers the student follows: each gets its courses and its calendars shown. */
    val followedCareerIds: Set<CareerId> = emptySet(),
    /** The Courses step of each followed career read so far. */
    val courses: Map<CareerId, CoursesStepState> = emptyMap(),
    /** The career whose courses the Courses step shows. */
    val coursesCareerId: CareerId? = null,
    val elearningCourses: ElearningCoursesStepState = ElearningCoursesStepState(),
    /** The shared calendars from friends that will be added with the account. */
    val sharedCalendars: List<StagedSharedCalendar> = emptyList(),
    /** The preview of a shared calendar link just scanned or pasted. */
    val sharedCalendarPreview: CalendarImportState? = null,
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
    val coffeecAppPhone: String = "",
    /** The country whose code a national number gets; null until the form picks the device's. */
    val coffeecAppRegion: String? = null,
    val coffeecAppPassword: String = "",
    val coffeecAppState: ServiceConnectionState = ServiceConnectionState.Idle,
    /** Shown inline on the CoffeecApp sheet, which keeps its form for a retry. */
    val coffeecAppLoginError: CoffeecAppLoginError? = null,
    /** Verified, still on the CoffeecApp sheet while the password manager offers to save. */
    val coffeecAppAwaitingSave: Boolean = false,
    val committing: Boolean = false,
    val completed: Boolean = false,
    val navigatingForward: Boolean = true,
    val error: OnboardingError? = null,
    /** Set once when the flow starts: the step is pointless where the permission is held or absent. */
    val askNotifications: Boolean = true,
    /** Set once when the flow starts: false on a device that can never emulate the CoffeecApp tag. */
    val offerTagEmulation: Boolean = true,
) {
    val steps: List<OnboardingStep>
        get() {
            val all = when (mode) {
                OnboardingMode.FirstLaunch ->
                    if (askNotifications) FIRST_LAUNCH_STEPS else FIRST_LAUNCH_STEPS - OnboardingStep.Notifications
                OnboardingMode.AddAccount -> ADD_ACCOUNT_STEPS
            }
            // With one career there is nothing to choose; the step is known to be pointless only
            // once Esse3 has listed the careers.
            val withCareer = if (careers.size == 1) all - OnboardingStep.Career else all
            // Emulating the tag needs a CoffeecApp account, so its setup only follows a sign-in.
            val tagSetup = offerTagEmulation && coffeecAppState == ServiceConnectionState.Connected
            return if (tagSetup) withCareer else withCareer - OnboardingStep.CoffeecAppNfc
        }

    /** The careers the student follows, in the order career controls list them. */
    val followedCareers: List<Career>
        get() = careers.inDisplayOrder().filter { it.id in followedCareerIds }

    /** The Courses step of the career it shows. */
    val coursesInView: CoursesStepState
        get() = coursesCareerId?.let { courses[it] ?: CoursesStepState(careerId = it) } ?: CoursesStepState()

    /** The selection of each followed career whose courses were read. */
    val selections: Map<CareerId, CourseSelection>
        get() = followedCareers.mapNotNull { career -> courses[career.id]?.selection?.let { career.id to it } }.toMap()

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
        get() = listOf(esse3State, elearningState, mensaState, affluencesState, coffeecAppState)
            .any { it == ServiceConnectionState.Connected }

    val hasInFlightWork: Boolean
        get() = esse3State == ServiceConnectionState.Loading ||
            esse3AwaitingSave ||
            elearningState == ServiceConnectionState.Loading ||
            affluencesState == ServiceConnectionState.Loading ||
            mensaState == ServiceConnectionState.Loading ||
            mensaAwaitingSave ||
            mensaPasswordChanging ||
            coffeecAppState == ServiceConnectionState.Loading ||
            coffeecAppAwaitingSave ||
            committing

    companion object {
        const val CAMPUS_DOMAIN = "campus.unimib.it"

        val FIRST_LAUNCH_STEPS = listOf(
            OnboardingStep.Welcome,
            OnboardingStep.Language,
            OnboardingStep.Theme,
            OnboardingStep.Esse3,
            OnboardingStep.Career,
            OnboardingStep.Courses,
            OnboardingStep.Elearning,
            OnboardingStep.ElearningCourses,
            OnboardingStep.SharedCalendars,
            OnboardingStep.Mensa,
            OnboardingStep.Affluences,
            OnboardingStep.CoffeecApp,
            OnboardingStep.CoffeecAppNfc,
            OnboardingStep.AccountProtection,
            OnboardingStep.Notifications,
            OnboardingStep.Complete,
        )

        /** The first launch without the device-wide steps, which were answered then. */
        val ADD_ACCOUNT_STEPS = listOf(
            OnboardingStep.Welcome,
            OnboardingStep.Esse3,
            OnboardingStep.Career,
            OnboardingStep.Courses,
            OnboardingStep.Elearning,
            OnboardingStep.ElearningCourses,
            OnboardingStep.SharedCalendars,
            OnboardingStep.Mensa,
            OnboardingStep.Affluences,
            OnboardingStep.CoffeecApp,
            OnboardingStep.CoffeecAppNfc,
            OnboardingStep.Complete,
        )

        /**
         * The careers a sign-in starts following: the open ones. An account with no open career
         * starts on its latest one, so the Courses step always has a career.
         */
        fun defaultFollowed(careers: List<Career>): Set<CareerId> =
            careers.filter { it.status.isOpen }.map { it.id }.toSet()
                .ifEmpty { setOfNotNull(careers.inDisplayOrder().firstOrNull()?.id) }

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
