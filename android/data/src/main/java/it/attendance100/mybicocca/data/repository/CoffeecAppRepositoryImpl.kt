package it.attendance100.mybicocca.data.repository

import it.attendance100.mybicocca.data.coffeecapp.CoffeecAppAuth
import it.attendance100.mybicocca.data.coffeecapp.CoffeecAppBleDispenser
import it.attendance100.mybicocca.data.coffeecapp.newCoffeecAppPkceVerifier
import it.attendance100.mybicocca.data.coffeecapp.toAuth
import it.attendance100.mybicocca.data.local.credentials.CoffeecAppAccountStore
import it.attendance100.mybicocca.data.local.credentials.UnansweredChanges
import it.attendance100.mybicocca.data.network.OpenChanges
import it.attendance100.mybicocca.data.network.leavesOutcomeOpen
import it.attendance100.mybicocca.data.remote.coffeecapp.api.CoffeecAppApi
import it.attendance100.mybicocca.data.remote.coffeecapp.dto.CoffeecAppAddTagRequest
import it.attendance100.mybicocca.data.remote.coffeecapp.dto.CoffeecAppCardRechargeRequest
import it.attendance100.mybicocca.data.remote.coffeecapp.dto.CoffeecAppChangeEmailRequest
import it.attendance100.mybicocca.data.remote.coffeecapp.dto.CoffeecAppChangePasswordRequest
import it.attendance100.mybicocca.data.remote.coffeecapp.dto.CoffeecAppChangePhoneRequest
import it.attendance100.mybicocca.data.remote.coffeecapp.dto.CoffeecAppCloseTransactionRequest
import it.attendance100.mybicocca.data.remote.coffeecapp.dto.CoffeecAppConfirmCardRechargeRequest
import it.attendance100.mybicocca.data.remote.coffeecapp.dto.CoffeecAppCreditCard
import it.attendance100.mybicocca.data.remote.coffeecapp.dto.CoffeecAppOfflineTransactionRequest
import it.attendance100.mybicocca.data.remote.coffeecapp.dto.CoffeecAppOpenTransactionRequest
import it.attendance100.mybicocca.data.remote.coffeecapp.dto.CoffeecAppPaymentOs
import it.attendance100.mybicocca.data.remote.coffeecapp.dto.CoffeecAppResetChannel
import it.attendance100.mybicocca.data.remote.coffeecapp.dto.CoffeecAppResetPasswordRequest
import it.attendance100.mybicocca.data.remote.coffeecapp.dto.CoffeecAppStickerInfoRequest
import it.attendance100.mybicocca.data.remote.coffeecapp.dto.CoffeecAppTag as RemoteCoffeecAppTag
import it.attendance100.mybicocca.data.remote.coffeecapp.dto.CoffeecAppUpdateProfileRequest
import it.attendance100.mybicocca.data.remote.coffeecapp.dto.CoffeecAppUserInfo
import it.attendance100.mybicocca.data.remote.coffeecapp.dto.CoffeecAppVendRequest
import it.attendance100.mybicocca.data.remote.coffeecapp.dto.CoffeecAppVerifyPhoneCodeRequest
import it.attendance100.mybicocca.data.remote.coffeecapp.exception.CoffeecAppException
import it.attendance100.mybicocca.di.ApplicationScope
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.LinkTrouble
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
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppUnclear
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppWallet
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispensePhase
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispenseResult
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispenserQr
import it.attendance100.mybicocca.domain.model.coffeecapp.normalizeCoffeecAppPhone
import it.attendance100.mybicocca.domain.model.coffeecapp.normalizeCoffeecAppTagUid
import it.attendance100.mybicocca.domain.repository.CoffeecAppAccountException
import it.attendance100.mybicocca.domain.repository.CoffeecAppDispenserException
import it.attendance100.mybicocca.domain.repository.CoffeecAppInvalidCredentialsException
import it.attendance100.mybicocca.domain.repository.CoffeecAppNotLoggedInException
import it.attendance100.mybicocca.domain.repository.CoffeecAppPaymentException
import it.attendance100.mybicocca.domain.repository.CoffeecAppPaymentUnclearException
import it.attendance100.mybicocca.domain.repository.CoffeecAppRepository
import it.attendance100.mybicocca.domain.repository.CoffeecAppTagException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import javax.inject.Inject
import javax.inject.Singleton

/**
 * CoffeecApp state for the active MyBicocca account. Tokens are refreshed before they expire and
 * once more on a 401, so a long-lived session survives token rotation without the tile noticing.
 * When CoffeecApp turns the renewal itself down the link has ended: only the tokens go, and the
 * phone, the tag and the last balance stay ([LinkTrouble]).
 */
