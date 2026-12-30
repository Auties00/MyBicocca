package it.attendance100.mybicocca.domain.model.coffeecapp

import it.attendance100.mybicocca.domain.model.account.LinkTrouble
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.math.BigDecimal
import java.util.Locale
import java.time.LocalDate

/** CoffeecApp stores every amount as an integer number of milli-euros: 10 = €0.01. */
const val COFFEECAPP_MILLI_EUROS_PER_EURO = 1000L
const val COFFEECAPP_MINIMUM_DISPENSER_BALANCE = 10L
const val COFFEECAPP_TAG_PREFIX = "https://tags.n-and.tech/v1/tags/"
const val COFFEECAPP_RECAPTCHA_SITE_KEY = "6LdUm-4gAAAAADguABZHs8f8Te4SONuEabj8qhGu"
const val COFFEECAPP_RECAPTCHA_DOMAIN = "https://oauth.venpay.eu"

/** Preset card top-up amounts in milli-euros (€5, €10, €20, €50). */
val COFFEECAPP_PRESET_TOPUP_MILLI_EUROS: List<Long> = listOf(5_000L, 10_000L, 20_000L, 50_000L)

data class CoffeecAppSubWallet(
    val id: String?,
    val type: String?,
    val balanceMilliEuros: Long,
    val currency: String?,
    val displayName: String?,
    val isPrivate: Boolean,
    val merchantUId: String? = null,
)

data class CoffeecAppWallet(
    val totalBalanceMilliEuros: Long = 0,
    val subWallets: List<CoffeecAppSubWallet> = emptyList(),
) {
    val balanceEuros: BigDecimal
        get() = BigDecimal(totalBalanceMilliEuros).movePointLeft(3)

    val isBelowDispenserMinimum: Boolean
        get() = totalBalanceMilliEuros < COFFEECAPP_MINIMUM_DISPENSER_BALANCE

    /** Shared (non-merchant) sub-wallet targeted by card top-ups, matching CoffeecApp's selector. */
    val primaryWalletId: String?
        get() = subWallets.firstOrNull { it.merchantUId == null && !it.id.isNullOrBlank() }?.id
            ?: subWallets.firstOrNull { !it.id.isNullOrBlank() }?.id
}

/** A payment card saved on the CoffeecApp account; only non-sensitive masked metadata is returned. */
data class CoffeecAppCard(
    val id: String,
    val lastFour: String,
    val brand: String? = null,
    val expiration: String? = null,
) {
    val maskedNumber: String get() = "•••• $lastFour"
}

/** An external wallet top-up method returned by `/payments/paysystems/users/{uid}`. */
data class CoffeecAppPaymentSystem(
    val id: String,
    val displayName: String,
    val uri: String,
) {
    /** Google Pay / Apple Pay hand off to Chrome Custom Tabs; other systems load inside the hosted WebView. */
    val opensInCustomTab: Boolean
        get() = id.equals("GooglePay", ignoreCase = true) || id.equals("ApplePay", ignoreCase = true)
}

/** Outcome of `POST /payments/ccards/users/{uid}/wallets/recharge`. */
sealed interface CoffeecAppRechargeResult {
    data object Completed : CoffeecAppRechargeResult
    data class RequiresVerification(
        val transactionId: String,
        val url: String,
    ) : CoffeecAppRechargeResult
}

data class CoffeecAppSignUpRequest(
    val phone: String,
    val email: String,
    val password: String,
    val locale: String,
    val recaptchaToken: String,
    val acceptTerms: Boolean = true,
    val acceptPrivacy: Boolean = true,
    val confirmAge16: Boolean = true,
)

enum class CoffeecAppResetPasswordChannel(val apiValue: String) {
    Email("email"),
    Sms("sms"),
}

data class CoffeecAppProfileUpdate(
    val name: String,
    val birthDate: LocalDate? = null,
    val sex: CoffeecAppSex? = null,
    val jobId: String? = null,
)

