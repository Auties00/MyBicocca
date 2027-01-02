package it.attendance100.mybicocca.domain.repository

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.ServiceSlot
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppPaymentSystem
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppProfileUpdate
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppRechargeResult
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppResetPasswordChannel
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSession
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSignUpRequest
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppTag
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppTransaction
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppTransactionStatus
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppUnclear
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispensePhase
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispenseResult
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispenserQr
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flowOf

/**
 * CoffeecApp account, tag, payment and dispenser state for the active MyBicocca account.
 *
 * The account is independent of the university accounts: switching the MyBicocca account swaps
 * the entire CoffeecApp session and linked tag, exactly like the canteen account does.
 */
interface CoffeecAppRepository {

    /** Whether account creation, password reset, and email/phone changes require a human reCAPTCHA token. */
    val requiresRecaptcha: Boolean get() = true

    fun observeSession(): Flow<CoffeecAppSession?>

    suspend fun isLoggedIn(): Boolean

    /**
     * Signs in with the CoffeecApp phone number and password, then loads wallet and tag. A
     * [ServiceSlot.Staged] sign-in only keeps the tokens, for the account being set up.
     */
    suspend fun login(phone: String, password: String, slot: ServiceSlot = ServiceSlot.Active): CoffeecAppSession

    /** Creates a new CoffeecApp account, exchanges the returned code for tokens, and signs in. */
    suspend fun signUp(
        request: CoffeecAppSignUpRequest,
        slot: ServiceSlot = ServiceSlot.Active,
    ): CoffeecAppSession

    /** Requests a password reset email or SMS for [phone]. */
    suspend fun resetPassword(
        phone: String,
        channel: CoffeecAppResetPasswordChannel,
        recaptchaToken: String,
    )

    /** Makes the staged sign-in [accountId]'s own, once onboarding has saved that account. */
    suspend fun adoptStagedSignIn(accountId: AccountId)

    suspend fun discardStagedSignIn()

    suspend fun logout()

    /** Re-reads the wallet, cards, profile, and server-linked tag for the signed-in account. */
    suspend fun refresh(): CoffeecAppSession?

    /** Updates display name, birth date, and sex (`PATCH /users/{uid}/extinfo`). */
    suspend fun updateProfile(update: CoffeecAppProfileUpdate): CoffeecAppSession

    /** Changes the account password (`PATCH /users/{uid}/password`). */
    suspend fun changePassword(oldPassword: String, newPassword: String)

    /** Changes the account email and sends a verification email (`PATCH /users/{uid}/email`). */
    suspend fun changeEmail(email: String, recaptchaToken: String): CoffeecAppSession

    /** Resends the verification link to the current email (`POST /users/{uid}/email/verification`). */
    suspend fun resendEmailVerification()

    /** Changes the account phone number and triggers SMS verification (`PATCH /users/{uid}/phone`). */
    suspend fun changePhone(phone: String, recaptchaToken: String): CoffeecAppSession

    /** Resends the SMS verification OTP to the current phone (`POST /users/{uid}/phone/verification`). */
    suspend fun resendPhoneVerification()

    /** Verifies the SMS OTP code (`POST /users/{uid}/phone/code/verify`). */
    suspend fun verifyPhoneCode(code: String): CoffeecAppSession

    /** Permanently deletes the CoffeecApp account (`DELETE /users/{uid}`) and clears local tokens. */
    suspend fun deleteAccount()

    /** Initiates hosted card registration (`POST /payments/ccards/users/{uid}/init`) and returns its `formUri`. */
    suspend fun initAddCard(): String

    /** Removes a saved payment card (`DELETE /payments/ccards/{cardId}/users/{uid}`). */
    suspend fun removeCard(cardId: String)

