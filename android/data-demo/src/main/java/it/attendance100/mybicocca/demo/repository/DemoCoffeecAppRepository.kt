package it.attendance100.mybicocca.demo.repository

import it.attendance100.mybicocca.demo.DemoStudent
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.ServiceSlot
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppCard
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppPaymentSystem
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppProfileUpdate
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppRechargeResult
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppResetPasswordChannel
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSession
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSex
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSignUpRequest
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSubWallet
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppTag
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppTransaction
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppTransactionStatus
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppWallet
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispensePhase
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispenseResult
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispenserQr
import it.attendance100.mybicocca.domain.repository.CoffeecAppAccountException
import it.attendance100.mybicocca.domain.repository.CoffeecAppNotLoggedInException
import it.attendance100.mybicocca.domain.repository.CoffeecAppRepository
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import javax.inject.Inject
import javax.inject.Singleton

/**
 * The invented CoffeecApp account of the demo build: linked tag, wallet balance, saved demo card,
 * and full in-memory support for account creation, editing, payment methods, and wallet top-up.
 */
@Singleton
class DemoCoffeecAppRepository @Inject constructor() : CoffeecAppRepository {

    override val requiresRecaptcha: Boolean = false

    private val defaultTag = CoffeecAppTag("04123456789ABC", atqaHex = "4403", sakHex = "20")
    private var linkedTag: CoffeecAppTag? = defaultTag
    private var balanceMilliEuros: Long = 2_850L
    private var savedCards: MutableList<CoffeecAppCard> = mutableListOf(
        CoffeecAppCard(id = "demo-card-1", lastFour = "4242", brand = "Visa", expiration = "09/28"),
    )
    private var nextCardCounter: Int = 2

    private fun currentWallet(): CoffeecAppWallet = CoffeecAppWallet(
        totalBalanceMilliEuros = balanceMilliEuros,
        subWallets = listOf(
            CoffeecAppSubWallet(
                id = "demo-wallet",
                type = "shared",
                balanceMilliEuros = balanceMilliEuros,
                currency = "EUR",
                displayName = "Portafoglio condiviso",
                isPrivate = false,
                merchantUId = null,
            ),
        ),
    )

    private val session = MutableStateFlow<CoffeecAppSession?>(
        CoffeecAppSession(
            phone = "+39 333 000 0000",
            uid = "demo-coffeecapp",
            wallet = currentWallet(),
            tag = linkedTag,
            username = DEMO_USERNAME,
            name = DemoStudent.FULL_NAME,
            firstName = DemoStudent.FIRST_NAME,
            lastName = DemoStudent.LAST_NAME,
            email = DEMO_EMAIL,
            emailVerified = true,
            phoneVerified = true,
            birthDate = DEMO_BIRTH_DATE,
            sex = CoffeecAppSex.Male,
            cards = savedCards.toList(),
        ),
    )

    override fun observeSession(): Flow<CoffeecAppSession?> = session.asStateFlow()

    override suspend fun isLoggedIn(): Boolean = session.value != null

    override suspend fun login(phone: String, password: String, slot: ServiceSlot): CoffeecAppSession =
        CoffeecAppSession(
            phone = phone,
            uid = "demo-coffeecapp",
            wallet = currentWallet(),
            tag = linkedTag,
            username = DEMO_USERNAME,
            name = DemoStudent.FULL_NAME,
            firstName = DemoStudent.FIRST_NAME,
            lastName = DemoStudent.LAST_NAME,
            email = DEMO_EMAIL,
            emailVerified = true,
            phoneVerified = true,
            birthDate = DEMO_BIRTH_DATE,
            sex = CoffeecAppSex.Male,
            cards = savedCards.toList(),
        ).also { if (slot == ServiceSlot.Active) session.value = it }

    override suspend fun signUp(
        request: CoffeecAppSignUpRequest,
        slot: ServiceSlot,
    ): CoffeecAppSession {
        delay(250)
        balanceMilliEuros = 0L
        savedCards.clear()
        linkedTag = null
        return CoffeecAppSession(
            phone = request.phone,
            uid = "demo-coffeecapp-new",
            wallet = currentWallet(),
            tag = null,
            email = request.email.trim(),
            emailVerified = false,
            phoneVerified = false,
            cards = emptyList(),
        ).also { if (slot == ServiceSlot.Active) session.value = it }
    }

    override suspend fun resetPassword(
        phone: String,
        channel: CoffeecAppResetPasswordChannel,
        recaptchaToken: String,
    ) {
        delay(200)
    }

    // The demo student is always signed in, so a sign-in made during onboarding has nothing to add.
    override suspend fun adoptStagedSignIn(accountId: AccountId) = Unit

    override suspend fun discardStagedSignIn() = Unit

    override suspend fun logout() {
        session.value = null
    }

    override suspend fun refresh(): CoffeecAppSession? = session.value?.copy(
        wallet = currentWallet(),
        cards = savedCards.toList(),
    )?.also { session.value = it }

