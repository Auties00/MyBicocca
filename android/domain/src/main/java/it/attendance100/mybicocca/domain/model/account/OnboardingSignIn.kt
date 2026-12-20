package it.attendance100.mybicocca.domain.model.account

/**
 * Verified Esse3 sign-in snapshot held in memory until E-Learning completes and the full account
 * is committed. Sensitive fields are redacted from [toString].
 */
class VerifiedEsse3Session(
    val username: String,
    val password: String,
    val displayName: String,
    val academic: AcademicIdentity,
    val jwt: String?,
) {
    override fun equals(other: Any?): Boolean =
        this === other || (
            other is VerifiedEsse3Session &&
                username == other.username &&
                password == other.password &&
                displayName == other.displayName &&
                academic == other.academic &&
                jwt == other.jwt
            )

    override fun hashCode(): Int {
        var result = username.hashCode()
        result = 31 * result + password.hashCode()
        result = 31 * result + displayName.hashCode()
        result = 31 * result + academic.hashCode()
        result = 31 * result + (jwt?.hashCode() ?: 0)
        return result
    }

    override fun toString(): String =
        "VerifiedEsse3Session(username=$username, displayName=$displayName, recordUserId=${academic.recordUserId})"
}

/**
 * Verified Moodle web-service session snapshot held in memory until the account is committed.
 * Tokens are redacted from [toString].
 */
class VerifiedElearningSession(
    val wsToken: String,
    val privateToken: String?,
    val learning: LearningIdentity,
) {
    override fun equals(other: Any?): Boolean =
        this === other || (
            other is VerifiedElearningSession &&
                wsToken == other.wsToken &&
                privateToken == other.privateToken &&
                learning == other.learning
            )

    override fun hashCode(): Int {
        var result = wsToken.hashCode()
        result = 31 * result + (privateToken?.hashCode() ?: 0)
        result = 31 * result + learning.hashCode()
        return result
    }

    override fun toString(): String =
        "VerifiedElearningSession(lmsUserId=${learning.lmsUserId}, lmsUsername=${learning.lmsUsername})"
}

/** Outcome of verifying Esse3 credentials before committing an account. */
sealed interface Esse3VerificationResult {
    data class Success(val session: VerifiedEsse3Session) : Esse3VerificationResult
    data class Failure(val reason: SignInFailure) : Esse3VerificationResult
}

/** Outcome of verifying a Moodle browser-auth token before committing an account. */
sealed interface ElearningVerificationResult {
    data class Success(val session: VerifiedElearningSession) : ElearningVerificationResult
    data class Failure(val reason: SignInFailure) : ElearningVerificationResult
}
