package it.attendance100.mybicocca.data.auth

import io.ktor.utils.io.ByteReadChannel
import it.attendance100.mybicocca.core.observability.Attr
import it.attendance100.mybicocca.core.observability.Journey
import it.attendance100.mybicocca.core.observability.Service
import it.attendance100.mybicocca.core.observability.Telemetry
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
import it.attendance100.mybicocca.data.elearning.ElearningApi
import it.attendance100.mybicocca.data.remote.elearning.dto.MoodleSiteInfo
import it.attendance100.mybicocca.data.remote.elearning.dto.MoodleTokenAuth
import it.attendance100.mybicocca.data.remote.esse3.api.Esse3Api
import it.attendance100.mybicocca.data.remote.esse3.dto.Esse3CacheInfo
import it.attendance100.mybicocca.data.remote.esse3.exception.Esse3Exception
import io.ktor.http.Cookie
import io.ktor.http.CookieEncoding
import it.attendance100.mybicocca.di.ApplicationScope
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountEvent
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.SignInFailure
import it.attendance100.mybicocca.domain.model.account.SignInResult
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.isOpen
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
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

/**
 * Owns every authenticated session. Persists accounts and careers at sign-in, exposes the
 * active-account and account-list streams, and builds, caches, and re-authenticates the
 * per-platform API clients: Esse3 REST (HTTP Basic plus JWT), Moodle (wstoken plus
 * `MoodleSession` cookie), and the Esse3 web portal (SSO session cookies). Per-account auth work
 * is serialized through [AccountKeyedMutexes]; each client cache is guarded by its own mutex.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@Singleton
class SessionManager @Inject constructor(
    private val accountDao: AccountDao,
    private val activeAccountStore: ActiveAccountStore,
    private val credentialsStore: CredentialsStore,
    private val sessionCache: SessionCache,
    private val esse3Factory: Esse3ApiFactory,
    private val esse3WebApiFactory: Esse3WebApiFactory,
    private val esse3WebAuthenticator: Esse3WebAuthenticator,
    private val elearningApiFactory: ElearningApiFactory,
    private val elearningAuthenticator: ElearningAuthenticator,
    private val authMutexes: AccountKeyedMutexes,
    private val careerReconciler: CareerReconciler,
    private val accountWiper: AccountWiper,
    @ApplicationScope private val scope: CoroutineScope,
) {

    private val elearningApiMutex = Mutex()

    /**
     * Single cached Moodle client for the active account. Its `MoodleSession` cookie is swapped
     * atomically in place on renewal so concurrent WS/CDN requests are never aborted, while an
     * account switch or sign-out closes the instance and builds a fresh one so cookies can never
     * cross between accounts.
     */
    private var elearningApi: ElearningApi? = null
    private var elearningApiAccountId: AccountId? = null

    /**
     * Monotonic per-account generation counter bumped whenever `MoodleSession` is minted or
     * renewed, used to deduplicate concurrent [reauthElearning] callers without recreating
     * [elearningApi]. Guarded by [elearningApiMutex].
     */
    private val elearningWebVersions = mutableMapOf<AccountId, Long>()

    /**
     * Earliest instant Moodle will accept the next `tool_mobile_get_autologin_key` request for
     * each account (6-minute server cooldown). Guarded by [elearningApiMutex].
     */
    private val elearningAutologinCooldownUntil = mutableMapOf<AccountId, Instant>()

    /**
     * System clock used for session bookkeeping and autologin cooldowns (intentionally independent
     * of the UI-pinned `AppClock` so demo builds never freeze cooldowns). Overridable in tests.
     */
    @Volatile
    internal var clock: Clock = Clock.systemUTC()

    private val esse3Apis = mutableMapOf<AccountId, Esse3Api>()
    private val esse3Mutex = Mutex()

    /**
     * Esse3 web portal clients, keyed per account, for the pages the REST API doesn't cover.
     * Each is established lazily on the first access of a feature that needs the portal and kept
     * entirely independent of the REST [esse3] / [elearning] paths, so a SAML failure here can
     * never break sign-in. Cookies are minted once via SAML and cached both in memory and in
     * [SessionCache]; callers re-log in on expiry through [reauthEsse3Web].
     */
    private val esse3WebApis = mutableMapOf<AccountId, Esse3Api>()
    private val esse3WebMutex = Mutex()

    /**
     * Account lifecycle events for the single UI consumer. A buffered [Channel] rather than a
     * replay-0 SharedFlow: it queues events emitted while nobody is collecting (app backgrounded,
     * UI not yet attached) so a [AccountEvent.RequireReauth] or career change reaches the consumer
     * when it subscribes instead of being silently dropped.
     */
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

    /**
     * Runs the Esse3 and Moodle logins in parallel and persists the account on combined
     * success; any failure closes both throwaway clients and is classified into a
     * [SignInFailure] instead of being thrown.
     *
     * The Esse3 client is built before an account id exists, so its retry callbacks await the
     * id through a deferred completed only after the account is persisted: a 401 during
     * sign-in is bad credentials, not an expired session, and must never enter the silent
     * refresh path. The Moodle client is built from the login's session cookie and adopted as
     * the cached instance once the account id is known.
     */
    suspend fun signIn(username: String, password: String): SignInResult = coroutineScope {
        if (username.isBlank() || password.isBlank()) {
            return@coroutineScope SignInResult.Failure(SignInFailure.BadCredentials)
        }

        val normalizedUsername = normalizeUsername(username)
        val tempCredentials = AccountCredentials(normalizedUsername, password)
        val accountIdDeferred = CompletableDeferred<AccountId>()
        val esse3 = buildEsse3Api(accountIdDeferred, tempCredentials)

        val esse3Deferred = async {
            runCatching {
                val session = esse3.auth.login()
                val careersDto = esse3.careers.getCareers()
                Triple(session, careersDto, courseTypeCodes(esse3))
            }
        }
        val elearningDeferred = async {
            runCatching {
                val login = elearningAuthenticator.login(normalizedUsername, password)
                val api = elearningApiFactory.create()
                val siteInfo = try {
                    api.moodle.site.getSiteInfo(auth = MoodleTokenAuth(login.wsToken))
                } catch (t: Throwable) {
                    api.close()
                    throw t
                }
                ElearningLoginOutcome(api, login.wsToken, login.privateToken, siteInfo)
            }
        }

        val esse3Result = esse3Deferred.await()
        val elearningResult = elearningDeferred.await()

        if (esse3Result.isFailure || elearningResult.isFailure) {
            // Which half failed, and how, as fixed words: the classified failure below merges them.
            breadcrumbSignInHalf("esse3", esse3Result.exceptionOrNull())
            breadcrumbSignInHalf("moodle", elearningResult.exceptionOrNull())
            esse3.close()
            elearningResult.getOrNull()?.api?.close()
            return@coroutineScope SignInResult.Failure(
                classifySignInFailure(
                    esse3Result.exceptionOrNull(),
                    elearningResult.exceptionOrNull(),
                ),
            )
        }

        val (esse3Session, esse3Careers, esse3CourseTypes) = esse3Result.getOrThrow()
        val elearning = elearningResult.getOrThrow()
        val siteInfo = elearning.siteInfo

        val academic = buildAcademicIdentity(esse3Session, esse3Careers, esse3CourseTypes)
        val learning = siteInfo.toLearningIdentity()
        val now = Instant.now(clock)
        val existing = accountDao.findByRecordUserId(academic.recordUserId)
        val accountId = existing?.let { AccountId(it.account.id) } ?: AccountId(UUID.randomUUID().toString())
        val createdAt = existing?.let { Instant.ofEpochMilli(it.account.createdAtEpochMillis) } ?: now

        val account = Account(
            id = accountId,
            username = normalizedUsername,
            displayName = composeDisplayName(esse3Session),
            academic = academic,
            learning = learning,
            createdAt = createdAt,
            lastUsedAt = now,
            lastSyncedAt = now,
        )

        accountDao.upsertAccount(account.toEntity())
        accountDao.replaceCareers(
            accountId.value,
            academic.careers.map { it.toEntity(accountId) },
        )
        credentialsStore.save(accountId, tempCredentials)
        sessionCache.update(accountId) {
            copy(
                wsToken = elearning.wsToken,
                elearningPrivateToken = elearning.privateToken,
                moodleSessionCookie = null,
                jwt = esse3Session.jwt,
            )
        }

        accountIdDeferred.complete(accountId)
        esse3Mutex.withLock {
            esse3Apis.remove(accountId)?.close()
            esse3Apis[accountId] = esse3
        }
        // Adopt the new client before activating the account so warmupElearningSilently cannot
        // race to build a duplicate ElearningApi for the same account.
        adoptElearningApi(accountId, elearning.api, resetWebSessionState = true)
        activeAccountStore.set(accountId)

        val requiresPick = academic.careers.count { it.status.isOpen } > 1
        SignInResult.Success(account, requiresCareerPick = requiresPick)
    }

    /**
     * Removes the account everywhere: cached clients, credentials, session tokens,
     * account-scoped Room data, and the account row itself. When the active account is the one
     * removed, activation falls back to the most recently used remaining account, or to the
     * signed-out state.
     */
    suspend fun signOut(accountId: AccountId) {
        authMutexes.withLock(accountId) {
            esse3Mutex.withLock {
                esse3Apis.remove(accountId)?.close()
            }
            esse3WebMutex.withLock {
                esse3WebApis.remove(accountId)?.close()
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

    /** Activates the given saved account and closes every other account's cached clients. */
    suspend fun switchAccount(accountId: AccountId) {
        accountDao.getById(accountId.value) ?: error("Account ${accountId.value} not found")
        esse3Mutex.withLock {
            val toClose = esse3Apis.filterKeys { it != accountId }
            toClose.values.forEach { it.close() }
            esse3Apis.keys.removeAll(toClose.keys)
        }
        esse3WebMutex.withLock {
            val toClose = esse3WebApis.filterKeys { it != accountId }
            toClose.values.forEach { it.close() }
            esse3WebApis.keys.removeAll(toClose.keys)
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

    /**
     * Re-fetches the careers from Esse3, replaces the cached set, stamps the last-synced time,
     * and emits the reconciliation events. Serialized per account; throws on network failure.
     */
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

    /**
     * Course-type code of each career, by career id. The careers endpoint does not return it, so
     * it is read from the transcript's career segments, which list every career of the student.
     * Esse3 leaves the code out unless the optional field is asked for by name.
     *
     * Best effort: a failure yields an empty map, which only costs the careers their degree-level
     * badge and never fails a sign-in.
     */
    private suspend fun courseTypeCodes(esse3: Esse3Api): Map<Long, String> =
        runCatching { esse3.transcript.getCareerSegments(optionalFields = COURSE_TYPE_FIELD) }
            .getOrDefault(emptyList())
            .mapNotNull { segment ->
                val id = segment.studentId ?: return@mapNotNull null
                val code = segment.courseTypeCode ?: return@mapNotNull null
                id to code
            }
            .toMap()

    /** Esse3 REST client for the active account, built and cached on first use. */
    suspend fun esse3(): Esse3Api {
        val active = activeAccount.value ?: error("No active account.")
        return esse3ForAccount(active.id)
    }

    /**
     * Esse3 web portal client for the active account, established lazily: the first use
     * reseeds from cached cookies when present and otherwise runs the SAML login and caches the
     * resulting cookies. Independent of [esse3] and [elearning].
     */
    suspend fun esse3Web(): Esse3Api {
        val active = activeAccount.value ?: error("No active account.")
        return esse3WebForAccount(active.id)
    }

    /**
     * Forces a fresh SAML login for the active account's portal session, discarding the cached
     * cookies and client. Intended for when a portal page reports the session expired: Esse3
     * bounced to the IdP.
     */
    suspend fun reauthEsse3Web(): Esse3Api {
        val active = activeAccount.value ?: error("No active account.")
        // Timed as a session renewal by the login in esse3WebForAccount, which the cleared cookies force.
        Telemetry.breadcrumb("esse3_web reauth")
        esse3WebMutex.withLock {
            esse3WebApis.remove(active.id)?.close()
        }
        sessionCache.update(active.id) { copy(esse3WebCookies = null) }
        return esse3WebForAccount(active.id)
    }

    suspend fun streamPersonPhoto(accountId: AccountId): ByteReadChannel {
        val row = accountDao.getById(accountId.value)
            ?: error("Account ${accountId.value} not found.")
        return esse3ForAccount(accountId).personalData.getPersonPhoto(row.account.personId)
    }

    /**
     * Moodle session for the active account: cached web-service tokens are reused when present,
     * otherwise a fresh login mints them. Does not eagerly mint a `MoodleSession` browser cookie;
     * callers that need browser-session pages should call [elearningWebSession].
     */
    suspend fun elearning(): ElearningSession {
        val active = activeAccount.value ?: error("No active account.")
        val cached = sessionCache.read(active.id)
        val tokens = if (cached.wsToken != null) {
            ElearningTokens(cached.wsToken, cached.moodleSessionCookie)
        } else {
            refreshElearningTokens(active.id)
        }
        val (api, version) = ensureElearningApiForAccount(active.id, tokens.moodleSessionCookie)
        return ElearningSession(api, tokens.wsToken, version)
    }

    /**
     * Moodle session guaranteed to carry a `MoodleSession` browser cookie, for the non-WS pages
     * (Kaltura video resolution and `mod_attendance` `view.php`).
     *
     * Reuses a cached cookie immediately without taking the per-account auth lock. When no cookie
     * has been minted yet (e.g. after sign-in), single-flights a single mobile autologin request
     * (`tool_mobile_get_autologin_key` → `autologin.php`) per account instead of letting every
     * caller bounce off Moodle as a guest first.
     */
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
            val (wsToken, privateToken) = if (latest.wsToken != null) {
                latest.wsToken to latest.elearningPrivateToken
            } else {
                refreshElearningTokensLocked(active.id)
            }
            mintMoodleSessionLocked(active, wsToken, privateToken)
        }
    }

    /**
     * Replaces the active account's expired `MoodleSession` cookie exclusively through Moodle's
     * mobile autologin (`tool_mobile_get_autologin_key` → `autologin.php`), with no SAML fallback
     * and without closing the shared [ElearningApi] under concurrent WS/CDN callers.
     *
     * Single-flighted per account: callers that hit the same expired cookie together wait on one
     * renewal. Passing the [stale] session lets waiting callers detect that [ElearningSession.webSessionVersion]
     * has already advanced and reuse the freshly renewed cookie immediately, instead of issuing a
     * duplicate autologin request that would trip Moodle's 6-minute rate limit.
     *
     * Respects Moodle's 6-minute per-user autologin cooldown ([ElearningAuthenticator.AUTOLOGIN_COOLDOWN]):
     * calls within the lockout window fail fast with [ElearningSessionRenewalException.RateLimited]
     * rather than hammering the server. When the private token is missing or Moodle rejects the
     * tokens, emits [AccountEvent.RequireReauth] and rethrows the typed exception.
     *
     * @param stale The session whose browser cookie expired, or null to force a renewal.
     */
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

            val (wsToken, privateToken) = if (cached.wsToken != null) {
                cached.wsToken to cached.elearningPrivateToken
            } else {
                refreshElearningTokensLocked(active.id)
            }
            mintMoodleSessionLocked(active, wsToken, privateToken)
        }
    }

    /**
     * Single-flighted per account under the auth mutexes, so concurrent callers share one SAML
     * round-trip instead of each kicking off their own.
     */
    private suspend fun esse3WebForAccount(accountId: AccountId): Esse3Api =
        authMutexes.withLock(accountId) {
            esse3WebMutex.withLock { esse3WebApis[accountId] }?.let { return@withLock it }

            val cached = sessionCache.read(accountId)
            val cookies = deserializeCookies(cached.esse3WebCookies)
                ?: run {
                    val creds = credentialsStore.read(accountId)
                        ?: error("No stored credentials for ${accountId.value}.")
                    renewal(Service.ESSE3_WEB) {
                        val fresh = esse3WebAuthenticator.login(creds.username, creds.password)
                        sessionCache.update(accountId) { copy(esse3WebCookies = serializeCookies(fresh)) }
                        fresh
                    }
                }

            val api = esse3WebApiFactory.create(cookies)
            esse3WebMutex.withLock {
                esse3WebApis.remove(accountId)?.close()
                esse3WebApis[accountId] = api
            }
            api
        }

    /**
     * Builds and caches the REST client on first use; Esse3 server-side caching is enabled in
     * the background as a best-effort optimization.
     */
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

    /**
     * The local api variable is `lateinit` so the refresh callback can call back into the very
     * client it belongs to; the lambda only fires on a real 401, by which time the field is
     * assigned. Callers that already know the account pass an already-completed deferred,
     * while sign-in completes it only once the account is persisted.
     */
    private fun buildEsse3Api(
        accountIdDeferred: Deferred<AccountId>,
        credentials: AccountCredentials,
    ): Esse3Api {
        lateinit var api: Esse3Api
        api = esse3Factory.create(
            credentials = credentials,
            refresh = {
                accountIdDeferred.takeIfCompleted()?.let { accountId ->
                    renewal(Service.ESSE3) {
                        val session = api.auth.login()
                        sessionCache.update(accountId) { copy(jwt = session.jwt) }
                    }
                }
            },
            onReauthRequired = { cause ->
                accountIdDeferred.takeIfCompleted()?.let { accountId ->
                    Telemetry.breadcrumb("require_reauth ${Service.ESSE3.id}")
                    _events.trySend(AccountEvent.RequireReauth(accountId, cause))
                }
            },
        )
        return api
    }

    private fun <T> Deferred<T>.takeIfCompleted(): T? = if (isCompleted) getCompleted() else null

    /**
     * Times [block] as a session renewal of [service]: ok when it returns, the outcome of its
     * error when it throws (the error is rethrown untouched).
     */
    private inline fun <T> renewal(service: Service, block: () -> T): T =
        Telemetry.trace(Journey.SESSION_RENEW, Attr.SERVICE to service.id, block = block)

    /** Leaves which half of a failed sign-in failed, and how, in the crash-report log. */
    private fun breadcrumbSignInHalf(half: String, error: Throwable?) {
        if (error != null) Telemetry.breadcrumb("sign_in $half ${Telemetry.outcomeOf(error).id}")
    }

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
            val error = ElearningSessionRenewalException.MissingPrivateToken(
                "No Moodle private token cached for ${account.id.value}.",
            )
            Telemetry.breadcrumb("require_reauth ${Service.MOODLE_WEB.id}")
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
            Telemetry.breadcrumb("require_reauth ${Service.MOODLE_WEB.id}")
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

    private suspend fun refreshElearningTokens(accountId: AccountId): ElearningTokens =
        authMutexes.withLock(accountId) {
            val cached = sessionCache.read(accountId)
            if (cached.wsToken != null) {
                return@withLock ElearningTokens(cached.wsToken, cached.moodleSessionCookie)
            }
            val (wsToken, _) = refreshElearningTokensLocked(accountId)
            ElearningTokens(wsToken, moodleSessionCookie = null)
        }

    private suspend fun refreshElearningTokensLocked(accountId: AccountId): Pair<String, String?> =
        renewal(Service.MOODLE) { loginElearningLocked(accountId) }

    /** The SAML re-login behind [refreshElearningTokensLocked], caching the tokens it mints. */
    private suspend fun loginElearningLocked(accountId: AccountId): Pair<String, String?> {
        val creds = credentialsStore.read(accountId)
            ?: error("No stored credentials for ${accountId.value}.")
        val login = elearningAuthenticator.login(creds.username, creds.password)
        sessionCache.update(accountId) {
            copy(
                wsToken = login.wsToken,
                elearningPrivateToken = login.privateToken,
                moodleSessionCookie = null,
            )
        }
        elearningApiMutex.withLock {
            if (elearningApiAccountId == accountId) {
                elearningApi?.updateMoodleSessionCookie(null)
            }
        }
        return login.wsToken to login.privateToken
    }

    private suspend fun warmupElearningSilently(accountId: AccountId) {
        try {
            val cached = sessionCache.read(accountId)
            if (cached.wsToken == null) {
                refreshElearningTokens(accountId)
            } else {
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

    private suspend fun adoptElearningApi(
        accountId: AccountId,
        api: ElearningApi,
        resetWebSessionState: Boolean = false,
    ) = elearningApiMutex.withLock {
        if (elearningApi !== api) elearningApi?.close()
        elearningApi = api
        elearningApiAccountId = accountId
        if (resetWebSessionState) {
            elearningWebVersions.remove(accountId)
            elearningAutologinCooldownUntil.remove(accountId)
        }
    }

    private data class ElearningLoginOutcome(
        val api: ElearningApi,
        val wsToken: String,
        val privateToken: String?,
        val siteInfo: MoodleSiteInfo,
    )

    private data class ElearningTokens(
        val wsToken: String,
        val moodleSessionCookie: String?,
    )

    private companion object {
        const val STATE_KEEP_ALIVE_MS = 5_000L
        const val DEFAULT_USERNAME_DOMAIN = "campus.unimib.it"
        const val COURSE_TYPE_FIELD = "tipoCorsoCod"

        /**
         * Appends the campus domain when the user typed only the short form (no `@`): students
         * know themselves by the short username, while the Esse3 HTTP Basic login and the
         * Elearning SAML `j_username` field expect the full e-mail form. Input that already
         * contains `@` passes through verbatim, so staff and PhD addresses on other unimib
         * subdomains keep working and what the user typed is never silently rewritten.
         */
        fun normalizeUsername(raw: String): String {
            val trimmed = raw.trim()
            return if (trimmed.contains('@')) trimmed else "$trimmed@$DEFAULT_USERNAME_DOMAIN"
        }

        /**
         * Collapses raw backend throwables into a UI-friendly [SignInFailure].
         *
         * Esse3 refuses bad credentials with an [Esse3Exception]; the Moodle login runs in the
         * app and reports them through [ElearningLoginException].
         */
        fun classifySignInFailure(esse3: Throwable?, elearning: Throwable?): SignInFailure {
            if (looksLikeBadCredentials(esse3) || looksLikeBadCredentials(elearning)) {
                return SignInFailure.BadCredentials
            }
            if (looksLikeNetworkFailure(esse3) || looksLikeNetworkFailure(elearning)) {
                return SignInFailure.NoConnection
            }
            return SignInFailure.Unknown
        }

        /**
         * Walks the cause chain for the bad-credential signatures: an [Esse3Exception] with
         * status 401 or whose message (Esse3's `retErrMsg`) mentions "credenziali", and an
         * [ElearningLoginException] flagged as bad credentials.
         */
        private fun looksLikeBadCredentials(t: Throwable?): Boolean {
            var cur: Throwable? = t
            while (cur != null) {
                if (cur is ElearningLoginException && cur.badCredentials) return true
                if (cur is Esse3Exception && (cur.statusCode == 401 || "credenziali" in cur.errorMessage.lowercase())) return true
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

        private const val COOKIE_FIELD_SEP = "\t"
        private const val COOKIE_RECORD_SEP = "\n"

        /**
         * Serializes the Esse3 web-SSO cookies one per line as
         * `name\tvalue\tdomain\tpath` — only the fields needed to re-seed the scrape client's
         * cookie jar. The persisted form is best-effort (a stale entry just triggers a fresh
         * SAML login), and the cookie names and values involved (`JSESSIONID`,
         * `_shibsession_*`) never contain tabs or newlines.
         */
        fun serializeCookies(cookies: List<Cookie>): String? {
            if (cookies.isEmpty()) return null
            return cookies.joinToString(COOKIE_RECORD_SEP) { c ->
                listOf(c.name, c.value, c.domain.orEmpty(), c.path.orEmpty())
                    .joinToString(COOKIE_FIELD_SEP)
            }
        }

        fun deserializeCookies(raw: String?): List<Cookie>? {
            if (raw.isNullOrBlank()) return null
            val cookies = raw.split(COOKIE_RECORD_SEP).mapNotNull { line ->
                val parts = line.split(COOKIE_FIELD_SEP)
                if (parts.size < 4) return@mapNotNull null
                Cookie(
                    name = parts[0],
                    value = parts[1],
                    encoding = CookieEncoding.RAW,
                    domain = parts[2].ifBlank { null },
                    path = parts[3].ifBlank { null },
                )
            }
            return cookies.ifEmpty { null }
        }
    }
}

/**
 * A ready-to-use Moodle client paired with the wstoken its web-service calls must carry and the
 * [webSessionVersion] generation of the `MoodleSession` cookie observed when the session was
 * obtained. Passing this instance back to [SessionManager.reauthElearning] lets concurrent
 * callers share a single autologin renewal.
 */
data class ElearningSession(
    val api: ElearningApi,
    val wsToken: String,
    val webSessionVersion: Long = 0L,
)