/**
 * The linked key fob, in the bare uppercase hex form the NFC emulator needs.
 *
 * [atqaHex] (2 bytes) and [sakHex] (1 byte) are the fob's own NFC-A anti-collision answers, kept
 * when the fob is read over NFC so emulation presents the same tag type the reader expects; both
 * are null when the UID was typed or linked before they were captured, and emulation then derives
 * them from the UID length.
 */
data class CoffeecAppTag(
    val uidHex: String,
    val atqaHex: String? = null,
    val sakHex: String? = null,
) {
    val displayUid: String get() = uidHex.chunked(2).joinToString(" ")
    val url: String get() = COFFEECAPP_TAG_PREFIX + uidHex
}

data class CoffeecAppSession(
    val phone: String,
    val uid: String,
    val wallet: CoffeecAppWallet,
    val tag: CoffeecAppTag?,
    // The account holder's details, when CoffeecApp shares them; loaded with the wallet.
    val username: String? = null,
    val name: String? = null,
    val firstName: String? = null,
    val lastName: String? = null,
    val email: String? = null,
    val emailVerified: Boolean? = null,
    val phoneVerified: Boolean? = null,
    val birthDate: LocalDate? = null,
    val sex: CoffeecAppSex? = null,
    val cards: List<CoffeecAppCard> = emptyList(),
    /** Why this is only what was saved of the account, null while it updates. */
    val linkTrouble: LinkTrouble? = null,
)

enum class CoffeecAppSex(val apiValue: String) {
    Male("M"),
    Female("F"),
    Other("O"),
}

/** Password requirements enforced by CoffeecApp on sign-up and password changes. */
data class CoffeecAppPasswordCheck(
    val lengthOk: Boolean,
    val hasLowercase: Boolean,
    val hasUppercase: Boolean,
    val hasDigit: Boolean,
    val hasSpecial: Boolean,
) {
    val isValid: Boolean
        get() = lengthOk && hasLowercase && hasUppercase && hasDigit && hasSpecial
}

private const val COFFEECAPP_PASSWORD_SPECIALS = "#.@$!_*?&-"

fun checkCoffeecAppPassword(password: String): CoffeecAppPasswordCheck = CoffeecAppPasswordCheck(
    lengthOk = password.length in 12..16,
    hasLowercase = password.any { it in 'a'..'z' },
    hasUppercase = password.any { it in 'A'..'Z' },
    hasDigit = password.any { it in '0'..'9' },
    hasSpecial = password.any { it in COFFEECAPP_PASSWORD_SPECIALS },
)

