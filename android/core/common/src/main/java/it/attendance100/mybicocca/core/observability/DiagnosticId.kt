package it.attendance100.mybicocca.core.observability

import java.security.SecureRandom
import java.util.Random

/**
 * Crockford's base32: no I, L, O or U, so a support code read aloud can't be misheard. The same
 * alphabet as the web's `diagnosticId.ts`, so codes from both platforms look alike.
 */
private const val DIAGNOSTIC_ID_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

/** How many characters a diagnostic id has: 50 random bits, plenty to tell installs apart. */
const val DIAGNOSTIC_ID_LENGTH = 10

/** Where the two halves of a support code meet. */
private const val SUPPORT_CODE_SPLIT = 5

/**
 * A new random diagnostic id. It identifies an install, never a person: nothing about the user
 * goes into it, only [random]'s bytes, each reduced to one of the alphabet's 32 characters.
 */
fun newDiagnosticId(random: Random = SecureRandom()): String {
    val bytes = ByteArray(DIAGNOSTIC_ID_LENGTH).also(random::nextBytes)
    return buildString(DIAGNOSTIC_ID_LENGTH) {
        bytes.forEach { append(DIAGNOSTIC_ID_ALPHABET[it.toInt() and 31]) }
    }
}

/** Whether [id] has the shape [newDiagnosticId] produces, so a corrupted value can be replaced. */
fun isDiagnosticId(id: String?): Boolean =
    id != null && id.length == DIAGNOSTIC_ID_LENGTH && id.all { it in DIAGNOSTIC_ID_ALPHABET }

/**
 * [id] as the support code the user reads out or pastes into a bug report: two groups of five,
 * `ABCDE-12345`, exactly as the web shows it.
 */
fun supportCode(id: String): String =
    "${id.take(SUPPORT_CODE_SPLIT)}-${id.drop(SUPPORT_CODE_SPLIT)}"
