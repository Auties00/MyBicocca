package it.attendance100.mybicocca.ui.component.credentials

import java.security.MessageDigest
import java.security.SecureRandom

/**
 * Remembers what a password manager filled into a login form, so a sign-in that uses exactly
 * those credentials doesn't offer to save them again, while typed or changed ones still do.
 *
 * A fill inserts a whole value in one change, which typing never does. Values are kept only as
 * salted SHA-256 hashes, in memory, for as long as the owner lives; nothing is written to disk.
 *
 * @param normalizeEmail maps the typed email to the form the backend signs in with, so a filled
 * full address and a typed short username compare equal when they mean the same account.
 */
class FilledCredentials(
    private val normalizeEmail: (String) -> String = { it.trim() },
) {
    private val salt = ByteArray(16).also { SecureRandom().nextBytes(it) }
    private var emailHash: ByteArray? = null
    private var passwordHash: ByteArray? = null

    fun onEmailChange(old: String, new: String) {
        if (insertedLength(old, new) >= AUTOFILL_MIN_LENGTH) emailHash = hash(normalizeEmail(new))
    }

    /** [email] is what the email field shows now: it may have been there before the fill. */
    fun onPasswordChange(old: String, new: String, email: String) {
        if (insertedLength(old, new) < AUTOFILL_MIN_LENGTH) return
        passwordHash = hash(new)
        if (emailHash == null) emailHash = hash(normalizeEmail(email))
    }

    /** True when [email] and [password] are exactly what was filled. */
    fun matches(email: String, password: String): Boolean {
        val filledEmail = emailHash ?: return false
        val filledPassword = passwordHash ?: return false
        return MessageDigest.isEqual(filledEmail, hash(normalizeEmail(email))) &&
            MessageDigest.isEqual(filledPassword, hash(password))
    }

    fun clear() {
        emailHash = null
        passwordHash = null
    }

    private fun hash(value: String): ByteArray =
        MessageDigest.getInstance("SHA-256").run {
            update(salt)
            digest(value.toByteArray(Charsets.UTF_8))
        }
}

/** Fewest characters one change must insert to count as a password-manager fill. */
private const val AUTOFILL_MIN_LENGTH = 4

/** How many characters [new] inserts over [old], ignoring the prefix and suffix they share. */
internal fun insertedLength(old: String, new: String): Int {
    val prefix = old.commonPrefixWith(new).length
    val suffix = old.drop(prefix).commonSuffixWith(new.drop(prefix)).length
    return new.length - prefix - suffix
}
