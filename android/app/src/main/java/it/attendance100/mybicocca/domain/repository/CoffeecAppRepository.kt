package it.attendance100.mybicocca.domain.repository

import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSession
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppTag
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppTransaction
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppTransactionStatus
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispensePhase
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispenseResult
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispenserQr
import kotlinx.coroutines.flow.Flow
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.ServiceSlot

/**
 * Coffee cApp account, tag and dispenser state for the active MyBicocca account.
 *
 * The account is independent of the university accounts: switching the MyBicocca account swaps
 * the entire Coffee cApp session and linked tag, exactly like the canteen account does.
 */
interface CoffeecAppRepository {

    fun observeSession(): Flow<CoffeecAppSession?>

    suspend fun isLoggedIn(): Boolean

    /**
     * Signs in with the CoffeecApp phone number and password, then loads wallet and tag. A
     * [ServiceSlot.Staged] sign-in only keeps the tokens, for the account being set up.
     */
    suspend fun login(phone: String, password: String, slot: ServiceSlot = ServiceSlot.Active): CoffeecAppSession

    /** Makes the staged sign-in [accountId]'s own, once onboarding has saved that account. */
    suspend fun adoptStagedSignIn(accountId: AccountId)

    suspend fun discardStagedSignIn()

    suspend fun logout()

    /** Re-reads the wallet and the server-linked tag for the signed-in account. */
    suspend fun refresh(): CoffeecAppSession?

    /** Links [tagUidHex], replacing any tag already linked to the account. */
    suspend fun linkTag(tagUidHex: String): CoffeecAppTag

    suspend fun removeTag()

    suspend fun openDispenser(sticker: String): CoffeecAppTransaction

    suspend fun dispenserStatus(transactionId: String): CoffeecAppTransactionStatus

    suspend fun closeDispenser(transactionId: String)

    /** Records an offline transaction on the server and authorises the machine over BLE. */
    suspend fun offlineDispense(
        qr: OfflineDispenserQr,
        onPhase: (OfflineDispensePhase) -> Unit = {},
    ): OfflineDispenseResult
}

class CoffeecAppNotLoggedInException : Exception("Not signed in to Coffee cApp")

class CoffeecAppInvalidCredentialsException(cause: Throwable? = null) :
    Exception("Coffee cApp rejected the phone number or password", cause)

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