@Singleton
class CoffeecAppRepositoryImpl(
    private val api: CoffeecAppApi,
    private val store: CoffeecAppAccountStore,
    private val ble: CoffeecAppBleDispenser,
    private val appScope: CoroutineScope,
    private val now: () -> Long,
) : CoffeecAppRepository {

    @Inject
    constructor(
        api: CoffeecAppApi,
        store: CoffeecAppAccountStore,
        ble: CoffeecAppBleDispenser,
        @ApplicationScope appScope: CoroutineScope,
    ) : this(api, store, ble, appScope, System::currentTimeMillis)

    private val sessionFlow = MutableStateFlow<CoffeecAppSession?>(null)
    private val refreshMutex = Mutex()

    init {
        appScope.launch {
            store.activeAccountId.collect { sessionFlow.value = storedSession() }
        }
    }

    override fun observeSession(): Flow<CoffeecAppSession?> = sessionFlow.asStateFlow()

    override suspend fun isLoggedIn(): Boolean = store.snapshot().toAuth() != null

    override suspend fun login(phone: String, password: String, slot: ServiceSlot): CoffeecAppSession {
        val normalizedPhone = normalizeCoffeecAppPhone(phone)
            ?: throw CoffeecAppInvalidCredentialsException()
        val owner = store.activeOwnerId()
        val verifier = newCoffeecAppPkceVerifier()
        val code = try {
            api.oauth.signIn(normalizedPhone, password, verifier).code
                ?: throw CoffeecAppException(200, null, "Missing authorization code", serverMessage = "Missing authorization code")
        } catch (error: CoffeecAppException) {
            if (error.isOwnRefusal) throw CoffeecAppInvalidCredentialsException(error)
            throw error
        }
        val auth = api.oauth.exchangeCode(verifier, code).toAuth()
        if (slot == ServiceSlot.Staged) {
            // The account being set up has no id yet: keep only the tokens, and leave the active
            // account's session alone. Wallet and tag load once the sign-in is adopted.
            store.saveAuth(auth, normalizedPhone, ServiceSlot.Staged)
            return CoffeecAppSession(phone = normalizedPhone, uid = auth.uid, wallet = CoffeecAppWallet(0), tag = null)
        }
        // Do not attach these tokens to a different MyBicocca account chosen mid-sign-in.
        if (store.activeOwnerId() != owner) throw CoffeecAppNotLoggedInException()
        store.saveAuth(auth, normalizedPhone)

        val session = try {
            loadUser(auth, normalizedPhone)
        } catch (error: CancellationException) {
            throw error
        } catch (error: CoffeecAppNotLoggedInException) {
            throw error
        } catch (_: Throwable) {
            CoffeecAppSession(
                phone = normalizedPhone,
                uid = auth.uid,
                wallet = CoffeecAppWallet(store.snapshot().walletBalanceMilliEuros),
                tag = store.snapshot().toDomainTag(),
            )
        }
        sessionFlow.value = session
        return session
    }

    override suspend fun signUp(
        request: CoffeecAppSignUpRequest,
        slot: ServiceSlot,
    ): CoffeecAppSession {
        val normalizedPhone = normalizeCoffeecAppPhone(request.phone)
            ?: throw CoffeecAppAccountException(field = "phone", message = "Invalid phone number.")
        val owner = store.activeOwnerId()
        val verifier = newCoffeecAppPkceVerifier()
        val code = try {
            api.oauth.signUp(
                username = normalizedPhone,
                password = request.password,
                phone = normalizedPhone,
                email = request.email.trim(),
                locale = request.locale,
                codeChallenge = verifier,
                rcToken = request.recaptchaToken,
                acceptTerms = request.acceptTerms,
                acceptPrivacy = request.acceptPrivacy,
                confirmAge16 = request.confirmAge16,
            ).code ?: throw CoffeecAppException(200, null, "Missing authorization code", serverMessage = "Missing authorization code")
        } catch (error: CoffeecAppException) {
            throw error.asAccountError("Could not create the CoffeecApp account.")
        }
        val auth = api.oauth.exchangeCode(verifier, code).toAuth()
        if (slot == ServiceSlot.Staged) {
            store.saveAuth(auth, normalizedPhone, ServiceSlot.Staged)
            return CoffeecAppSession(
                phone = normalizedPhone,
                uid = auth.uid,
                wallet = CoffeecAppWallet(0),
                tag = null,
                email = request.email.trim(),
                emailVerified = false,
                phoneVerified = false,
            )
        }
        if (store.activeOwnerId() != owner) throw CoffeecAppNotLoggedInException()
        store.saveAuth(auth, normalizedPhone)
        val session = try {
            loadUser(auth, normalizedPhone)
        } catch (error: CancellationException) {
            throw error
        } catch (error: CoffeecAppNotLoggedInException) {
            throw error
        } catch (_: Throwable) {
            CoffeecAppSession(
                phone = normalizedPhone,
                uid = auth.uid,
                wallet = CoffeecAppWallet(0),
                tag = null,
                email = request.email.trim(),
                emailVerified = false,
                phoneVerified = false,
            )
        }
        sessionFlow.value = session
        return session
    }

    override suspend fun resetPassword(
        phone: String,
        channel: CoffeecAppResetPasswordChannel,
        recaptchaToken: String,
    ) {
        val normalizedPhone = normalizeCoffeecAppPhone(phone)
            ?: throw CoffeecAppAccountException(field = "phone", message = "Invalid phone number.")
        val remoteChannel = when (channel) {
            CoffeecAppResetPasswordChannel.Sms -> CoffeecAppResetChannel.Sms
            CoffeecAppResetPasswordChannel.Email -> CoffeecAppResetChannel.Email
        }
        try {
            api.oauth.resetPassword(
                CoffeecAppResetPasswordRequest(
                    username = normalizedPhone,
                    oobMedia = remoteChannel,
                    rcToken = recaptchaToken,
                ),
            )
        } catch (error: CoffeecAppException) {
            throw error.asAccountError("Could not request a password reset.")
        }
    }

    override suspend fun adoptStagedSignIn(accountId: AccountId) {
        store.adoptStaged(accountId)
        if (store.activeAccountId.first() == accountId) {
            sessionFlow.value = storedSession()
            appScope.launch { refresh() }
        }
    }

    override suspend fun discardStagedSignIn() = store.clearStaged()

    override suspend fun logout() {
        val auth = store.snapshot().toAuth()
        store.clearSession()
        sessionFlow.value = null
        // The account is gone locally at once; revoking the remote token must not delay that.
        if (auth != null) {
            appScope.launch { runCatching { api.oauth.revokeToken(auth.uid, auth.toBearerAuth()) } }
        }
    }

    override suspend fun refresh(): CoffeecAppSession? {
        return try {
            if (validAuthOrNull() == null) {
                return storedSession().also { sessionFlow.value = it }
            }
            withAuth { refreshed -> loadUser(refreshed, store.snapshot().phone.orEmpty()) }
        } catch (error: CancellationException) {
            throw error
        } catch (_: Throwable) {
            // Keep the cached session visible: a failed refresh must not look like a logout.
            sessionFlow.value
        }
    }

    override suspend fun updateProfile(update: CoffeecAppProfileUpdate): CoffeecAppSession = withAuth { auth ->
        try {
            api.users.updateProfile(
                uid = auth.uid,
                body = CoffeecAppUpdateProfileRequest(
                    name = update.name.trim(),
                    birthDate = update.birthDate?.toString(),
                    sex = update.sex?.apiValue,
                    jobId = update.jobId,
                ),
                auth = auth.toBearerAuth(),
            )
        } catch (error: CoffeecAppException) {
            if (error.isUnauthorized) throw error
            throw error.asAccountError("Could not update profile.")
        }
        loadUser(auth, store.snapshot().phone.orEmpty())
    }

    override suspend fun changePassword(oldPassword: String, newPassword: String) = withAuth { auth ->
        try {
            api.users.changePassword(
                uid = auth.uid,
                body = CoffeecAppChangePasswordRequest(
                    oldPassword = oldPassword,
                    password = newPassword,
                ),
                auth = auth.toBearerAuth(),
            )
        } catch (error: CoffeecAppException) {
            if (error.isUnauthorized) throw error
            throw error.asAccountError("Could not change password.")
        }
    }

    override suspend fun changeEmail(email: String, recaptchaToken: String): CoffeecAppSession = withAuth { auth ->
        try {
            api.users.changeEmail(
                uid = auth.uid,
                body = CoffeecAppChangeEmailRequest(
                    email = email.trim(),
                    rcToken = recaptchaToken,
                ),
                auth = auth.toBearerAuth(),
            )
        } catch (error: CoffeecAppException) {
            if (error.isUnauthorized) throw error
            throw error.asAccountError("Could not update email.")
        }
        loadUser(auth, store.snapshot().phone.orEmpty())
    }

    override suspend fun resendEmailVerification() = withAuth { auth ->
        try {
            api.users.resendEmailVerification(auth.uid, auth.toBearerAuth())
        } catch (error: CoffeecAppException) {
            if (error.isUnauthorized) throw error
            throw error.asAccountError("Could not resend verification email.")
        }
    }

    override suspend fun changePhone(phone: String, recaptchaToken: String): CoffeecAppSession {
        val normalizedPhone = normalizeCoffeecAppPhone(phone)
            ?: throw CoffeecAppAccountException(field = "phone", message = "Invalid phone number.")
        return withAuth { auth ->
            try {
                api.users.changePhone(
                    uid = auth.uid,
                    body = CoffeecAppChangePhoneRequest(
                        phone = normalizedPhone,
                        rcToken = recaptchaToken,
                    ),
                    auth = auth.toBearerAuth(),
                )
            } catch (error: CoffeecAppException) {
                if (error.isUnauthorized) throw error
                throw error.asAccountError("Could not update phone number.")
            }
            // By now the student may be on another account, which has a phone of its own.
            store.snapshot().takeIf { it.toAuth()?.uid == auth.uid }?.owner?.let { store.savePhone(normalizedPhone, it) }
            loadUser(auth, normalizedPhone)
        }
    }

    override suspend fun resendPhoneVerification() = withAuth { auth ->
        try {
            api.users.resendPhoneVerification(auth.uid, auth.toBearerAuth())
        } catch (error: CoffeecAppException) {
            if (error.isUnauthorized) throw error
            throw error.asAccountError("Could not resend verification SMS.")
        }
    }

    override suspend fun verifyPhoneCode(code: String): CoffeecAppSession = withAuth { auth ->
        try {
            api.users.verifyPhoneCode(
                uid = auth.uid,
                body = CoffeecAppVerifyPhoneCodeRequest(oobCode = code.trim()),
                auth = auth.toBearerAuth(),
            )
        } catch (error: CoffeecAppException) {
            if (error.isUnauthorized) throw error
            throw error.asAccountError("Invalid verification code.")
        }
        loadUser(auth, store.snapshot().phone.orEmpty())
    }

    override suspend fun deleteAccount() {
        withAuth { auth ->
            try {
                api.users.deleteAccount(auth.uid, auth.toBearerAuth())
            } catch (error: CoffeecAppException) {
                if (error.isUnauthorized) throw error
                throw error.asAccountError("Could not delete account.")
            }
        }
        store.clearSession()
        sessionFlow.value = null
    }

    override suspend fun initAddCard(): String = withAuth { auth ->
        try {
            api.payments.initAddCard(auth.uid, auth.toBearerAuth()).formUri
                ?.takeIf { it.isNotBlank() }
                ?: throw cardRegistrationUnavailable()
        } catch (error: CoffeecAppException) {
            if (error.isUnauthorized) throw error
            // BitX answers with no reason, or the text "null", when it has switched registration off
            if (error.reason == null) throw cardRegistrationUnavailable(error)
            throw error.asPaymentError("Could not start card registration.")
        }
    }

    override suspend fun removeCard(cardId: String) = withAuth { auth ->
        try {
            api.payments.removeCard(cardId, auth.uid, auth.toBearerAuth())
        } catch (error: CoffeecAppException) {
            if (error.isUnauthorized) throw error
            throw error.asPaymentError("Could not remove payment card.")
        }
        runCatching { loadUser(auth, store.snapshot().phone.orEmpty()) }
        Unit
    }

    override suspend fun rechargeWithCard(
        cardId: String,
        amountMilliEuros: Long,
    ): CoffeecAppRechargeResult = withAuth { auth ->
        val currentSession = sessionFlow.value ?: loadUser(auth, store.snapshot().phone.orEmpty())
        val walletId = currentSession.wallet.primaryWalletId
            ?: loadUser(auth, store.snapshot().phone.orEmpty()).wallet.primaryWalletId
            ?: ""
        // Read right before, so that a lost answer can be told from the balance alone.
        val before = readBalance(auth)
        val topUp = before?.let { PendingTopUp(auth.uid, balanceAfter = it + amountMilliEuros) }
        openTopUps.settle(auth.uid) { it.balanceAfter == before }
        val response = topUpOrLookItUp(auth, topUp, "Could not recharge wallet.") {
            api.payments.rechargeWithCard(
                uid = auth.uid,
                body = CoffeecAppCardRechargeRequest(
                    amount = amountMilliEuros,
                    cardId = cardId,
                    walletId = walletId,
                ),
                auth = auth.toBearerAuth(),
            )
        } ?: return@withAuth CoffeecAppRechargeResult.Completed
        val txId = response.transactionId
        val url = response.url
        if (
            response.status == "not_verified" &&
            response.nextOperation == "retry" &&
            !txId.isNullOrBlank() &&
            !url.isNullOrBlank()
        ) {
            topUpToConfirm = topUp?.copy(transactionId = txId)
            CoffeecAppRechargeResult.RequiresVerification(transactionId = txId, url = url)
        } else {
            runCatching { loadUser(auth, store.snapshot().phone.orEmpty()) }
            CoffeecAppRechargeResult.Completed
        }
    }

    override suspend fun confirmCardRecharge(transactionId: String) = withAuth { auth ->
        val topUp = topUpToConfirm?.takeIf { it.uid == auth.uid && it.transactionId == transactionId }
        val confirmed = topUpOrLookItUp(auth, topUp, "Could not confirm card top-up.") {
            api.payments.confirmCardRecharge(
                uid = auth.uid,
                body = CoffeecAppConfirmCardRechargeRequest(transactionId = transactionId),
                auth = auth.toBearerAuth(),
            )
        }
        if (confirmed != null) runCatching { loadUser(auth, store.snapshot().phone.orEmpty()) }
        Unit
    }

    /**
     * The answer to [send], or null when it was lost but the balance shows the money of [topUp]
     * arrived. The balance is read again in any case, so the student is told to check a fresh one.
     * Seen through once it goes out, also when the app's window is closed meanwhile.
     */
    private suspend fun <T : Any> topUpOrLookItUp(
        auth: CoffeecAppAuth,
        topUp: PendingTopUp?,
        fallback: String,
        send: suspend () -> T,
    ): T? = withContext(NonCancellable) {
        store.unanswered.during(TOP_UP, store.activeOwnerId().orEmpty(), auth.uid, { it is CoffeecAppPaymentUnclearException }) {
            try {
                send().also {
                    // A confirmation settles its own top-up; of any other nothing is known from here on.
                    if (topUp?.transactionId != null) openTopUps.settle(auth.uid) { it == topUp }
                    openTopUps.blur(auth.uid)
                }
            } catch (error: Exception) {
                if (!error.leavesOutcomeOpen()) {
                    if (error !is CoffeecAppException || error.isUnauthorized) throw error
                    throw error.asPaymentError(fallback)
                }
                val balance = runCatching { loadUser(auth, store.snapshot().phone.orEmpty()) }
                    .also { currentCoroutineContext().ensureActive() }
                    .getOrNull()?.wallet?.totalBalanceMilliEuros
                // Asked to confirm the same top-up again: it is the open one itself.
                if (topUp?.transactionId != null) openTopUps.settle(auth.uid) { it == topUp }
                val isOneOpen = openTopUps.any(auth.uid) || store.unanswered.mayStillArrive(TOP_UP, auth.uid)
                if (topUp == null || isOneOpen || balance != topUp.balanceAfter) {
                    openTopUps.add(auth.uid, topUp)
                    throw CoffeecAppPaymentUnclearException(error)
                }
                null
            }
        }
    }

    /** The balance CoffeecApp reports now, or null when it doesn't tell. */
    private suspend fun readBalance(auth: CoffeecAppAuth): Long? = try {
        api.users.getUserInfo(auth.uid, auth.toBearerAuth()).wallet?.totalBalance
    } catch (error: CoffeecAppException) {
        if (error.isUnauthorized) throw error
        null
    } catch (_: Exception) {
        currentCoroutineContext().ensureActive()
        null
    }

    /** Held while a payment to a machine is on its way: there is never a second one. */
    private val payment = Mutex()

    private data class PendingTopUp(val uid: String, val balanceAfter: Long, val transactionId: String? = null)

    /** Top-ups without an answer that the balance didn't show, by CoffeecApp user. */
    private val openTopUps = OpenChanges<PendingTopUp>()

    /** The last top-up the bank wanted confirmed: its answer can get lost as well. */
    @Volatile
    private var topUpToConfirm: PendingTopUp? = null

    override suspend fun paymentSystems(
        locale: String,
        satispayInstalled: Boolean,
    ): List<CoffeecAppPaymentSystem> = withAuth { auth ->
        try {
            api.payments.getPaymentSystems(
                uid = auth.uid,
                locale = locale,
                os = CoffeecAppPaymentOs.Android,
                satispay = satispayInstalled,
                auth = auth.toBearerAuth(),
            ).mapNotNull { dto ->
                val id = dto.id?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
                if (id.equals("ApplePay", ignoreCase = true)) return@mapNotNull null
                val uri = dto.uri?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
                CoffeecAppPaymentSystem(
                    id = id,
                    displayName = dto.displayName?.takeIf { it.isNotBlank() } ?: id,
                    uri = uri,
                )
            }
        } catch (error: CoffeecAppException) {
            if (error.isUnauthorized) throw error
            throw error.asPaymentError("Could not load payment methods.")
        }
    }

    override suspend fun linkTag(tagUidHex: String, atqaHex: String?, sakHex: String?): CoffeecAppTag {
        val normalized = normalizeCoffeecAppTagUid(tagUidHex)
            ?: throw IllegalArgumentException("Enter a 4, 7 or 10-byte hexadecimal UID.")
        return linkNormalizedTag(normalized, atqaHex, sakHex)
    }

    private suspend fun linkNormalizedTag(
        normalized: String,
        atqaHex: String?,
        sakHex: String?,
    ): CoffeecAppTag {
        val snapshot = store.snapshot()
        val current = snapshot.tagUidHex
        // Re-linking the same fob: the backend already has it, but a fresh scan may bring the
        // ATQA/SAK an earlier typed link never captured, so save whatever we now have.
        if (current == normalized) {
            val atqa = atqaHex ?: snapshot.tagAtqaHex
            val sak = sakHex ?: snapshot.tagSakHex
            store.saveTag(normalized, atqa, sak)
            val tag = CoffeecAppTag(normalized, atqa, sak)
            updateSession { it.copy(tag = tag) }
            return tag
        }

        return withAuth { auth ->
            if (current != null) {
                removeTagBestEffort(auth, current)
            }
            val tag = try {
                val response = api.tags.addTag(
                    uid = auth.uid,
                    body = CoffeecAppAddTagRequest(uid = tagUrl(normalized)),
                    auth = auth.toBearerAuth(),
                )
                CoffeecAppTag(response.resolvedUid() ?: normalized, atqaHex, sakHex)
            } catch (error: Throwable) {
                if (error is CancellationException) throw error
                if (error is CoffeecAppException && error.isUnauthorized) throw error
                // The replace flow already deleted the old tag; put it back if the new one is bad.
                if (current != null) {
                    runCatching {
                        api.tags.addTag(
                            uid = auth.uid,
                            body = CoffeecAppAddTagRequest(uid = tagUrl(current)),
                            auth = auth.toBearerAuth(),
                        )
                    }
                }
                if (error is CoffeecAppException) {
                    throw CoffeecAppTagException(
                        subCode = error.errorCode,
                        message = error.serverMessage ?: error.message ?: "Could not link this tag.",
                        cause = error,
                    )
                }
                throw error
            }
            // After a switch the tag shows when its account is loaded again.
            if (store.snapshot().toAuth()?.uid == auth.uid) {
                store.saveTag(tag.uidHex, tag.atqaHex, tag.sakHex)
                updateSession { it.copy(tag = tag) }
            }
            tag
        }
    }

    override suspend fun removeTag() {
        val saved = store.snapshot()
        val current = saved.tagUidHex
        if (current != null) {
            withAuth { auth -> removeTagBestEffort(auth, current) }
        }
        if (store.snapshot().owner != saved.owner) return
        store.saveTag(null)
        updateSession { it.copy(tag = null) }
    }

    override suspend fun openDispenser(sticker: String): CoffeecAppTransaction = withAuth { auth ->
        val trimmed = sticker.trim()
        val info = try {
            api.dispensers.getStickerInfo(
                uid = auth.uid,
                body = CoffeecAppStickerInfoRequest(sticker = trimmed),
                auth = auth.toBearerAuth(),
            )
        } catch (error: CoffeecAppException) {
            if (error.isUnauthorized) throw error
            throw error.asDispenserError("This is not a valid vending machine.")
        }
        if (!info.exists) {
            throw CoffeecAppDispenserException(
                code = CoffeecAppException.INVALID_STICKER,
                subCode = null,
                message = "This is not a known vending machine sticker.",
            )
        }
        if (info.disabled) {
            throw CoffeecAppDispenserException(
                code = "StickerDisabled",
                subCode = null,
                message = "This machine is disabled.",
            )
        }
        val opened = try {
            api.dispensers.openTransaction(
                uid = auth.uid,
                body = CoffeecAppOpenTransactionRequest(sticker = trimmed),
                auth = auth.toBearerAuth(),
            )
        } catch (error: CoffeecAppException) {
            if (error.isUnauthorized) throw error
            throw error.asDispenserError()
        }
        val id = opened.transactionId
            ?: throw CoffeecAppDispenserException(null, null, "The machine did not return a transaction.")
        CoffeecAppTransaction(
            id = id,
            subWalletId = opened.subWalletId,
            maxCashInsertAmountMilliEuros = opened.maxCashInsertAmount,
        )
    }

    override suspend fun dispenserStatus(transactionId: String): CoffeecAppTransactionStatus = withAuth { auth ->
        val response = api.dispensers.getTransactionStatus(
            transactionId = transactionId,
            uid = auth.uid,
            auth = auth.toBearerAuth(),
        )
        CoffeecAppTransactionStatus.from(response.status)
    }

    override suspend fun closeDispenser(transactionId: String) {
        runCatching {
            withAuth { auth ->
                api.dispensers.closeTransaction(
                    transactionId = transactionId,
                    uid = auth.uid,
                    body = CoffeecAppCloseTransactionRequest(),
                    auth = auth.toBearerAuth(),
                )
            }
        }
    }

    override suspend fun offlineDispense(
        qr: OfflineDispenserQr,
        onPhase: (OfflineDispensePhase) -> Unit,
    ): OfflineDispenseResult {
        val payer = validAuthOrNull() ?: throw CoffeecAppNotLoggedInException()
        var transactionId: String? = null
        // From when the payment goes out until it is known to be refused.
        var maybeRecorded = false
        var sent: UnansweredChanges.Change? = null
        var mine = false
        onPhase(OfflineDispensePhase.SCANNING)
        try {
            onPhase(OfflineDispensePhase.CONNECTING)
            ble.authorize(qr) {
                onPhase(OfflineDispensePhase.RECORDING_TRANSACTION)
                val response = withAuth { current ->
                    // Reaching the machine takes a while; the account may have been switched since.
                    if (current.uid != payer.uid) throw CoffeecAppNotLoggedInException()
                    // One of an earlier window may still be on its way.
                    mine = mine || payment.tryLock()
                    check(mine) { "Another payment is on its way" }
                    if (sent == null) sent = store.unanswered.begin(MACHINE_PAYMENT, store.activeOwnerId().orEmpty(), payer.uid)
                    maybeRecorded = true
                    try {
                        api.dispensers.recordOfflineTransaction(
                            uid = current.uid,
                            body = CoffeecAppOfflineTransactionRequest(
                                sticker = qr.machineId,
                                vends = listOf(
                                    CoffeecAppVendRequest(
                                        amount = qr.amountMilliEuros,
                                        currency = qr.currency,
                                    ),
                                ),
                            ),
                            auth = current.toBearerAuth(),
                        )
                    } catch (error: Exception) {
                        maybeRecorded = error.leavesOutcomeOpen()
                        throw error
                    }
                }
                transactionId = response.transactionId
                onPhase(OfflineDispensePhase.AUTHORIZING)
            }
            maybeRecorded = false
        } catch (error: Exception) {
            currentCoroutineContext().ensureActive()
            if (maybeRecorded) {
                refresh()
                throw CoffeecAppPaymentUnclearException(error)
            }
            throw if (error is CoffeecAppException) error.asDispenserError() else error
        } finally {
            sent?.let { store.unanswered.end(it, isUnclear = maybeRecorded) }
            if (mine) payment.unlock()
        }
        onPhase(OfflineDispensePhase.DONE)
        return OfflineDispenseResult(transactionId = transactionId, machineId = qr.machineId)
    }

    override fun observeUnclear(): Flow<List<CoffeecAppUnclear>> = store.unanswered.untold.map { changes ->
        changes.map {
            CoffeecAppUnclear(it.user, if (it.kind == TOP_UP) CoffeecAppUnclear.Kind.TopUp else CoffeecAppUnclear.Kind.MachinePayment)
        }.distinct()
    }

    override suspend fun unclearTold(unclear: CoffeecAppUnclear) = store.unanswered.told(
        when (unclear.kind) {
            CoffeecAppUnclear.Kind.TopUp -> TOP_UP
            CoffeecAppUnclear.Kind.MachinePayment -> MACHINE_PAYMENT
        },
        unclear.uid,
    )

    private suspend fun loadUser(auth: CoffeecAppAuth, phone: String): CoffeecAppSession {
        if (store.snapshot().toAuth()?.uid != auth.uid) throw CoffeecAppNotLoggedInException()
        val bearer = auth.toBearerAuth()
        val info = api.users.getUserInfo(auth.uid, bearer)
        val tags = runCatching { api.tags.getTags(auth.uid, bearer) }.getOrNull()

        // The account may have been signed out or switched while the requests were in flight.
        if (store.snapshot().toAuth()?.uid != auth.uid) throw CoffeecAppNotLoggedInException()
        val cached = store.snapshot()
        val wallet = info.wallet?.let { dto ->
            CoffeecAppWallet(
                totalBalanceMilliEuros = dto.totalBalance,
                subWallets = dto.subWallets.map { sub ->
                    CoffeecAppSubWallet(
                        id = sub.id,
                        type = sub.type,
                        balanceMilliEuros = sub.balance,
                        currency = sub.currency,
                        displayName = sub.displayName,
                        isPrivate = sub.isPrivate,
                        merchantUId = sub.merchantUId,
                    )
                },
            ).also { store.saveWallet(it.totalBalanceMilliEuros) }
        } ?: CoffeecAppWallet(cached.walletBalanceMilliEuros)

        val serverTag = tags?.firstNotNullOfOrNull { it.resolvedUid() }
        val tag = if (tags != null) {
            // Keep the locally-captured ATQA/SAK only while the server still reports the same fob.
            val sameFob = serverTag != null && serverTag == cached.tagUidHex
            val atqa = if (sameFob) cached.tagAtqaHex else null
            val sak = if (sameFob) cached.tagSakHex else null
            store.saveTag(serverTag, atqa, sak)
            serverTag?.let { CoffeecAppTag(it, atqa, sak) }
        } else {
            cached.toDomainTag()
        }
        val resolvedPhone = info.phone ?: phone.ifBlank { cached.phone.orEmpty() }
        val session = CoffeecAppSession(
            phone = resolvedPhone,
            uid = auth.uid,
            wallet = wallet,
            tag = tag,
            username = info.username,
            name = info.resolvedDisplayName(),
            firstName = info.firstName,
            lastName = info.lastName,
            email = info.email,
            emailVerified = info.emailVerified,
            phoneVerified = info.phoneVerified,
            birthDate = info.parsedBirthDate(),
            sex = info.parsedSex(),
            cards = info.ccards.mapNotNull { it.toDomainCard() },
        )
        sessionFlow.value = session
        return session
    }

    private suspend fun storedSession(): CoffeecAppSession? {
        val snapshot = store.snapshot()
        val uid = snapshot.toAuth()?.uid ?: snapshot.uid?.takeIf { snapshot.ended } ?: return null
        return CoffeecAppSession(
            phone = snapshot.phone.orEmpty(),
            uid = uid,
            wallet = CoffeecAppWallet(snapshot.walletBalanceMilliEuros),
            tag = snapshot.toDomainTag(),
            linkTrouble = LinkTrouble.ENDED.takeIf { snapshot.ended },
        )
    }

    private fun CoffeecAppAccountStore.Snapshot.toDomainTag(): CoffeecAppTag? =
        tagUidHex?.let { CoffeecAppTag(it, tagAtqaHex, tagSakHex) }

    private suspend fun removeTagBestEffort(auth: CoffeecAppAuth, tagUid: String) {
        try {
            api.tags.removeTag(tagUid, auth.uid, auth.toBearerAuth())
        } catch (error: CoffeecAppException) {
            if (error.statusCode != 404) throw error
        }
    }

    private suspend fun validAuthOrNull(): CoffeecAppAuth? {
        val auth = store.snapshot().toAuth() ?: return null
        if (!auth.needsRefresh()) return auth
        return refreshMutex.withLock {
            // Another refresh may have rotated the token while this one waited for the lock.
            val saved = store.snapshot()
            val latest = saved.toAuth() ?: return@withLock null
            if (!latest.needsRefresh() || latest.refreshToken == null) latest else renew(saved)
        }
    }

    /**
     * New tokens in place of the [saved] ones, or null when the link has ended or its account is no
     * longer the active one. CoffeecApp may accept the old refresh token only once, so the new one is
     * kept for its account even when the student has switched to another or left the page.
     */
    private suspend fun renew(saved: CoffeecAppAccountStore.Snapshot): CoffeecAppAuth? = withContext(NonCancellable) {
        val auth = saved.toAuth()
        val owner = saved.owner
        val refreshToken = auth?.refreshToken
        if (auth == null || owner == null || refreshToken == null) return@withContext null
        val refreshed = try {
            api.oauth.refreshToken(refreshToken).toAuth(auth)
        } catch (error: CoffeecAppException) {
            // Only CoffeecApp's own refusal ends the link; an error page or an outage is tried again later.
            if (!error.isOwnRefusal) {
                // It may be either of the two, and may never get better: the student hears of both ways.
                if (error.statusCode == 400 || error.statusCode == 401) markUnclear(auth)
                throw error
            }
            store.endLink(auth, owner)
            if (isShown(owner)) sessionFlow.value = sessionFlow.value?.copy(linkTrouble = LinkTrouble.ENDED) ?: storedSession()
            return@withContext null
        }
        val merged = refreshed.copy(refreshToken = refreshed.refreshToken ?: refreshToken)
        if (!store.saveRenewed(auth, merged, owner)) return@withContext null
        renewedAt = now()
        renewedToken = merged.accessToken
        merged.takeIf { isShown(owner) }
    }

    private suspend fun isShown(owner: ServiceSlot.Of) = store.activeOwnerId() == owner.accountId.value

    /** The token of the last renewal, and when: one turned down right after won't get better by another. */
    private var renewedToken: String? = null
    private var renewedAt = 0L

    private suspend fun requireAuth(): CoffeecAppAuth =
        validAuthOrNull() ?: throw CoffeecAppNotLoggedInException()

    private suspend fun <T> withAuth(block: suspend (CoffeecAppAuth) -> T): T {
        val auth = requireAuth()
        return try {
            block(auth)
        } catch (error: CoffeecAppException) {
            if (!error.isUnauthorized) throw error
            val refreshed = renewedAfterRefusal(auth)
            if (refreshed == null) {
                markUnclear(auth)
                throw error
            }
            try {
                block(refreshed)
            } catch (again: CoffeecAppException) {
                if (again.isUnauthorized) markUnclear(refreshed)
                throw again
            }
        }
    }

    /** What to send instead of the refused [stale] token; null when a new one would be refused as well. */
    private suspend fun renewedAfterRefusal(stale: CoffeecAppAuth): CoffeecAppAuth? = refreshMutex.withLock {
        val saved = store.snapshot()
        val latest = saved.toAuth()?.takeIf { it.uid == stale.uid } ?: throw CoffeecAppNotLoggedInException()
        when {
            // Another request has renewed it while this one was on its way.
            latest.accessToken != stale.accessToken -> latest
            latest.refreshToken == null -> null
            latest.accessToken == renewedToken && now() - renewedAt < RENEWED_RECENTLY_MS -> null
            else -> renew(saved) ?: throw CoffeecAppNotLoggedInException()
        }
    }

    private suspend fun markUnclear(auth: CoffeecAppAuth) {
        if (store.snapshot().toAuth()?.uid == auth.uid) updateSession { it.copy(linkTrouble = LinkTrouble.UNCLEAR) }
    }

    private fun updateSession(transform: (CoffeecAppSession) -> CoffeecAppSession) {
        sessionFlow.value = sessionFlow.value?.let(transform)
    }

    private fun RemoteCoffeecAppTag.resolvedUid(): String? =
        uid?.let(::normalizeCoffeecAppTagUid)

    private fun CoffeecAppUserInfo.resolvedDisplayName(): String? =
        displayName ?: listOfNotNull(firstName, lastName).joinToString(" ").ifBlank { null }

    private fun CoffeecAppUserInfo.parsedBirthDate(): LocalDate? {
        val raw = birthDate ?: return null
        return runCatching { LocalDate.parse(raw.take(10)) }.getOrNull()
            ?: runCatching { LocalDate.parse(raw, DateTimeFormatter.ofPattern("dd/MM/yyyy")) }.getOrNull()
    }

    private fun CoffeecAppUserInfo.parsedSex(): CoffeecAppSex? =
        when (sex?.trim()?.lowercase()) {
            "m", "male", "maschio", "uomo" -> CoffeecAppSex.Male
            "f", "female", "femmina", "donna" -> CoffeecAppSex.Female
            "o", "other", "altro", "x" -> CoffeecAppSex.Other
            else -> null
        }

    private fun CoffeecAppCreditCard.toDomainCard(): CoffeecAppCard? {
        val cardId = id ?: return null
        val number = info ?: pan ?: last4 ?: ""
        val lastFour = number.filter { it.isDigit() }.takeLast(4).ifEmpty { number.takeLast(4) }
        if (lastFour.isBlank()) return null
        return CoffeecAppCard(
            id = cardId,
            lastFour = lastFour,
            brand = brand ?: circuit ?: type,
            expiration = expiration ?: expDate ?: expiry,
        )
    }

    private fun tagUrl(uid: String) = "https://tags.n-and.tech/v1/tags/$uid"

    private val CoffeecAppException.isUnauthorized: Boolean
        get() = statusCode == 401 || errorCode == CoffeecAppException.UNAUTHORIZED

    /** CoffeecApp itself has turned the sign-in or its renewal down; an error page carries no code. */
    private val CoffeecAppException.isOwnRefusal: Boolean
        get() = errorCode != null && (statusCode == 400 || statusCode == 401)

    private fun CoffeecAppException.asDispenserError(
        fallback: String = "The vending machine rejected the request.",
    ): CoffeecAppDispenserException = CoffeecAppDispenserException(
        code = errorCode,
        subCode = errorCode,
        message = when (errorCode) {
            CoffeecAppException.INVALID_STICKER -> "This is not a valid vending machine sticker."
            CoffeecAppException.CASH_TOPUP_DISABLED -> "Coin top-up is disabled on this machine."
            CoffeecAppException.CASH_INSERT_LIMIT_REACHED -> "This machine has reached its cash-insert limit."
            CoffeecAppException.VM_NOT_EXISTS -> "This vending machine was not found."
            else -> serverMessage ?: fallback
        },
        cause = this,
    )

    private fun CoffeecAppException.asAccountError(fallback: String): CoffeecAppAccountException {
        val field = when {
            serverMessage.equals("oldPassword", ignoreCase = true) -> "oldPassword"
            serverMessage.equals("password", ignoreCase = true) -> "password"
            serverMessage.equals("email", ignoreCase = true) -> "email"
            serverMessage.equals("phone", ignoreCase = true) -> "phone"
            serverMessage.equals("oobCode", ignoreCase = true) -> "oobCode"
            else -> null
        }
        return CoffeecAppAccountException(
            code = errorCode,
            subCode = errorCode,
            field = field,
            message = serverMessage ?: fallback,
            cause = this,
        )
    }

    private fun CoffeecAppException.asPaymentError(fallback: String): CoffeecAppPaymentException =
        CoffeecAppPaymentException(
            code = errorCode,
            subCode = errorCode,
            message = reason ?: fallback,
            cause = this,
        )

    private val CoffeecAppException.reason: String?
        get() = serverMessage?.takeUnless { it.isBlank() || it.equals("null", ignoreCase = true) }

    private fun cardRegistrationUnavailable(cause: Throwable? = null) = CoffeecAppPaymentException(
        code = CoffeecAppPaymentException.CARD_REGISTRATION_UNAVAILABLE,
        message = "Card registration is unavailable.",
        cause = cause,
    )

    private companion object {
        const val TOP_UP = "topup"
        const val MACHINE_PAYMENT = "machine"
        const val RENEWED_RECENTLY_MS = 60_000L
    }
}
