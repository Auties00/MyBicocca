package it.attendance100.mybicocca.data.auth

import io.ktor.http.HttpStatusCode
import io.ktor.utils.io.ByteReadChannel
import it.attendance100.mybicocca.core.observability.Attr
import it.attendance100.mybicocca.core.observability.Journey
import it.attendance100.mybicocca.core.observability.Service
import it.attendance100.mybicocca.core.observability.Telemetry
import it.attendance100.mybicocca.data.elearning.ElearningApi
import it.attendance100.mybicocca.data.local.account.AccountDao
import it.attendance100.mybicocca.data.local.account.AccountWithCareers
import it.attendance100.mybicocca.data.local.credentials.AccountCredentials
import it.attendance100.mybicocca.data.local.credentials.CredentialsStore
import it.attendance100.mybicocca.data.local.settings.ActiveAccountStore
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
import it.attendance100.mybicocca.domain.model.account.AccountService
import it.attendance100.mybicocca.domain.model.account.ElearningVerificationResult
import it.attendance100.mybicocca.domain.model.account.EndedAccess
import it.attendance100.mybicocca.domain.model.account.Esse3VerificationResult
import it.attendance100.mybicocca.domain.model.account.SignInAgainResult
import it.attendance100.mybicocca.domain.model.account.SignInFailure
import it.attendance100.mybicocca.domain.model.account.SignInResult
import it.attendance100.mybicocca.domain.model.account.VerifiedElearningSession
import it.attendance100.mybicocca.domain.model.account.VerifiedEsse3Session
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.mapLatest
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
import java.util.concurrent.ConcurrentHashMap
import javax.inject.Inject
import javax.inject.Singleton