    /**
     * Recharges the primary wallet with a saved card (`POST /payments/ccards/users/{uid}/wallets/recharge`).
     * Returns [CoffeecAppRechargeResult.RequiresVerification] when 3DS verification is needed.
     * When the answer is lost the balance is read first; [CoffeecAppPaymentUnclearException] if it
     * hasn't grown by the amount.
     */
    suspend fun rechargeWithCard(cardId: String, amountMilliEuros: Long): CoffeecAppRechargeResult

    /** Confirms a card recharge after the 3DS WebView completes; a lost answer as for [rechargeWithCard]. */
    suspend fun confirmCardRecharge(transactionId: String)

    /** Lists external wallet top-up providers (PayPal, Satispay, Google Pay, etc.). */
    suspend fun paymentSystems(
        locale: String,
        satispayInstalled: Boolean = false,
    ): List<CoffeecAppPaymentSystem>

    /**
     * Links [tagUidHex], replacing any tag already linked to the account. [atqaHex] and [sakHex]
     * are the fob's NFC-A answers when it was read over NFC, kept for emulation; null when the UID
     * was typed.
     */
    suspend fun linkTag(tagUidHex: String, atqaHex: String? = null, sakHex: String? = null): CoffeecAppTag

    suspend fun removeTag()

    suspend fun openDispenser(sticker: String): CoffeecAppTransaction

    suspend fun dispenserStatus(transactionId: String): CoffeecAppTransactionStatus

    suspend fun closeDispenser(transactionId: String)

    /**
     * Records an offline transaction on the server and authorises the machine over BLE.
     * [CoffeecAppPaymentUnclearException] when it failed after the payment may have been recorded.
     */
    suspend fun offlineDispense(
        qr: OfflineDispenserQr,
        onPhase: (OfflineDispensePhase) -> Unit = {},
    ): OfflineDispenseResult

    /**
     * The top-ups and machine payments that ended in [CoffeecAppPaymentUnclearException], or on which
     * the app was closed, until [unclearTold]; the oldest first.
     */
    fun observeUnclear(): Flow<List<CoffeecAppUnclear>> = flowOf(emptyList())

    /** The student has been told about [unclear]. */
    suspend fun unclearTold(unclear: CoffeecAppUnclear) = Unit
}

class CoffeecAppNotLoggedInException : Exception("Not signed in to CoffeecApp")

class CoffeecAppInvalidCredentialsException(cause: Throwable? = null) :
    Exception("CoffeecApp rejected the phone number or password", cause)

/** Account mutation failure (sign-up conflict, wrong current password, negative balance on delete, invalid OTP). */
class CoffeecAppAccountException(
    val code: String? = null,
    val subCode: String? = null,
    val field: String? = null,
    message: String,
    cause: Throwable? = null,
) : Exception(message, cause)

/** Payment method or wallet top-up failure. */
class CoffeecAppPaymentException(
    val code: String? = null,
    val subCode: String? = null,
    message: String,
    cause: Throwable? = null,
) : Exception(message, cause) {
    companion object {
        const val CARD_REGISTRATION_UNAVAILABLE = "CardRegistrationUnavailable"
    }
}

/**
 * A top-up or a payment at a machine went out, but nothing tells whether it was recorded: not the
 * answer, and not the balance read afterwards. Neither a payment nor a failure to try again.
 */
class CoffeecAppPaymentUnclearException(cause: Throwable) :
    Exception("CoffeecApp did not say whether the payment was recorded", cause)

/** The machine is not a sticker, is disabled, or another machine-level rejection. */
class CoffeecAppDispenserException(
    val code: String?,
    val subCode: String?,
    message: String,
    cause: Throwable? = null,
) : Exception(message, cause)

/** Tag link rejection: unknown/unassigned tag, or one already linked to another account. */
class CoffeecAppTagException(
    val subCode: String?,
    message: String,
    cause: Throwable? = null,
) : Exception(message, cause)

class CoffeecAppBluetoothUnavailableException(message: String, cause: Throwable? = null) :
    Exception(message, cause)
