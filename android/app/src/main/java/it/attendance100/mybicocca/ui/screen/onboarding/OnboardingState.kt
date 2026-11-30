package it.attendance100.mybicocca.ui.screen.onboarding

enum class OnboardingMode {
    FirstLaunch,
    AddAccount,
}

enum class OnboardingStep {
    Welcome,
    AccountSetup,
    Esse3,
    Elearning,
    Affluences,
    Mensa,
    OptionalServices,
    Complete,
}

enum class ServiceConnectionState {
    Idle,
    Loading,
    AwaitingAction,
    Connected,
    Skipped,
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
    val protection: AccountProtectionDraft = AccountProtectionDraft(),
    val esse3Password: String = "",
    val esse3State: ServiceConnectionState = ServiceConnectionState.Idle,
    val elearningState: ServiceConnectionState = ServiceConnectionState.Idle,
    val affluencesState: ServiceConnectionState = ServiceConnectionState.Idle,
    val mensaEmailInput: String = "",
    val mensaPassword: String = "",
    val mensaState: ServiceConnectionState = ServiceConnectionState.Idle,
    val navigatingForward: Boolean = true,
) {
    val steps: List<OnboardingStep>
        get() = when (mode) {
            OnboardingMode.FirstLaunch -> FIRST_LAUNCH_STEPS
            OnboardingMode.AddAccount -> ADD_ACCOUNT_STEPS
        }

    val currentStep: OnboardingStep
        get() = steps[stepIndex.coerceIn(0, steps.lastIndex)]

    val canGoBack: Boolean
        get() = stepIndex > 0

    val normalizedEmail: String
        get() = normalizeCampusEmail(emailInput)

    val isEmailValid: Boolean
        get() = isValidCampusEmail(emailInput)

    val effectiveMensaEmail: String
        get() = mensaEmailInput.ifBlank { normalizedEmail }

    val progressFraction: Float
        get() {
            val tracked = steps.filterNot { it == OnboardingStep.Welcome }
            val pos = tracked.indexOf(currentStep)
            return if (pos < 0 || tracked.isEmpty()) 0f else (pos + 1).toFloat() / tracked.size
        }

    val trackedStepNumber: Int
        get() = steps.filterNot { it == OnboardingStep.Welcome }.indexOf(currentStep) + 1

    val trackedStepTotal: Int
        get() = steps.count { it != OnboardingStep.Welcome }

    val hasInFlightWork: Boolean
        get() = esse3State == ServiceConnectionState.Loading ||
            affluencesState == ServiceConnectionState.Loading ||
            mensaState == ServiceConnectionState.Loading

    companion object {
        const val CAMPUS_DOMAIN = "campus.unimib.it"

        val FIRST_LAUNCH_STEPS = listOf(
            OnboardingStep.Welcome,
            OnboardingStep.AccountSetup,
            OnboardingStep.Esse3,
            OnboardingStep.Elearning,
            OnboardingStep.Affluences,
            OnboardingStep.Mensa,
            OnboardingStep.Complete,
        )

        val ADD_ACCOUNT_STEPS = listOf(
            OnboardingStep.AccountSetup,
            OnboardingStep.Esse3,
            OnboardingStep.Elearning,
            OnboardingStep.OptionalServices,
        )

        fun normalizeCampusEmail(raw: String): String {
            val trimmed = raw.trim().lowercase()
            if (trimmed.isEmpty()) return ""
            return if ('@' in trimmed) trimmed else "$trimmed@$CAMPUS_DOMAIN"
        }

        fun isValidCampusEmail(raw: String): Boolean {
            val normalized = normalizeCampusEmail(raw)
            val at = normalized.indexOf('@')
            if (at <= 0 || at != normalized.lastIndexOf('@')) return false
            val local = normalized.substring(0, at)
            val domain = normalized.substring(at + 1)
            return local.isNotBlank() &&
                !local.any(Char::isWhitespace) &&
                domain == CAMPUS_DOMAIN
        }
    }
}