    override suspend fun updateProfile(update: CoffeecAppProfileUpdate): CoffeecAppSession {
        val current = session.value ?: throw CoffeecAppNotLoggedInException()
        delay(200)
        val trimmed = update.name.trim()
        val parts = trimmed.split(' ').filter { it.isNotBlank() }
        val updated = current.copy(
            name = trimmed.ifBlank { null },
            firstName = parts.firstOrNull(),
            lastName = parts.drop(1).joinToString(" ").ifBlank { null },
            birthDate = update.birthDate,
            sex = update.sex,
        )
        session.value = updated
        return updated
    }

    override suspend fun changePassword(oldPassword: String, newPassword: String) {
        if (session.value == null) throw CoffeecAppNotLoggedInException()
        delay(200)
        if (oldPassword == "wrong") {
            throw CoffeecAppAccountException(field = "oldPassword", message = "oldPassword")
        }
    }

    override suspend fun changeEmail(email: String, recaptchaToken: String): CoffeecAppSession {
        val current = session.value ?: throw CoffeecAppNotLoggedInException()
        delay(200)
        return current.copy(email = email.trim(), emailVerified = false).also { session.value = it }
    }

    override suspend fun resendEmailVerification() {
        if (session.value == null) throw CoffeecAppNotLoggedInException()
        delay(150)
    }

    override suspend fun changePhone(phone: String, recaptchaToken: String): CoffeecAppSession {
        val current = session.value ?: throw CoffeecAppNotLoggedInException()
        delay(200)
        return current.copy(phone = phone, phoneVerified = false).also { session.value = it }
    }

    override suspend fun resendPhoneVerification() {
        if (session.value == null) throw CoffeecAppNotLoggedInException()
        delay(150)
    }

    override suspend fun verifyPhoneCode(code: String): CoffeecAppSession {
        val current = session.value ?: throw CoffeecAppNotLoggedInException()
        delay(200)
        if (code.trim().length < 4) {
            throw CoffeecAppAccountException(field = "oobCode", message = "Invalid verification code.")
        }
        return current.copy(phoneVerified = true).also { session.value = it }
    }

    override suspend fun deleteAccount() {
        delay(200)
        session.value = null
    }

    override suspend fun initAddCard(): String {
        if (session.value == null) throw CoffeecAppNotLoggedInException()
        delay(150)
        val lastFour = (1000 + nextCardCounter * 1111 % 8999).toString()
        savedCards.add(
            CoffeecAppCard(
                id = "demo-card-${nextCardCounter++}",
                lastFour = lastFour,
                brand = "Mastercard",
                expiration = "11/29",
            ),
        )
        return "https://www.coffeecapp.it"
    }

    override suspend fun removeCard(cardId: String) {
        if (session.value == null) throw CoffeecAppNotLoggedInException()
        delay(150)
        savedCards.removeAll { it.id == cardId }
        session.value = session.value?.copy(cards = savedCards.toList())
    }

    override suspend fun rechargeWithCard(
        cardId: String,
        amountMilliEuros: Long,
    ): CoffeecAppRechargeResult {
        if (session.value == null) throw CoffeecAppNotLoggedInException()
        delay(250)
        balanceMilliEuros += amountMilliEuros
        session.value = session.value?.copy(wallet = currentWallet())
        return CoffeecAppRechargeResult.Completed
    }

    override suspend fun confirmCardRecharge(transactionId: String) {
        delay(150)
    }

    override suspend fun paymentSystems(
        locale: String,
        satispayInstalled: Boolean,
    ): List<CoffeecAppPaymentSystem> {
        if (session.value == null) throw CoffeecAppNotLoggedInException()
        delay(150)
        return listOf(
            CoffeecAppPaymentSystem("PayPal", "PayPal", "https://www.coffeecapp.it"),
            CoffeecAppPaymentSystem("Satispay", "Satispay", "https://www.coffeecapp.it"),
        )
    }

    override suspend fun linkTag(tagUidHex: String, atqaHex: String?, sakHex: String?): CoffeecAppTag =
        CoffeecAppTag(tagUidHex, atqaHex, sakHex).also { linkedTag = it; session.value = session.value?.copy(tag = it) }

    override suspend fun removeTag() {
        linkedTag = null
        session.value = session.value?.copy(tag = null)
    }

    override suspend fun openDispenser(sticker: String): CoffeecAppTransaction =
        CoffeecAppTransaction(id = "demo-transaction", subWalletId = "demo-wallet", maxCashInsertAmountMilliEuros = 2_000)

    override suspend fun dispenserStatus(transactionId: String): CoffeecAppTransactionStatus =
        CoffeecAppTransactionStatus.OPEN

    override suspend fun closeDispenser(transactionId: String) = Unit

    override suspend fun offlineDispense(
        qr: OfflineDispenserQr,
        onPhase: (OfflineDispensePhase) -> Unit,
    ): OfflineDispenseResult {
        OfflineDispensePhase.entries.forEach(onPhase)
        return OfflineDispenseResult("demo-offline-transaction", qr.machineId)
    }
}

/** Invented, like the rest of the demo student; a CoffeecApp account uses a personal address. */
private const val DEMO_EMAIL = "marco.rossi@example.com"
private const val DEMO_USERNAME = "marcorossi"

/** Matches the demo student's invented fiscal code. */
private val DEMO_BIRTH_DATE = java.time.LocalDate.of(2003, 1, 1)
