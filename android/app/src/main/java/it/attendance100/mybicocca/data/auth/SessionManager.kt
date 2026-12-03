package it.attendance100.mybicocca.data.auth

import io.ktor.utils.io.ByteReadChannel
import it.attendance100.mybicocca.data.elearning.ElearningApi
import it.attendance100.mybicocca.data.local.account.AccountDao
import it.attendance100.mybicocca.data.local.account.AccountWithCareers
import it.attendance100.mybicocca.data.local.credentials.AccountCredentials
import it.attendance100.mybicocca.data.local.credentials.CredentialsStore
import it.attendance100.mybicocca.data.local.settings.ActiveAccountStore
import it.attendance100.mybicocca.data.local.settings.CareerPickStore
import it.attendance100.mybicocca.data.mapper.account.buildAcademicIdentity
import it.attendance100.mybicocca.data.mapper.account.composeDisplayName
import it.attendance100.mybicocca.data.mapper.account.toDomain
import it.attendance100.mybicocca.data.mapper.account.toEntity
import it.attendance100.mybicocca.data.mapper.account.toLearningIdentity
import it.attendance100.mybicocca.data.remote.elearning.dto.MoodleTokenAuth
import it.attendance100.mybicocca.data.remote.elearning.exception.MoodleException
import it.attendance100.mybicocca.data.remote.esse3.api.Esse3Api
import it.attendance100.mybicocca.data.remote.esse3.dto.Esse3CacheInfo
import it.attendance100.mybicocca.data.remote.esse3.exception.Esse3Exception
import it.attendance100.mybicocca.di.ApplicationScope
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountEvent
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.ElearningVerificationResult
import it.attendance100.mybicocca.domain.model.account.Esse3VerificationResult
import it.attendance100.mybicocca.domain.model.account.SignInFailure
import it.attendance100.mybicocca.domain.model.account.SignInResult
import it.attendance100.mybicocca.domain.model.account.VerifiedElearningSession
import it.attendance100.mybicocca.domain.model.account.VerifiedEsse3Session
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.isOpen
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.IOException
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton

@OptIn(ExperimentalCoroutinesApi::class)
@Singleton
class SessionManager @Inject constructor(
    private val accountDao: AccountDao,
    private val activeAccountStore: ActiveAccountStore,
    private val careerPickStore: CareerPickStore,
    private val credentialsStore: CredentialsStore,
    private val sessionCache: SessionCache,
    private val esse3Factory: Esse3ApiFactory,
    private val elearningApiFactory: ElearningApiFactory,
    private val elearningAuthenticator: ElearningAuthenticator,
    private val authMutexes: AccountKeyedMutexes,
    private val careerReconciler: CareerReconciler,
    private val accountWiper: AccountWiper,
    @ApplicationScope private val scope: CoroutineScope,
) {

    private val elearningApiMutex = Mutex()
    private var elearningApi: ElearningApi? = null
    private var elearningApiAccountId: AccountId? = null
    private val elearningWebVersions = mutableMapOf<AccountId, Long>()
    private val elearningAutologinCooldownUntil = mutableMapOf<AccountId, Instant>()

    @Volatile
    internal var clock: Clock = Clock.systemUTC()

    private val esse3Apis = mutableMapOf<AccountId, Esse3Api>()
    private val esse3Mutex = Mutex()

    private val _events = Channel<AccountEvent>(Channel.BUFFERED)
    val events: Flow<AccountEvent> = _events.receiveAsFlow()

    val activeAccount: StateFlow<Account?> = activeAccountStore.activeAccountId
        .flatMapLatest { id ->
            if (id == null) flowOf(null)
            else accountDao.observeById(id.value).map { it?.toDomain() }
        }
        .stateIn(scope, SharingStarted.Eagerly, null)

    val accounts: StateFlow<List<Account>> = accountDao.observeAll()
        .map { rows -> rows.map(AccountWithCareers::toDomain) }
        .stateIn(scope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), emptyList())

    init {
        scope.launch {
            activeAccount
                .filterNotNull()
                .distinctUntilChanged { a, b -> a.id == b.id }
                .collect { account -> warmupElearningSilently(account.id) }
        }
    }

    suspend fun verifyEsse3(username: String, password: String): Esse3VerificationResult {
        if (username.isBlank() || password.isBlank()) {
            return Esse3VerificationResult.Failure(SignInFailure.BadCredentials)
        }

        val normalizedUsername = normalizeUsername(username)
        val tempCredentials = AccountCredentials(normalizedUsername, password)
        val esse3 = buildEsse3Api(CompletableDeferred(), tempCredentials)
        val esse3Result = try {
            runCatching {
                val session = esse3.auth.login()
                val careersDto = esse3.careers.getCareers()
                Triple(session, careersDto, courseTypeCodes(esse3))
            }
        } finally {
            esse3.close()
        }

        if (esse3Result.isFailure) {
            val cause = esse3Result.exceptionOrNull()
            if (cause is CancellationException) throw cause
            return Esse3VerificationResult.Failure(classifySignInFailure(cause))
        }

        val (esse3Session, esse3Careers, esse3CourseTypes) = esse3Result.getOrThrow()
        val academic = buildAcademicIdentity(esse3Session, esse3Careers, esse3CourseTypes)
        if (accountDao.findByRecordUserId(academic.recordUserId) != null) {
            return Esse3VerificationResult.Failure(SignInFailure.AlreadySignedIn)
        }

        return Esse3VerificationResult.Success(
            VerifiedEsse3Session(
                username = normalizedUsername,
                password = password,
                displayName = composeDisplayName(esse3Session),
                academic = academic,
                jwt = esse3Session.jwt,
            ),
        )
    }

    suspend fun verifyElearning(
        wsToken: String,
        privateToken: String?,
    ): ElearningVerificationResult {
        if (wsToken.isBlank()) {
            return ElearningVerificationResult.Failure(SignInFailure.BadCredentials)
        }

        val api = elearningApiFactory.create()
        val siteInfoResult = try {
            runCatching { api.moodle.site.getSiteInfo(auth = MoodleTokenAuth(wsToken)) }
        } finally {
            api.close()
        }

        if (siteInfoResult.isFailure) {
            val cause = siteInfoResult.exceptionOrNull()
            if (cause is CancellationException) throw cause
            return ElearningVerificationResult.Failure(classifyElearningFailure(cause))
        }

        val siteInfo = siteInfoResult.getOrThrow()
        return ElearningVerificationResult.Success(
            VerifiedElearningSession(
                wsToken = wsToken,
                privateToken = privateToken,
                learning = siteInfo.toLearningIdentity(),
            ),
        )
    }

    /**
     * A client for an Esse3 sign-in that is verified and not saved yet, for what onboarding reads
     * before the account exists. It never raises a re-authentication event; the caller closes it.
     */
    fun stagedEsse3(session: VerifiedEsse3Session): Esse3Api =
        buildEsse3Api(CompletableDeferred(), AccountCredentials(session.username, session.password))

    /** A Moodle client for a sign-in that is not saved yet; the caller closes it. */
    fun stagedElearning(): ElearningApi = elearningApiFactory.create()

    /**
     * Saves and activates the account. [selectedCareerId] is the career the student picked while
     * signing in: it becomes the account's career, and the post-sign-in career pick is not asked.
     */
    suspend fun completeSignIn(
        esse3: VerifiedEsse3Session,
        elearning: VerifiedElearningSession,
        selectedCareerId: CareerId? = null,
    ): SignInResult {
        val now = Instant.now(clock)
        val pickedCareerId = selectedCareerId?.takeIf { picked -> esse3.academic.careers.any { it.id == picked } }
        val academic = if (pickedCareerId != null) esse3.academic.copy(selectedCareerId = pickedCareerId) else esse3.academic
        val existing = accountDao.findByRecordUserId(esse3.academic.recordUserId)
        val accountId = existing?.let { AccountId(it.account.id) } ?: AccountId(UUID.randomUUID().toString())
        val createdAt = existing?.let { Instant.ofEpochMilli(it.account.createdAtEpochMillis) } ?: now

        val account = Account(
            id = accountId,
            username = esse3.username,
            displayName = esse3.displayName,
            academic = academic,
            learning = elearning.learning,
            createdAt = createdAt,
            lastUsedAt = now,
            lastSyncedAt = now,
        )

        accountDao.upsertAccount(account.toEntity())
        accountDao.replaceCareers(
            accountId.value,
            esse3.academic.careers.map { it.toEntity(accountId) },
        )
        credentialsStore.save(accountId, AccountCredentials(esse3.username, esse3.password))
        sessionCache.update(accountId) {
            copy(
                jwt = esse3.jwt,
                wsToken = elearning.wsToken,
                elearningPrivateToken = elearning.privateToken,
                moodleSessionCookie = null,
            )
        }

        esse3Mutex.withLock {
            esse3Apis.remove(accountId)?.close()
        }
        elearningApiMutex.withLock {
            elearningApi?.close()
            elearningApi = null
            elearningApiAccountId = null
            elearningWebVersions.remove(accountId)
            elearningAutologinCooldownUntil.remove(accountId)
        }

        val requiresPick = pickedCareerId == null && esse3.academic.careers.count { it.status.isOpen } > 1
        // Mark the career pick before activating the account so RootViewModel resolves straight
        // to NeedsCareerPick without a transient frame of MainShell.
        if (requiresPick) {
            careerPickStore.setPending(accountId.value, true)
        }
        activeAccountStore.set(accountId)

        return SignInResult.Success(account, requiresCareerPick = requiresPick)
    }

    suspend fun signOut(accountId: AccountId) {
        authMutexes.withLock(accountId) {
            esse3Mutex.withLock {
                esse3Apis.remove(accountId)?.close()
            }
            elearningApiMutex.withLock {
                if (elearningApiAccountId == accountId) {
                    elearningApi?.close()
                    elearningApi = null
                    elearningApiAccountId = null
                }
                elearningWebVersions.remove(accountId)
                elearningAutologinCooldownUntil.remove(accountId)
            }
            credentialsStore.delete(accountId)
            sessionCache.delete(accountId)
            accountWiper.wipe(accountId)
            accountDao.delete(accountId.value)
            val active = activeAccountStore.activeAccountId.first()
            if (active == accountId) {
                val remaining = accountDao.observeAll().first().firstOrNull()
                activeAccountStore.set(remaining?.let { AccountId(it.account.id) })
            }
        }
        authMutexes.forget(accountId)
    }

    suspend fun switchAccount(accountId: AccountId) {
        accountDao.getById(accountId.value) ?: error("Account ${accountId.value} not found")
        esse3Mutex.withLock {
            val toClose = esse3Apis.filterKeys { it != accountId }
            toClose.values.forEach { it.close() }
            esse3Apis.keys.removeAll(toClose.keys)
        }
        elearningApiMutex.withLock {
            if (elearningApiAccountId != null && elearningApiAccountId != accountId) {
                elearningApi?.close()
                elearningApi = null
                elearningApiAccountId = null
            }
        }
        activeAccountStore.set(accountId)
        accountDao.updateLastUsed(accountId.value, clock.millis())
    }

    suspend fun selectCareer(accountId: AccountId, careerId: CareerId) {
        val row = accountDao.getById(accountId.value) ?: error("Account ${accountId.value} not found")
        require(row.careers.any { it.id == careerId.value }) {
            "Career ${careerId.value} is not part of account ${accountId.value}."
        }
        accountDao.updateSelectedCareer(accountId.value, careerId.value, System.currentTimeMillis())
    }

    suspend fun refreshCareers(accountId: AccountId) {
        authMutexes.withLock(accountId) {
            val current = accountDao.getById(accountId.value) ?: return@withLock
            val esse3 = esse3ForAccount(accountId)
            val careersDto = esse3.careers.getCareers()
            val session = esse3.auth.login()
            val refreshed = buildAcademicIdentity(session, careersDto, courseTypeCodes(esse3))
            val previous = current.toDomain().academic.careers
            val now = System.currentTimeMillis()
            accountDao.replaceCareers(
                accountId.value,
                refreshed.careers.map { it.toEntity(accountId) },
            )
            accountDao.updateLastSynced(accountId.value, now)
            careerReconciler.reconcile(
                accountId = accountId,
                previous = previous,
                current = refreshed.careers,
                currentSelectedId = CareerId(current.account.selectedCareerId),
            ).forEach { _events.trySend(it) }
        }
    }

    private suspend fun courseTypeCodes(esse3: Esse3Api): Map<Long, String> =
        runCatching { esse3.transcript.getCareerSegments(optionalFields = COURSE_TYPE_FIELD) }
            .getOrDefault(emptyList())
            .mapNotNull { segment ->
                val id = segment.studentId ?: return@mapNotNull null
                val code = segment.courseTypeCode ?: return@mapNotNull null
                id to code
            }
            .toMap()

    suspend fun esse3(): Esse3Api {
        val active = activeAccount.value ?: error("No active account.")
        return esse3ForAccount(active.id)
    }

    suspend fun streamPersonPhoto(accountId: AccountId): ByteReadChannel {
        val row = accountDao.getById(accountId.value)
            ?: error("Account ${accountId.value} not found.")
        return esse3ForAccount(accountId).personalData.getPersonPhoto(row.account.personId)
    }

    suspend fun elearning(): ElearningSession {
        val active = activeAccount.value ?: error("No active account.")
        val cached = sessionCache.read(active.id)
        val wsToken = cached.wsToken ?: requireElearningReauth(active.id)
        val (api, version) = ensureElearningApiForAccount(active.id, cached.moodleSessionCookie)
        return ElearningSession(api, wsToken, version)
    }

    suspend fun elearningWebSession(): ElearningSession {
        val active = activeAccount.value ?: error("No active account.")
        val cached = sessionCache.read(active.id)
        if (cached.wsToken != null && cached.moodleSessionCookie != null) {
            val (api, version) = ensureElearningApiForAccount(active.id, cached.moodleSessionCookie)
            return ElearningSession(api, cached.wsToken, version)
        }
        return authMutexes.withLock(active.id) {
            accountDao.getById(active.id.value) ?: error("Account ${active.id.value} not found.")
            val latest = sessionCache.read(active.id)
            if (latest.wsToken != null && latest.moodleSessionCookie != null) {
                val (api, version) = ensureElearningApiForAccount(active.id, latest.moodleSessionCookie)
                return@withLock ElearningSession(api, latest.wsToken, version)
            }
            val wsToken = latest.wsToken ?: requireElearningReauth(active.id)
            mintMoodleSessionLocked(active, wsToken, latest.elearningPrivateToken)
        }
    }

    suspend fun reauthElearning(stale: ElearningSession? = null): ElearningSession {
        val active = activeAccount.value ?: error("No active account.")
        return authMutexes.withLock(active.id) {
            accountDao.getById(active.id.value) ?: error("Account ${active.id.value} not found.")
            val cached = sessionCache.read(active.id)
            val currentVersion = elearningApiMutex.withLock { elearningWebVersions[active.id] ?: 0L }
            if (stale != null &&
                cached.wsToken != null &&
                cached.moodleSessionCookie != null &&
                currentVersion != stale.webSessionVersion
            ) {
                val (api, version) = ensureElearningApiForAccount(active.id, cached.moodleSessionCookie)
                return@withLock ElearningSession(api, cached.wsToken, version)
            }

            val wsToken = cached.wsToken ?: requireElearningReauth(active.id)
            mintMoodleSessionLocked(active, wsToken, cached.elearningPrivateToken)
        }
    }

    private fun requireElearningReauth(accountId: AccountId): Nothing {
        val error = ElearningSessionRenewalException.InvalidToken(
            "No Moodle token cached for ${accountId.value}.",
        )
        _events.trySend(AccountEvent.RequireReauth(accountId, error))
        throw error
    }

    private suspend fun esse3ForAccount(accountId: AccountId): Esse3Api = esse3Mutex.withLock {
        esse3Apis[accountId]?.let { return@withLock it }
        val creds = credentialsStore.read(accountId)
            ?: error("No stored credentials for ${accountId.value}.")
        val api = buildEsse3Api(CompletableDeferred(accountId), creds)
        esse3Apis[accountId] = api
        scope.launch {
            runCatching {
                api.auth.setCacheParameters(
                    Esse3CacheInfo(httpCacheEnable = 1, serverCacheEnable = 1)
                )
            }
        }
        api
    }

    private fun buildEsse3Api(
        accountIdDeferred: Deferred<AccountId>,
        credentials: AccountCredentials,
    ): Esse3Api {
        lateinit var api: Esse3Api
        api = esse3Factory.create(
            credentials = credentials,
            refresh = {
                accountIdDeferred.takeIfCompleted()?.let { accountId ->
                    val session = api.auth.login()
                    sessionCache.update(accountId) { copy(jwt = session.jwt) }
                }
            },
            onReauthRequired = { cause ->
                accountIdDeferred.takeIfCompleted()?.let { accountId ->
                    _events.trySend(AccountEvent.RequireReauth(accountId, cause))
                }
            },
        )
        return api
    }

    private fun <T> Deferred<T>.takeIfCompleted(): T? = if (isCompleted) getCompleted() else null

    private suspend fun mintMoodleSessionLocked(
        account: Account,
        wsToken: String,
        privateToken: String?,
    ): ElearningSession {
        if (privateToken.isNullOrBlank()) {
            val error = ElearningSessionRenewalException.MissingPrivateToken(
                "No Moodle private token cached for ${account.id.value}.",
            )
            _events.trySend(AccountEvent.RequireReauth(account.id, error))
            throw error
        }

        val now = Instant.now(clock)
        val cooldownUntil = elearningApiMutex.withLock { elearningAutologinCooldownUntil[account.id] }
        if (cooldownUntil != null && now.isBefore(cooldownUntil)) {
            val remaining = Duration.between(now, cooldownUntil)
            throw ElearningSessionRenewalException.RateLimited(
                message = "Moodle autologin cooldown active (${remaining.seconds}s remaining).",
                retryAfter = remaining,
            )
        }

        val cookie = try {
            elearningAuthenticator.renewSession(wsToken, privateToken, account.learning.lmsUserId)
        } catch (e: CancellationException) {
            throw e
        } catch (e: ElearningSessionRenewalException.RateLimited) {
            val lockoutUntil = Instant.now(clock).plus(e.retryAfter)
            elearningApiMutex.withLock { elearningAutologinCooldownUntil[account.id] = lockoutUntil }
            throw e
        } catch (e: ElearningSessionRenewalException.InvalidToken) {
            _events.trySend(AccountEvent.RequireReauth(account.id, e))
            throw e
        }

        sessionCache.update(account.id) { copy(moodleSessionCookie = cookie) }
        val (api, version) = elearningApiMutex.withLock {
            elearningAutologinCooldownUntil[account.id] =
                Instant.now(clock).plus(ElearningAuthenticator.AUTOLOGIN_COOLDOWN)
            val nextVersion = (elearningWebVersions[account.id] ?: 0L) + 1L
            elearningWebVersions[account.id] = nextVersion

            if (activeAccount.value?.id != account.id) {
                throw IllegalStateException("Active account changed during Moodle session renewal.")
            }

            val existing = elearningApi
            val targetApi = if (existing != null && elearningApiAccountId == account.id) {
                existing.updateMoodleSessionCookie(cookie)
                existing
            } else {
                existing?.close()
                elearningApiFactory.create(cookie).also {
                    elearningApi = it
                    elearningApiAccountId = account.id
                }
            }
            targetApi to nextVersion
        }
        return ElearningSession(api, wsToken, version)
    }

    private suspend fun warmupElearningSilently(accountId: AccountId) {
        try {
            val cached = sessionCache.read(accountId)
            if (cached.wsToken != null) {
                ensureElearningApiForAccount(accountId, cached.moodleSessionCookie)
            }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Throwable) {
            // Best-effort warm-up: failures surface when a feature explicitly opens E-learning.
        }
    }

    private suspend fun ensureElearningApiForAccount(
        accountId: AccountId,
        cookie: String?,
    ): Pair<ElearningApi, Long> = elearningApiMutex.withLock {
        val version = elearningWebVersions[accountId] ?: 0L
        val existing = elearningApi
        if (existing != null && elearningApiAccountId == accountId) {
            if (cookie != null && existing.moodleSessionCookie == null) {
                existing.updateMoodleSessionCookie(cookie)
            }
            return@withLock existing to version
        }
        existing?.close()
        val newApi = elearningApiFactory.create(cookie)
        elearningApi = newApi
        elearningApiAccountId = accountId
        newApi to version
    }

    private companion object {
        const val STATE_KEEP_ALIVE_MS = 5_000L
        const val DEFAULT_USERNAME_DOMAIN = "campus.unimib.it"
        const val COURSE_TYPE_FIELD = "tipoCorsoCod"

        fun normalizeUsername(raw: String): String {
            val trimmed = raw.trim().lowercase()
            return if (trimmed.contains('@')) trimmed else "$trimmed@$DEFAULT_USERNAME_DOMAIN"
        }

        fun classifySignInFailure(esse3: Throwable?): SignInFailure {
            if (looksLikeBadCredentials(esse3)) return SignInFailure.BadCredentials
            if (looksLikeNetworkFailure(esse3)) return SignInFailure.NoConnection
            return SignInFailure.Unknown
        }

        fun classifyElearningFailure(elearning: Throwable?): SignInFailure {
            if (looksLikeBadElearningToken(elearning)) return SignInFailure.BadCredentials
            if (looksLikeNetworkFailure(elearning)) return SignInFailure.NoConnection
            return SignInFailure.Unknown
        }

        private fun looksLikeBadCredentials(t: Throwable?): Boolean {
            var cur: Throwable? = t
            while (cur != null) {
                if (cur is Esse3Exception && (cur.statusCode == 401 || "credenziali" in cur.errorMessage.lowercase())) {
                    return true
                }
                cur = cur.cause
            }
            return false
        }

        private fun looksLikeBadElearningToken(t: Throwable?): Boolean {
            var cur: Throwable? = t
            while (cur != null) {
                if (cur is MoodleException && (
                        cur.errorCode == MoodleException.INVALID_TOKEN ||
                            cur.errorCode == MoodleException.ACCESS_EXCEPTION ||
                            cur.statusCode == 401
                        )
                ) {
                    return true
                }
                cur = cur.cause
            }
            return false
        }

        private fun looksLikeNetworkFailure(t: Throwable?): Boolean {
            var cur: Throwable? = t
            while (cur != null) {
                if (cur is IOException) return true
                cur = cur.cause
            }
            return false
        }
    }
}

data class ElearningSession(
    val api: ElearningApi,
    val wsToken: String,
    val webSessionVersion: Long = 0L,
)
