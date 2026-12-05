package it.attendance100.mybicocca.data.repository

import it.attendance100.mybicocca.data.coffeecapp.CoffeecAppBleDispenser
import it.attendance100.mybicocca.data.local.credentials.CoffeecAppAccountStore
import it.attendance100.mybicocca.data.remote.coffeecapp.CoffeecAppApi
import it.attendance100.mybicocca.data.remote.coffeecapp.CoffeecAppApiException
import it.attendance100.mybicocca.data.remote.coffeecapp.CoffeecAppAuth
import it.attendance100.mybicocca.data.remote.coffeecapp.TagDto
import it.attendance100.mybicocca.di.ApplicationScope
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSession
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSubWallet
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppTag
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppTransaction
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppTransactionStatus
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppWallet
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispensePhase
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispenseResult
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispenserQr
import it.attendance100.mybicocca.domain.model.coffeecapp.normalizeCoffeecAppPhone
import it.attendance100.mybicocca.domain.model.coffeecapp.normalizeCoffeecAppTagUid
import it.attendance100.mybicocca.domain.repository.CoffeecAppDispenserException
import it.attendance100.mybicocca.domain.repository.CoffeecAppInvalidCredentialsException
import it.attendance100.mybicocca.domain.repository.CoffeecAppNotLoggedInException
import it.attendance100.mybicocca.domain.repository.CoffeecAppRepository
import it.attendance100.mybicocca.domain.repository.CoffeecAppTagException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import javax.inject.Inject
import javax.inject.Singleton
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.ServiceSlot
import kotlinx.coroutines.flow.first

/**
 * CoffeecApp state for the active MyBicocca account. Tokens are refreshed before they expire and
 * once more on a 401, so a long-lived session survives token rotation without the tile noticing.
 */