fun isValidCoffeecAppEmail(email: String): Boolean {
    val trimmed = email.trim()
    return trimmed.matches(Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$"))
}

fun coffeecAppTermsUrl(languageTag: String): String {
    val lang = if (languageTag.startsWith("it", ignoreCase = true)) "IT" else "EN"
    return "https://storage.googleapis.com/vpay-ui.appspot.com/ccapp_rules/$lang/TOS_$lang.html"
}

fun coffeecAppPrivacyUrl(languageTag: String): String {
    val lang = if (languageTag.startsWith("it", ignoreCase = true)) "IT" else "EN"
    return "https://storage.googleapis.com/vpay-ui.appspot.com/ccapp_rules/$lang/PRIVACY_$lang.html"
}

data class CoffeecAppTransaction(
    val id: String,
    val subWalletId: String?,
    val maxCashInsertAmountMilliEuros: Long?,
)

enum class CoffeecAppTransactionStatus {
    OPEN,
    CANCELLED,
    REJECTED,
    FAILED,
    ERROR,
    UNKNOWN;

    val isTerminal: Boolean get() = this != OPEN && this != UNKNOWN

    companion object {
        fun from(value: String?): CoffeecAppTransactionStatus = when (value?.trim()?.lowercase()) {
            "open" -> OPEN
            "cancelled", "canceled" -> CANCELLED
            "rejected" -> REJECTED
            "failed" -> FAILED
            "error" -> ERROR
            else -> UNKNOWN
        }
    }
}

/**
 * The JSON QR a connectivity-less machine displays. `mid` doubles as the machine identifier and
 * its BLE advertising local name; `amountCents` is in cents and becomes milli-euros by ×10.
 */
data class OfflineDispenserQr(
    val version: Int,
    val machineId: String,
    val transactionId: String,
    val machineName: String,
    val amountCents: Long,
    val currency: String,
    val timestamp: Long,
) {
    val amountMilliEuros: Long get() = amountCents * 10L

    companion object {
        private val json = Json { ignoreUnknownKeys = true; isLenient = true }

        fun parse(raw: String): OfflineDispenserQr? {
            val trimmed = raw.trim()
            if (!trimmed.startsWith("{")) return null
            val payload = runCatching { json.parseToJsonElement(trimmed) as? JsonObject }.getOrNull()
                ?: return null
            val version = payload.requiredInt("v") ?: return null
            val mid = payload.requiredString("mid") ?: return null
            val tid = payload.requiredString("tid") ?: return null
            val name = payload.requiredString("n") ?: return null
            val amount = payload.requiredLong("amt") ?: return null
            val currency = payload.requiredString("cur") ?: return null
            val ts = payload.requiredLong("ts") ?: return null
            if (mid.isBlank() || currency.isBlank()) return null
            return OfflineDispenserQr(version, mid, tid, name, amount, currency, ts)
        }

        private fun JsonObject.requiredString(key: String): String? =
            runCatching { this[key]?.jsonPrimitive?.content }.getOrNull()?.takeIf { it.isNotBlank() }

        private fun JsonObject.requiredLong(key: String): Long? =
            runCatching { this[key]?.jsonPrimitive?.content?.toLong() }.getOrNull()

        private fun JsonObject.requiredInt(key: String): Int? =
            runCatching { this[key]?.jsonPrimitive?.content?.toInt() }.getOrNull()
    }
}

/** Progress of the offline BLE authorisation, shown while the phone talks to the machine. */
enum class OfflineDispensePhase {
    SCANNING,
    CONNECTING,
    RECORDING_TRANSACTION,
    AUTHORIZING,
    DONE,
}

data class OfflineDispenseResult(
    val transactionId: String?,
    val machineId: String,
)

fun normalizeCoffeecAppTagUid(raw: String): String? {
    val trimmed = raw.trim()
    val bare = trimmed.removePrefix(COFFEECAPP_TAG_PREFIX)
        .substringAfterLast('/')
        .filterNot { it.isWhitespace() }
        .uppercase(Locale.ROOT)
    return bare.takeIf { it.matches(Regex("(?:[0-9A-F]{8}|[0-9A-F]{14}|[0-9A-F]{20})")) }
}

fun formatMilliEuros(amount: Long): String =
    BigDecimal(amount).movePointLeft(3).setScale(2, java.math.RoundingMode.HALF_UP).toPlainString()

/**
 * CoffeecApp signs in with an E.164 phone number. A national number gets [dialCode], the chosen
 * country's code; returns null when the result is not a plausible phone number.
 */
fun normalizeCoffeecAppPhone(raw: String, dialCode: String = "39"): String? {
    val compact = raw.trim().filterNot { it.isWhitespace() || it == '-' || it == '(' || it == ')' }
    if (compact.isEmpty()) return null
    val digits = compact.filter { it.isDigit() }
    val normalized = when {
        // An explicit international prefix wins over the chosen country.
        compact.startsWith("+") -> "+$digits"
        compact.startsWith("00") -> "+${digits.drop(2)}"
        dialCode == "39" && compact.startsWith("39") && digits.length >= 11 -> "+$digits"
        // Italy keeps its leading 0 abroad; elsewhere it is the national trunk prefix, dropped.
        dialCode != "39" && digits.startsWith("0") -> "+$dialCode${digits.drop(1)}"
        else -> "+$dialCode$digits"
    }
    return normalized.takeIf { it.matches(Regex("^\\+[1-9]\\d{6,14}$")) }
}
