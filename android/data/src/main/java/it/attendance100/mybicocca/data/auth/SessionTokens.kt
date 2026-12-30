package it.attendance100.mybicocca.data.auth

data class SessionTokens(
    val wsToken: String? = null,
    val elearningPrivateToken: String? = null,
    val moodleSessionCookie: String? = null,
    val jwt: String? = null,
    /** E-Learning has confirmed that it no longer accepts these tokens. */
    val elearningEnded: Boolean = false,
) {
    /** Whether E-Learning can be used without the student signing in again. */
    val hasElearning: Boolean
        get() = !elearningEnded && !wsToken.isNullOrBlank() && !elearningPrivateToken.isNullOrBlank()
}