@Singleton
class CoffeecAppRepositoryImpl @Inject constructor(
    private val api: CoffeecAppApi,
    private val store: CoffeecAppAccountStore,
    private val ble: CoffeecAppBleDispenser,
    @ApplicationScope private val appScope: CoroutineScope,
) : CoffeecAppRepository {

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
        val verifier = CoffeecAppApi.newVerifier()
        val code = try {
            api.signIn(normalizedPhone, password, verifier)
        } catch (error: CoffeecAppApiException) {
            if (error.isInvalidCredentials) throw CoffeecAppInvalidCredentialsException(error)
            throw error
        }
        val auth = api.exchangeCode(verifier, code)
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
                tag = store.snapshot().tagUidHex?.let { uid -> CoffeecAppTag(uid) },
            )
        }
        sessionFlow.value = session
        return session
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
            appScope.launch { runCatching { api.revoke(auth.uid, auth.accessToken) } }
        }
    }

    override suspend fun refresh(): CoffeecAppSession? {
        return try {
            if (validAuthOrNull() == null) {
                sessionFlow.value = null
                return null
            }
            withAuth { refreshed -> loadUser(refreshed, store.snapshot().phone.orEmpty()) }
        } catch (error: CancellationException) {
            throw error
        } catch (_: Throwable) {
            // Keep the cached session visible: a failed refresh must not look like a logout.
            sessionFlow.value
        }
    }

    override suspend fun linkTag(tagUidHex: String): CoffeecAppTag {
        val normalized = normalizeCoffeecAppTagUid(tagUidHex)
            ?: throw IllegalArgumentException("Enter a 4, 7 or 10-byte hexadecimal UID.")
        return linkNormalizedTag(normalized)
    }

    private suspend fun linkNormalizedTag(normalized: String): CoffeecAppTag {
        val snapshot = store.snapshot()
        val current = snapshot.tagUidHex
        if (current == normalized) return CoffeecAppTag(normalized)

        return withAuth { auth ->
            if (current != null) {
                removeTagBestEffort(auth, current)
            }
            val tag = try {
                val response = api.addTag(auth.uid, auth.accessToken, auth.tokenType, tagUrl(normalized))
                CoffeecAppTag(response.resolvedUid() ?: normalized)
            } catch (error: Throwable) {
                if (error is CancellationException) throw error
                if (error is CoffeecAppApiException && error.isUnauthorized) throw error
                // The replace flow already deleted the old tag; put it back if the new one is bad.
                if (current != null) runCatching { api.addTag(auth.uid, auth.accessToken, auth.tokenType, tagUrl(current)) }
                if (error is CoffeecAppApiException) {
                    throw CoffeecAppTagException(
                        subCode = error.subCode,
                        message = error.message ?: "Could not link this tag.",
                        cause = error,
                    )
                }
                throw error
            }
            store.saveTag(tag.uidHex)
            updateSession { it.copy(tag = tag) }
            tag
        }
    }

    override suspend fun removeTag() {
        val current = store.snapshot().tagUidHex
        if (current != null) {
            withAuth { auth -> removeTagBestEffort(auth, current) }
        }
        store.saveTag(null)
        updateSession { it.copy(tag = null) }
    }

    override suspend fun openDispenser(sticker: String): CoffeecAppTransaction = withAuth { auth ->
        val info = try {
            api.stickerInfo(auth.uid, auth.accessToken, auth.tokenType, sticker.trim())
        } catch (error: CoffeecAppApiException) {
            if (error.isUnauthorized) throw error
            throw error.asDispenserError("This is not a valid vending machine.")
        }
        if (!info.exists) {
            throw CoffeecAppDispenserException(
                code = "InvalidSticker",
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
            api.openTransaction(auth.uid, auth.accessToken, auth.tokenType, sticker.trim())
        } catch (error: CoffeecAppApiException) {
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
        val response = api.transactionStatus(
            auth.uid,
            auth.accessToken,
            auth.tokenType,
            transactionId,
        )
        CoffeecAppTransactionStatus.from(response.status)
    }

    override suspend fun closeDispenser(transactionId: String) {
        runCatching {
            withAuth { auth ->
                api.closeTransaction(auth.uid, auth.accessToken, auth.tokenType, transactionId)
            }
        }
    }

    override suspend fun offlineDispense(
        qr: OfflineDispenserQr,
        onPhase: (OfflineDispensePhase) -> Unit,
    ): OfflineDispenseResult {
        if (validAuthOrNull() == null) throw CoffeecAppNotLoggedInException()
        var transactionId: String? = null
        onPhase(OfflineDispensePhase.SCANNING)
        try {
            onPhase(OfflineDispensePhase.CONNECTING)
            ble.authorize(qr) {
                onPhase(OfflineDispensePhase.RECORDING_TRANSACTION)
                val response = withAuth { current ->
                    api.offlineTransaction(
                        uid = current.uid,
                        accessToken = current.accessToken,
                        tokenType = current.tokenType,
                        sticker = qr.machineId,
                        amountMilliEuros = qr.amountMilliEuros,
                        currency = qr.currency,
                    )
                }
                transactionId = response.transactionId
                onPhase(OfflineDispensePhase.AUTHORIZING)
            }
        } catch (error: CoffeecAppApiException) {
            throw error.asDispenserError()
        }
        onPhase(OfflineDispensePhase.DONE)
        return OfflineDispenseResult(transactionId = transactionId, machineId = qr.machineId)
    }

    private suspend fun loadUser(auth: CoffeecAppAuth, phone: String): CoffeecAppSession {
        if (store.snapshot().toAuth()?.uid != auth.uid) throw CoffeecAppNotLoggedInException()
        val info = api.userInfo(auth.uid, auth.accessToken, auth.tokenType)
        val tags = runCatching { api.tags(auth.uid, auth.accessToken, auth.tokenType) }.getOrNull()

        // The account may have been signed out or switched while the requests were in flight.
        if (store.snapshot().toAuth()?.uid != auth.uid) throw CoffeecAppNotLoggedInException()
        val cached = store.snapshot()
        val wallet = info.wallet?.let { dto ->
            CoffeecAppWallet(
                totalBalanceMilliEuros = dto.totalBalance,
                subWallets = dto.subWallets.orEmpty().map { sub ->
                    CoffeecAppSubWallet(
                        id = sub.id,
                        type = sub.type,
                        balanceMilliEuros = sub.balance,
                        currency = sub.currency,
                        displayName = sub.displayName,
                        isPrivate = sub.isPrivate,
                    )
                },
            ).also { store.saveWallet(it.totalBalanceMilliEuros) }
        } ?: CoffeecAppWallet(cached.walletBalanceMilliEuros)

        val serverTag = tags?.firstNotNullOfOrNull { it.resolvedUid() }
        val tag = if (tags != null) {
            store.saveTag(serverTag)
            serverTag?.let(::CoffeecAppTag)
        } else {
            cached.tagUidHex?.let(::CoffeecAppTag)
        }
        val session = CoffeecAppSession(
            phone = phone.ifBlank { cached.phone.orEmpty() },
            uid = auth.uid,
            wallet = wallet,
            tag = tag,
            name = info.displayName,
            firstName = info.firstName,
            lastName = info.lastName,
            email = info.email,
            birthDate = info.birthDate,
            sex = info.sex,
        )
        sessionFlow.value = session
        return session
    }

    private suspend fun storedSession(): CoffeecAppSession? {
        val snapshot = store.snapshot()
        val auth = snapshot.toAuth() ?: return null
        return CoffeecAppSession(
            phone = snapshot.phone.orEmpty(),
            uid = auth.uid,
            wallet = CoffeecAppWallet(snapshot.walletBalanceMilliEuros),
            tag = snapshot.tagUidHex?.let(::CoffeecAppTag),
        )
    }

    private suspend fun removeTagBestEffort(auth: CoffeecAppAuth, tagUid: String) {
        try {
            api.removeTag(auth.uid, auth.accessToken, auth.tokenType, tagUid)
        } catch (error: CoffeecAppApiException) {
            if (error.httpStatus != 404) throw error
        }
    }

    private suspend fun validAuthOrNull(): CoffeecAppAuth? {
        val snapshot = store.snapshot()
        val auth = snapshot.toAuth() ?: return null
        if (!auth.needsRefresh()) return auth
        return try {
            refreshMutex.withLock {
                val latest = store.snapshot().toAuth() ?: return@withLock null
                if (!latest.needsRefresh()) return@withLock latest
                // Another refresh may have rotated the token while this one waited for the lock.
                val latestRefreshToken = latest.refreshToken ?: return@withLock latest
                val refreshed = api.refresh(latestRefreshToken, latest)
                val merged = refreshed.copy(refreshToken = refreshed.refreshToken ?: latestRefreshToken)
                val current = store.snapshot()
                if (current.toAuth()?.uid != latest.uid) return@withLock null
                store.saveAuth(merged, current.phone.orEmpty())
                merged
            }
        } catch (error: CancellationException) {
            throw error
        } catch (error: CoffeecAppApiException) {
            // Only a rejected refresh token ends the session. A network failure is retried later.
            if (error.isUnauthorized || error.httpStatus == 400) {
                // The active account may have changed while the request was in flight.
                if (store.snapshot().toAuth()?.uid == auth.uid) {
                    store.clearSession()
                    sessionFlow.value = null
                }
                null
            } else {
                throw error
            }
        }
    }

    private suspend fun requireAuth(): CoffeecAppAuth =
        validAuthOrNull() ?: throw CoffeecAppNotLoggedInException()

    private suspend fun <T> withAuth(block: suspend (CoffeecAppAuth) -> T): T {
        val auth = requireAuth()
        return try {
            block(auth)
        } catch (error: CoffeecAppApiException) {
            if (!error.isUnauthorized) throw error
            val refreshed = forceRefresh(auth) ?: throw CoffeecAppNotLoggedInException()
            block(refreshed)
        }
    }

    private suspend fun forceRefresh(stale: CoffeecAppAuth): CoffeecAppAuth? {
        return try {
            refreshMutex.withLock {
                // Re-read inside the lock: a concurrent refresh may already have rotated the token.
                val latest = store.snapshot().toAuth()
                if (latest != null && latest.uid != stale.uid) return@withLock null
                val current = latest ?: stale
                val refreshToken = current.refreshToken ?: return@withLock null
                val refreshed = api.refresh(refreshToken, current)
                val merged = refreshed.copy(refreshToken = refreshed.refreshToken ?: refreshToken)
                if (store.snapshot().toAuth()?.uid != stale.uid) return@withLock null
                store.saveAuth(merged, store.snapshot().phone.orEmpty())
                merged
            }
        } catch (error: CancellationException) {
            throw error
        } catch (error: CoffeecAppApiException) {
            if (error.isUnauthorized || error.httpStatus == 400) {
                if (store.snapshot().toAuth()?.uid == stale.uid) {
                    store.clearSession()
                    sessionFlow.value = null
                }
                null
            } else {
                throw error
            }
        }
    }

    private fun updateSession(transform: (CoffeecAppSession) -> CoffeecAppSession) {
        sessionFlow.value = sessionFlow.value?.let(transform)
    }

    private fun TagDto.resolvedUid(): String? =
        uid?.let(::normalizeCoffeecAppTagUid)

    private fun tagUrl(uid: String) = "https://tags.n-and.tech/v1/tags/$uid"

    private fun CoffeecAppApiException.asDispenserError(
        fallback: String = "The vending machine rejected the request.",
    ): CoffeecAppDispenserException = CoffeecAppDispenserException(
        code = code,
        subCode = subCode,
        message = when (subCode) {
            "InvalidSticker" -> "This is not a valid vending machine sticker."
            "CashTopupDisabled" -> "Coin top-up is disabled on this machine."
            "CashInsertLimitReached" -> "This machine has reached its cash-insert limit."
            "VMNotExists" -> "This vending machine was not found."
            else -> serverMessage ?: fallback
        },
        cause = this,
    )
}
