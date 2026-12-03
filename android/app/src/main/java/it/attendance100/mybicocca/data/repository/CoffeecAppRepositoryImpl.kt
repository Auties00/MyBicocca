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

/**
 * Coffee cApp state for the active MyBicocca account. Tokens are refreshed before they expire and
 * once more on a 401, so a long-lived session survives token rotation without the tile noticing.
 */
@Singleton
class CoffeecAppRepositoryImpl @Inject constructor(
    private val api: CoffeecAppApi,
    private val store: CoffeecAppAccountStore,
    private val ble: CoffeecAppBleDispenser,
    @ApplicationScope appScope: CoroutineScope,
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

    override suspend fun login(phone: String, password: String): CoffeecAppSession {
        val normalizedPhone = normalizeCoffeecAppPhone(phone)
            ?: throw CoffeecAppInvalidCredentialsException()
        val verifier = CoffeecAppApi.newVerifier()
        val code = try {
            api.signIn(normalizedPhone, password, verifier)
        } catch (error: CoffeecAppApiException) {
            if (error.isInvalidCredentials) throw CoffeecAppInvalidCredentialsException(error)
            throw error
        }
        val auth = api.exchangeCode(verifier, code)
        store.saveAuth(auth, normalizedPhone)

        val session = runCatching { loadUser(auth, normalizedPhone) }.getOrElse {
            if (it is CancellationException) throw it
            CoffeecAppSession(
                phone = normalizedPhone,
                uid = auth.uid,
                wallet = CoffeecAppWallet(store.snapshot().walletBalanceMilliEuros),
                tag = store.snapshot().tagUidHex?.let { uid -> CoffeecAppTag(uid) },
            ).also { fallback -> sessionFlow.value = fallback }
        }
        sessionFlow.value = session
        return session
    }

    override suspend fun logout() {
        val snapshot = store.snapshot()
        val auth = snapshot.toAuth()
        if (auth != null) runCatching { api.revoke(auth.uid, auth.accessToken) }
        store.clearSession()
        sessionFlow.value = null
    }

    override suspend fun refresh(): CoffeecAppSession? {
        val auth = validAuthOrNull() ?: run {
            sessionFlow.value = null
            return null
        }
        return try {
            loadUser(auth, store.snapshot().phone.orEmpty())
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
            } catch (error: CoffeecAppApiException) {
                // The replace flow already deleted the old tag; put it back if the new one is bad.
                if (current != null) runCatching { api.addTag(auth.uid, auth.accessToken, auth.tokenType, tagUrl(current)) }
                throw CoffeecAppTagException(
                    subCode = error.subCode,
                    message = error.message ?: "Could not link this tag.",
                    cause = error,
                )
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
        val auth = validAuthOrNull() ?: throw CoffeecAppNotLoggedInException()
        var transactionId: String? = null
        onPhase(OfflineDispensePhase.SCANNING)
        try {
            onPhase(OfflineDispensePhase.CONNECTING)
            ble.authorize(qr) {
                onPhase(OfflineDispensePhase.RECORDING_TRANSACTION)
                val response = api.offlineTransaction(
                    uid = auth.uid,
                    accessToken = auth.accessToken,
                    tokenType = auth.tokenType,
                    sticker = qr.machineId,
                    amountMilliEuros = qr.amountMilliEuros,
                    currency = qr.currency,
                )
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
        val info = api.userInfo(auth.uid, auth.accessToken, auth.tokenType)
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
                    )
                },
            )
        } ?: CoffeecAppWallet()
        store.saveWallet(wallet.totalBalanceMilliEuros)

        val tags = runCatching { api.tags(auth.uid, auth.accessToken, auth.tokenType) }.getOrNull()
        val serverTag = tags?.firstNotNullOfOrNull { it.resolvedUid() }
        val tag = if (tags != null) {
            store.saveTag(serverTag)
            serverTag?.let(::CoffeecAppTag)
        } else {
            store.snapshot().tagUidHex?.let(::CoffeecAppTag)
        }
        val session = CoffeecAppSession(
            phone = phone.ifBlank { store.snapshot().phone.orEmpty() },
            uid = auth.uid,
            wallet = wallet,
            tag = tag,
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
        val refreshToken = auth.refreshToken ?: return auth
        return try {
            refreshMutex.withLock {
                val latest = store.snapshot().toAuth() ?: return@withLock null
                if (!latest.needsRefresh()) return@withLock latest
                val refreshed = api.refresh(refreshToken)
                val merged = refreshed.copy(refreshToken = refreshed.refreshToken ?: latest.refreshToken)
                store.saveAuth(merged, store.snapshot().phone.orEmpty())
                merged
            }
        } catch (error: CancellationException) {
            throw error
        } catch (_: Throwable) {
            store.clearSession()
            sessionFlow.value = null
            null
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
        val refreshToken = stale.refreshToken ?: return null
        return try {
            refreshMutex.withLock {
                val refreshed = api.refresh(refreshToken)
                val merged = refreshed.copy(refreshToken = refreshed.refreshToken ?: refreshToken)
                store.saveAuth(merged, store.snapshot().phone.orEmpty())
                merged
            }
        } catch (error: CancellationException) {
            throw error
        } catch (_: Throwable) {
            store.clearSession()
            sessionFlow.value = null
            null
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
