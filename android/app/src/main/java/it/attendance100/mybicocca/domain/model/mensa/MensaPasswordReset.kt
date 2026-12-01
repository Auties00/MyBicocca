package it.attendance100.mybicocca.domain.model.mensa

/** Outcome of requesting a Fresh & Natural password-reset email through Compass. */
sealed interface MensaPasswordResetResult {
    /** Request accepted by Compass (sent if an account exists for the address). */
    data class Sent(val serverMessage: String? = null) : MensaPasswordResetResult

    /** Request failed with a typed domain error. */
    data class Failed(val error: MensaPasswordResetError) : MensaPasswordResetResult
}

/** Typed failure reasons for a Fresh & Natural password-reset request. */
sealed interface MensaPasswordResetError {
    /** Missing or syntactically invalid email address. */
    data class InvalidEmail(val serverMessage: String? = null) : MensaPasswordResetError

    /** Compass reported no account matching the email address. */
    data class UnknownEmail(val serverMessage: String? = null) : MensaPasswordResetError

    /** Compass rejected a captcha check. */
    data class CaptchaInvalid(val serverMessage: String? = null) : MensaPasswordResetError

    /** Password recovery is disabled or Compass's endpoint changed. */
    data class Unavailable(val serverMessage: String? = null) : MensaPasswordResetError

    /** Another error message returned by Compass. */
    data class ServerMessage(val message: String) : MensaPasswordResetError

    /** Connection or transport failure. */
    data object Network : MensaPasswordResetError
}