@OptIn(ExperimentalCoroutinesApi::class)
@Singleton
class SessionManager @Inject constructor(
    private val accountDao: AccountDao,
    private val activeAccountStore: ActiveAccountStore,
    private val credentialsStore: CredentialsStore,
    private val sessionCache: SessionCache,
    private val esse3Factory: Esse3ApiFactory,
    private val elearningApiFactory: ElearningApiFactory,
    private val elearningAuthenticator: ElearningAuthenticator,
    private val authMutexes: AccountKeyedMutexes,
    private val careerReconciler: CareerReconciler,
    private val accountWiper: AccountWiper,
    private val serviceHealth: ServiceHealth,
    @ApplicationScope private val scope: CoroutineScope,
) {

    private val elearningApiMutex = Mutex()
    private var elearningApi: ElearningApi? = null
    private var elearningApiAccountId: AccountId? = null
    private val elearningWebVersions = mutableMapOf<AccountId, Long>()
    private val elearningAutologinCooldownUntil = mutableMapOf<AccountId, Instant>()

    @Volatile
    var clock: Clock = Clock.systemUTC()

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

    /** The accounts that have to sign in to a service again, read from what is saved of them. */
    val endedAccess: Flow<Map<AccountId, EndedAccess>> = combine(
        accountDao.observeAll().map { rows -> rows.map { AccountId(it.account.id) } }.distinctUntilChanged(),
        credentialsStore.changes,
        sessionCache.changes,
    ) { ids, _, _ -> ids }
        .mapLatest { ids -> ids.mapNotNull { id -> endedAccess(id)?.let { id to it } }.toMap() }
        .distinctUntilChanged()

    /** What [accountId] has to sign in to again, null when nothing or when its secrets can't be read now. */
    suspend fun endedAccess(accountId: AccountId): EndedAccess? = runCatching {
        val passwordSaved = credentialsStore.read(accountId) != null
        val services = buildSet {
            if (!passwordSaved || credentialsStore.refusals(accountId) >= CredentialsStore.FINAL_REFUSALS) {
                add(AccountService.ESSE3)
            }
            if (!sessionCache.read(accountId).hasElearning) add(AccountService.ELEARNING)
        }
        EndedAccess(services, passwordSaved).takeIf { services.isNotEmpty() }
    }.also { currentCoroutineContext().ensureActive() }.getOrNull()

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
        val esse3 = esse3Factory.create(tempCredentials)
        val esse3Result = try {
            runCatching {
                val session = esse3.auth.login()
                val careersDto = esse3.careers.getCareers()
                Triple(session, careersDto, courseTypeCodes(esse3).orEmpty())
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
        if (privateToken.isNullOrBlank()) {
            return ElearningVerificationResult.Failure(SignInFailure.IncompleteElearning)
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
            return ElearningVerificationResult.Failure(elearningFailure(cause))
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
     * Why E-Learning turned a sign-in down. Only [MoodleException.INVALID_TOKEN] speaks of the token
     * itself; a service in trouble says the other two as well, so they count only while it is up.
     */
    private suspend fun elearningFailure(cause: Throwable?): SignInFailure {
        val refusal = generateSequence(cause) { it.cause }.filterIsInstance<MoodleException>().firstOrNull()
        val refused = when {
            refusal == null -> false
            refusal.errorCode == MoodleException.INVALID_TOKEN -> true
            refusal.errorCode == MoodleException.ACCESS_EXCEPTION || refusal.statusCode == 401 -> serviceHealth.elearningAnswers()
            else -> false
        }
        return when {
            refused -> SignInFailure.BadCredentials
            looksLikeNetworkFailure(cause) -> SignInFailure.NoConnection
            else -> SignInFailure.Unknown
        }
    }

    /**
     * A client for an Esse3 sign-in that is verified and not saved yet, for what onboarding reads
     * before the account exists; the caller closes it.
     */
    fun stagedEsse3(session: VerifiedEsse3Session): Esse3Api =
        esse3Factory.create(AccountCredentials(session.username, session.password))

    /** A Moodle client for a sign-in that is not saved yet; the caller closes it. */
    fun stagedElearning(): ElearningApi = elearningApiFactory.create()

    /** Saves and activates the account. */
    suspend fun completeSignIn(
        esse3: VerifiedEsse3Session,
        elearning: VerifiedElearningSession,
    ): SignInResult {
        val now = Instant.now(clock)
        val academic = esse3.academic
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

        // Before the account itself: one listed without its password would be asked to sign in again.
        credentialsStore.save(accountId, AccountCredentials(esse3.username, esse3.password))
        sessionCache.update(accountId) {
            copy(
                jwt = esse3.jwt,
                wsToken = elearning.wsToken,
                elearningPrivateToken = elearning.privateToken,
                moodleSessionCookie = null,
                elearningEnded = false,
            )
        }
        accountDao.upsertAccount(account.toEntity())
        accountDao.replaceCareers(
            accountId.value,
            esse3.academic.careers.map { it.toEntity(accountId) },
        )

        closeEsse3(accountId)
        elearningApiMutex.withLock {
            elearningApi?.close()
            elearningApi = null
            elearningApiAccountId = null
            elearningWebVersions.remove(accountId)
            elearningAutologinCooldownUntil.remove(accountId)
        }

        activeAccountStore.set(accountId)

        return SignInResult.Success(account)
    }

    /**
     * Sends the typed [password] once and, when Esse3 accepts it for the same student, saves it in
     * place of the old one. Links, calendars and settings of the account stay as they are.
     */
    suspend fun signInAgainToEsse3(accountId: AccountId, password: String): SignInAgainResult {
        val account = accountDao.getById(accountId.value)?.toDomain() ?: error("Account ${accountId.value} not found")
        if (password.isBlank()) return SignInAgainResult.Failed(SignInFailure.BadCredentials)

        val credentials = AccountCredentials(account.username, password)
        val esse3 = esse3Factory.create(credentials)
        val attempt = try {
            runCatching { esse3.auth.login() }
        } finally {
            esse3.close()
        }
        val session = attempt.getOrElse { cause ->
            currentCoroutineContext().ensureActive()
            return SignInAgainResult.Failed(classifySignInFailure(cause))
        }
        if (session.user.userId != account.academic.recordUserId) {
            return SignInAgainResult.OtherAccount(account.username, session.user.userId)
        }
        credentialsStore.save(accountId, credentials)
        sessionCache.update(accountId) { copy(jwt = session.jwt) }
        closeEsse3(accountId)
        return SignInAgainResult.Done
    }

    /** As [signInAgainToEsse3], for the tokens the browser brought back from E-Learning. */
    suspend fun signInAgainToElearning(accountId: AccountId, wsToken: String, privateToken: String?): SignInAgainResult {
        val account = accountDao.getById(accountId.value)?.toDomain() ?: error("Account ${accountId.value} not found")
        val learning = when (val result = verifyElearning(wsToken, privateToken)) {
            is ElearningVerificationResult.Failure -> return SignInAgainResult.Failed(result.reason)
            is ElearningVerificationResult.Success -> result.session.learning
        }
        if (learning.lmsUserId != account.learning.lmsUserId) {
            return SignInAgainResult.OtherAccount(account.learning.lmsUsername, learning.lmsUsername)
        }
        authMutexes.withLock(accountId) {
            sessionCache.update(accountId) {
                copy(wsToken = wsToken, elearningPrivateToken = privateToken, moodleSessionCookie = null, elearningEnded = false)
            }
            closeElearning(accountId)
        }
        return SignInAgainResult.Done
    }

    private suspend fun closeEsse3(accountId: AccountId) = esse3Mutex.withLock {
        esse3Apis.remove(accountId)?.close()
    }

    private suspend fun closeElearning(accountId: AccountId) = elearningApiMutex.withLock {
        if (elearningApiAccountId == accountId) {
            elearningApi?.close()
            elearningApi = null
            elearningApiAccountId = null
        }
        elearningWebVersions.remove(accountId)
        elearningAutologinCooldownUntil.remove(accountId)
    }

    suspend fun signOut(accountId: AccountId) {
        authMutexes.withLock(accountId) {
            closeEsse3(accountId)
            closeElearning(accountId)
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

    suspend fun refreshCareers(accountId: AccountId) {
        authMutexes.withLock(accountId) {
            val current = accountDao.getById(accountId.value) ?: return@withLock
            val esse3 = esse3ForAccount(accountId)
            val careersDto = esse3.careers.getCareers()
            val session = esse3.auth.login()
            val previous = current.toDomain().academic.careers
            val courseTypes = courseTypeCodes(esse3)
            val refreshed = buildAcademicIdentity(
                session,
                careersDto,
                courseTypes ?: previous.mapNotNull { career -> career.courseTypeCode?.let { career.id.value to it } }.toMap(),
            )
            val now = System.currentTimeMillis()
            accountDao.replaceCareers(
                accountId.value,
                refreshed.careers.map { it.toEntity(accountId) },
            )
            // Without them the refresh isn't complete, and the next one shouldn't wait for a day.
            if (courseTypes != null) accountDao.updateLastSynced(accountId.value, now)
            careerReconciler.reconcile(
                accountId = accountId,
                previous = previous,
                current = refreshed.careers,
            ).forEach { _events.trySend(it) }
        }
    }

    /** The course type of each career, or null when Esse3 didn't tell. */
    private suspend fun courseTypeCodes(esse3: Esse3Api): Map<Long, String>? =
        runCatching { esse3.transcript.getCareerSegments(optionalFields = COURSE_TYPE_FIELD) }
            .also { currentCoroutineContext().ensureActive() }
            .getOrNull()
            ?.mapNotNull { segment ->
                val id = segment.studentId ?: return@mapNotNull null
                val code = segment.courseTypeCode ?: return@mapNotNull null
                id to code
            }
            ?.toMap()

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
        val wsToken = cached.tokenOrEnded(active.id)
        val (api, version) = ensureElearningApiForAccount(active.id, cached.moodleSessionCookie)
        return ElearningSession(api, wsToken, version)
    }

    /**
     * The session of [accountId] and no other: whoever is active by then, nothing goes out with
     * another account's token. Only the active account has a client.
     */
    suspend fun elearning(accountId: AccountId): ElearningSession {
        val cached = sessionCache.read(accountId)
        val wsToken = cached.tokenOrEnded(accountId)
        val (api, version) = ensureElearningApiForAccount(accountId, cached.moodleSessionCookie, onlyIfActive = true)
        return ElearningSession(api, wsToken, version)
    }

    suspend fun elearningWebSession(): ElearningSession {
        val active = activeAccount.value ?: error("No active account.")
        val cached = sessionCache.read(active.id)
        if (cached.wsToken != null && !cached.elearningEnded && cached.moodleSessionCookie != null) {
            val (api, version) = ensureElearningApiForAccount(active.id, cached.moodleSessionCookie)
            return ElearningSession(api, cached.wsToken, version)
        }
        return authMutexes.withLock(active.id) {
            accountDao.getById(active.id.value) ?: error("Account ${active.id.value} not found.")
            val latest = sessionCache.read(active.id)
            if (latest.wsToken != null && !latest.elearningEnded && latest.moodleSessionCookie != null) {
                val (api, version) = ensureElearningApiForAccount(active.id, latest.moodleSessionCookie)
                return@withLock ElearningSession(api, latest.wsToken, version)
            }
            val wsToken = latest.tokenOrEnded(active.id)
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

            val wsToken = cached.tokenOrEnded(active.id)
            mintMoodleSessionLocked(active, wsToken, cached.elearningPrivateToken)
        }
    }

    /** The web service token; without one, or with one E-Learning has ended, nothing is sent at all. */
    private fun SessionTokens.tokenOrEnded(accountId: AccountId): String =
        wsToken?.takeUnless { elearningEnded }
            ?: throw ElearningSessionRenewalException.InvalidToken("No Moodle token in use for ${accountId.value}.")

    /**
     * Builds and caches the REST client on first use; Esse3 server-side caching is enabled in
     * the background as a best-effort optimization.
     */
    private suspend fun esse3ForAccount(accountId: AccountId): Esse3Api = esse3Mutex.withLock {
        esse3Apis[accountId]?.let { return@withLock it }
        val creds = credentialsStore.read(accountId) ?: throw Esse3Exception(
            statusCode = HttpStatusCode.Unauthorized.value,
            errorCode = null,
            errorMessage = "No stored credentials for ${accountId.value}.",
        )
        val api = esse3Factory.create(creds, SavedPassword(accountId, creds, credentialsStore, serviceHealth, now = { clock.millis() }))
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

    /**
     * Times [block] as a session renewal of [service]: ok when it returns, the outcome of its
     * error when it throws (the error is rethrown untouched).
     */
    private inline fun <T> renewal(service: Service, block: () -> T): T =
        Telemetry.trace(Journey.SESSION_RENEW, Attr.SERVICE to service.id, block = block)

    /**
     * Mints a fresh `MoodleSession` via mobile autologin while holding `authMutexes` for
     * [account]. Updates the cached cookie and swaps it in place on [elearningApi] without
     * closing concurrent clients.
     */
    private suspend fun mintMoodleSessionLocked(
        account: Account,
        wsToken: String,
        privateToken: String?,
    ): ElearningSession {
        if (privateToken.isNullOrBlank()) {
            throw ElearningSessionRenewalException.MissingPrivateToken(
                "No Moodle private token cached for ${account.id.value}.",
            )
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

        // Timed from here: the checks above fail fast without asking Moodle anything.
        return renewal(Service.MOODLE_WEB) { renewMoodleSessionLocked(account, wsToken, privateToken) }
    }

    /** The network half of [mintMoodleSessionLocked]: the autologin and the cookie swap. */
    private suspend fun renewMoodleSessionLocked(
        account: Account,
        wsToken: String,
        privateToken: String,
    ): ElearningSession {
        val cookie = try {
            elearningAuthenticator.renewSession(wsToken, privateToken, account.learning.lmsUserId)
        } catch (e: CancellationException) {
            throw e
        } catch (e: ElearningSessionRenewalException.RateLimited) {
            val lockoutUntil = Instant.now(clock).plus(e.retryAfter)
            elearningApiMutex.withLock { elearningAutologinCooldownUntil[account.id] = lockoutUntil }
            throw e
        } catch (e: ElearningSessionRenewalException.InvalidToken) {
            throw settleElearningRefusal(account.id, wsToken, e)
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
                elearningApiFactory.create(cookie) { onElearningTokenRefused(account.id) }.also {
                    elearningApi = it
                    elearningApiAccountId = account.id
                }
            }
            targetApi to nextVersion
        }
        return ElearningSession(api, wsToken, version)
    }

    /**
     * What an autologin turned down over its token comes to. The access has ended only when
     * E-Learning is up and refuses the token once more; only then does the student sign in again.
     */
    private suspend fun settleElearningRefusal(
        accountId: AccountId,
        wsToken: String,
        refusal: ElearningSessionRenewalException.InvalidToken,
    ): ElearningSessionRenewalException {
        if (!serviceHealth.elearningAnswers(since = clock.millis())) {
            return ElearningSessionRenewalException.Failed("E-Learning is unavailable.", refusal)
        }
        val privateTokenRefused =
            (refusal.cause as? MoodleException)?.errorCode == ElearningAuthenticator.INVALID_PRIVATE_TOKEN
        if (!privateTokenRefused && !elearningRefuses(wsToken)) {
            return ElearningSessionRenewalException.Failed("E-Learning still accepts the token.", refusal)
        }
        Telemetry.breadcrumb("access_ended ${Service.MOODLE.id}")
        sessionCache.update(accountId) { if (this.wsToken == wsToken) copy(elearningEnded = true) else this }
        return refusal
    }

    /** Asks E-Learning once whether it still knows [wsToken]; throws when it doesn't tell. */
    private suspend fun elearningRefuses(wsToken: String): Boolean {
        val api = elearningApiFactory.create()
        return try {
            api.moodle.site.getSiteInfo(auth = MoodleTokenAuth(wsToken))
            false
        } catch (e: MoodleException) {
            e.errorCode == MoodleException.INVALID_TOKEN ||
                throw ElearningSessionRenewalException.Failed("E-Learning doesn't tell whether it accepts the token.", e)
        } finally {
            api.close()
        }
    }

    /** When a token was last asked about, so that a page full of refused requests asks once. */
    private val tokenChecks = ConcurrentHashMap<String, Instant>()

    /** Moodle has turned down the token of [accountId] in some request: settles whether it has ended. */
    private fun onElearningTokenRefused(accountId: AccountId) {
        scope.launch {
            val token = sessionCache.read(accountId).takeUnless { it.elearningEnded }?.wsToken ?: return@launch
            val now = Instant.now(clock)
            var isDue = false
            tokenChecks.compute(token) { _, last ->
                isDue = last == null || !now.isBefore(last.plus(TOKEN_CHECK_INTERVAL))
                if (isDue) now else last
            }
            if (!isDue) return@launch
            try {
                settleElearningRefusal(accountId, token, ElearningSessionRenewalException.InvalidToken("Moodle turned the token down."))
            } catch (e: CancellationException) {
                throw e
            } catch (_: Throwable) {
                // E-Learning didn't tell; the next refusal asks again.
            }
        }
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
        onlyIfActive: Boolean = false,
    ): Pair<ElearningApi, Long> = elearningApiMutex.withLock {
        if (onlyIfActive) check(activeAccount.value?.id == accountId) { "The account isn't the active one any more." }
        val version = elearningWebVersions[accountId] ?: 0L
        val existing = elearningApi
        if (existing != null && elearningApiAccountId == accountId) {
            if (cookie != null && existing.moodleSessionCookie == null) {
                existing.updateMoodleSessionCookie(cookie)
            }
            return@withLock existing to version
        }
        existing?.close()
        val newApi = elearningApiFactory.create(cookie) { onElearningTokenRefused(accountId) }
        elearningApi = newApi
        elearningApiAccountId = accountId
        newApi to version
    }

    private companion object {
        const val STATE_KEEP_ALIVE_MS = 5_000L
        val TOKEN_CHECK_INTERVAL: Duration = Duration.ofMinutes(1)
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

        private fun looksLikeBadCredentials(t: Throwable?): Boolean {
            var cur: Throwable? = t
            while (cur != null) {
                if (cur is Esse3Exception && cur.refusesPassword()) return true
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
