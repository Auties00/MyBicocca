package it.attendance100.mybicocca.ui.screen.onboarding

enum class OnboardingMode {
    FirstLaunch,
    AddAccount,
}

enum class OnboardingStep {
    Welcome,
    AccountSetup,
    AccountProtection,
    Esse3,
    Elearning,
    Affluences,
    Mensa,
    OptionalServices,
    Complete,
}

enum class AccountSetupStage {
    Front,
    Back,
}

enum class ProfileFieldSource {
    Esse3,
    Custom,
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

data class ProfileCardDraft(
    val firstNameSource: ProfileFieldSource = ProfileFieldSource.Esse3,
    val customFirstName: String = "",
    val lastNameSource: ProfileFieldSource = ProfileFieldSource.Esse3,
    val customLastName: String = "",
    val photoSource: ProfileFieldSource = ProfileFieldSource.Esse3,
    val customPhotoUri: String? = null,
) {
    val isFrontValid: Boolean
        get() = (firstNameSource == ProfileFieldSource.Esse3 || customFirstName.isNotBlank()) &&
            (lastNameSource == ProfileFieldSource.Esse3 || customLastName.isNotBlank())

    val customDisplayName: String?
        get() {
            val first = customFirstName.trim()
                .takeIf { firstNameSource == ProfileFieldSource.Custom && it.isNotEmpty() }
            val last = customLastName.trim()
                .takeIf { lastNameSource == ProfileFieldSource.Custom && it.isNotEmpty() }
            return listOfNotNull(first, last).joinToString(" ").ifEmpty { null }
        }
}

data class AccountProtectionDraft(
    val lockEnabled: Boolean = false,
    val timeoutMinutes: Int = 5,
    val secureScreen: Boolean = false,
)

data class OnboardingUiState(
    val mode: OnboardingMode = OnboardingMode.FirstLaunch,
    val stepIndex: Int = 0,
    val accountSetupStage: AccountSetupStage = AccountSetupStage.Front,
    val profileCard: ProfileCardDraft = ProfileCardDraft(),
    val emailInput: String = "",
    val emailError: Boolean = false,
    val protection: AccountProtectionDraft = AccountProtectionDraft(),
    val protectionStage: ProtectionStage = ProtectionStage.AskLock,
    val protectionStageForward: Boolean = true,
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
        get() = stepIndex > 0 ||
            (currentStep == OnboardingStep.AccountSetup && accountSetupStage != AccountSetupStage.Front) ||
            (currentStep == OnboardingStep.AccountProtection && protectionStage != ProtectionStage.AskLock)

    val normalizedEmail: String
        get() = normalizeEmail(emailInput)

    val isEmailValid: Boolean
        get() = isValidEmail(emailInput)

    val effectiveMensaEmail: String
        get() = mensaEmailInput.ifBlank { normalizedEmail }

    val trackedStepNumber: Int
        get() = steps.filterNot { it == OnboardingStep.Welcome }.indexOf(currentStep) + 1

    val trackedStepTotal: Int
        get() = steps.count { it != OnboardingStep.Welcome }

    val currentSegmentFill: Float
        get() = when (currentStep) {
            OnboardingStep.AccountSetup -> when (accountSetupStage) {
                AccountSetupStage.Front -> 0.5f
                AccountSetupStage.Back -> 1f
            }
            OnboardingStep.AccountProtection -> when (protectionStage) {
                ProtectionStage.AskLock -> 1f / 3f
                ProtectionStage.AskTimeout -> 2f / 3f
                ProtectionStage.AskPrivateScreen -> 1f
            }
            else -> 1f
        }

    val hasInFlightWork: Boolean
        get() = esse3State == ServiceConnectionState.Loading ||
            affluencesState == ServiceConnectionState.Loading ||
            mensaState == ServiceConnectionState.Loading

    companion object {
        const val CAMPUS_DOMAIN = "campus.unimib.it"

        val FIRST_LAUNCH_STEPS = listOf(
            OnboardingStep.Welcome,
            OnboardingStep.AccountSetup,
            OnboardingStep.AccountProtection,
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

        fun normalizeEmail(raw: String): String {
            val trimmed = raw.trim().lowercase()
            if (trimmed.isEmpty()) return ""
            return if ('@' in trimmed) trimmed else "$trimmed@$CAMPUS_DOMAIN"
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
