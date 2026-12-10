package it.attendance100.mybicocca.demo.repository

import it.attendance100.mybicocca.demo.DemoStudent
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.ServiceSlot
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSession
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSex
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSubWallet
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppTag
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppTransaction
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppTransactionStatus
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppWallet
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispensePhase
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispenseResult
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispenserQr
import it.attendance100.mybicocca.domain.repository.CoffeecAppRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import javax.inject.Inject
import javax.inject.Singleton

/** The invented CoffeecApp account of the demo build: linked tag and a small wallet balance. */
@Singleton
class DemoCoffeecAppRepository @Inject constructor() : CoffeecAppRepository {

    private val tag = CoffeecAppTag("04123456789ABC")
    private val wallet = CoffeecAppWallet(
        totalBalanceMilliEuros = 2_850,
        subWallets = listOf(
            CoffeecAppSubWallet(
                id = "demo-wallet",
                type = "shared",
                balanceMilliEuros = 2_850,
                currency = "EUR",
                displayName = "Portafoglio condiviso",
                isPrivate = false,
            ),
        ),
    )
    private val session = MutableStateFlow<CoffeecAppSession?>(
        CoffeecAppSession(
            phone = "+39 000 000 0000",
            uid = "demo-coffeecapp",
            wallet = wallet,
            tag = tag,
            username = DEMO_USERNAME,
            name = DemoStudent.FULL_NAME,
            firstName = DemoStudent.FIRST_NAME,
            lastName = DemoStudent.LAST_NAME,
            email = DEMO_EMAIL,
            birthDate = DEMO_BIRTH_DATE,
            sex = CoffeecAppSex.Male,
        ),
    )
    private var linkedTag: CoffeecAppTag? = tag

    override fun observeSession(): Flow<CoffeecAppSession?> = session.asStateFlow()

    override suspend fun isLoggedIn(): Boolean = session.value != null

    override suspend fun login(phone: String, password: String, slot: ServiceSlot): CoffeecAppSession =
        CoffeecAppSession(
            phone = phone,
            uid = "demo-coffeecapp",
            wallet = wallet,
            tag = linkedTag,
            username = DEMO_USERNAME,
            name = DemoStudent.FULL_NAME,
            firstName = DemoStudent.FIRST_NAME,
            lastName = DemoStudent.LAST_NAME,
            email = DEMO_EMAIL,
            birthDate = DEMO_BIRTH_DATE,
            sex = CoffeecAppSex.Male,
        ).also { if (slot == ServiceSlot.Active) session.value = it }

    // The demo student is always signed in, so a sign-in made during onboarding has nothing to add.
    override suspend fun adoptStagedSignIn(accountId: AccountId) = Unit

    override suspend fun discardStagedSignIn() = Unit

    override suspend fun logout() {
        session.value = null
    }

    override suspend fun refresh(): CoffeecAppSession? = session.value

    override suspend fun linkTag(tagUidHex: String): CoffeecAppTag =
        CoffeecAppTag(tagUidHex).also { linkedTag = it; session.value = session.value?.copy(tag = it) }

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
