package it.attendance100.mybicocca.domain.model.mensa

/**
 * Signed-in RistoCloud user session and live wallet balance.
 *
 * @property linkEnded The canteen has ended the link: this is what was saved of it, and orders need
 *   a new sign-in.
 */
data class MensaSession(
    val email: String,
    val userName: String?,
    val barcode: String?,
    val walletBalance: Double?,
    val phone: String? = null,
    val linkEnded: Boolean = false,
)
