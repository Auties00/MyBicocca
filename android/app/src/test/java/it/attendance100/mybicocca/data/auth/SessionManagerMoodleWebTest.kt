package it.attendance100.mybicocca.data.auth

import android.content.SharedPreferences
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.emptyPreferences
import androidx.datastore.preferences.core.mutablePreferencesOf
import androidx.datastore.preferences.core.stringPreferencesKey
import com.google.common.truth.Truth.assertThat
import dagger.Lazy
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import it.attendance100.mybicocca.data.elearning.ElearningApi
import it.attendance100.mybicocca.data.local.account.AccountDao
import it.attendance100.mybicocca.data.local.account.AccountEntity
import it.attendance100.mybicocca.data.local.account.AccountWithCareers
import it.attendance100.mybicocca.data.local.account.CareerEntity
import it.attendance100.mybicocca.data.local.credentials.AccountCredentials
import it.attendance100.mybicocca.data.local.credentials.CredentialsStore
import it.attendance100.mybicocca.data.local.settings.ActiveAccountStore
import it.attendance100.mybicocca.data.local.settings.CareerPickStore
import it.attendance100.mybicocca.data.remote.elearning.dto.MoodleSiteInfo
import it.attendance100.mybicocca.data.remote.elearning.exception.MoodleException
import it.attendance100.mybicocca.domain.model.account.AcademicIdentity
import it.attendance100.mybicocca.domain.model.account.AccountEvent
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.ElearningVerificationResult
import it.attendance100.mybicocca.domain.model.account.LearningIdentity
import it.attendance100.mybicocca.domain.model.account.SignInFailure
import it.attendance100.mybicocca.domain.model.account.SignInResult
import it.attendance100.mybicocca.domain.model.account.VerifiedElearningSession
import it.attendance100.mybicocca.domain.model.account.VerifiedEsse3Session
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.ZoneOffset

/**
 * Concurrency, rate-limit, and lifecycle coverage for autologin-only `MoodleSession` management
 * in [SessionManager] over real [ActiveAccountStore], [SessionCache], and [AccountKeyedMutexes]:
 * - lazy single-flight minting via [SessionManager.elearningWebSession],
 * - single-flight renewal via [SessionManager.reauthElearning] with in-place cookie rotation
 *   (never closing the shared [ElearningApi] under concurrent callers),
 * - no SAML scraping fallback when autologin fails or is rate-limited,
 * - per-account 6-minute autologin cooldown enforcement and recovery,
 * - [AccountEvent.RequireReauth] emission on missing/invalid tokens,
 * - clean client closure on [SessionManager.signOut] / [SessionManager.switchAccount],
 * - account-switch isolation during an in-flight renewal, and
 * - [CancellationException] propagation.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class SessionManagerMoodleWebTest {

    private val accountA = AccountId("acc-a")
    private val accountB = AccountId("acc-b")

    private class InMemoryPreferencesDataStore(
        initial: Preferences = emptyPreferences(),
    ) : DataStore<Preferences> {
        private val state = MutableStateFlow(initial)
        override val data: Flow<Preferences> = state
        override suspend fun updateData(transform: suspend (t: Preferences) -> Preferences): Preferences {
            val updated = transform(state.value)
            state.value = updated
            return updated
        }
    }

    private class InMemorySharedPreferences : SharedPreferences {
        private val values = mutableMapOf<String, Any?>()

        override fun getAll(): MutableMap<String, *> = values.toMutableMap()
        override fun getString(key: String?, defValue: String?): String? = values[key] as? String ?: defValue
        override fun getStringSet(key: String?, defValues: MutableSet<String>?): MutableSet<String>? = defValues
        override fun getInt(key: String?, defValue: Int): Int = values[key] as? Int ?: defValue
        override fun getLong(key: String?, defValue: Long): Long = values[key] as? Long ?: defValue
        override fun getFloat(key: String?, defValue: Float): Float = values[key] as? Float ?: defValue
        override fun getBoolean(key: String?, defValue: Boolean): Boolean = values[key] as? Boolean ?: defValue
        override fun contains(key: String?): Boolean = values.containsKey(key)
        override fun registerOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit
        override fun unregisterOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit

        override fun edit(): SharedPreferences.Editor = object : SharedPreferences.Editor {
            private val pending = mutableMapOf<String, Any?>()
            private var clearAll = false

            override fun putString(key: String?, value: String?) = apply { if (key != null) pending[key] = value }
            override fun putStringSet(key: String?, values: MutableSet<String>?) = this
            override fun putInt(key: String?, value: Int) = apply { if (key != null) pending[key] = value }
            override fun putLong(key: String?, value: Long) = apply { if (key != null) pending[key] = value }
            override fun putFloat(key: String?, value: Float) = apply { if (key != null) pending[key] = value }
            override fun putBoolean(key: String?, value: Boolean) = apply { if (key != null) pending[key] = value }
            override fun remove(key: String?) = apply { if (key != null) pending[key] = null }
            override fun clear() = apply { clearAll = true }
            override fun commit(): Boolean {
                apply()
                return true
            }

            override fun apply() {
                if (clearAll) values.clear()
                pending.forEach { (k, v) -> if (v == null) values.remove(k) else values[k] = v }
            }
        }
    }

    private class FakeAccountDao(
        initial: List<AccountWithCareers>,
    ) : AccountDao {
        private val rows = MutableStateFlow(initial.associateBy { it.account.id })

        override fun observeAll(): Flow<List<AccountWithCareers>> = rows.map { it.values.toList() }
        override fun observeById(id: String): Flow<AccountWithCareers?> = rows.map { it[id] }
        override suspend fun getById(id: String): AccountWithCareers? = rows.value[id]
        override suspend fun findByRecordUserId(recordUserId: String): AccountWithCareers? =
            rows.value.values.firstOrNull { it.account.recordUserId == recordUserId }
        override suspend fun upsertAccount(account: AccountEntity) {
            rows.update { it + (account.id to AccountWithCareers(account, it[account.id]?.careers.orEmpty())) }
        }
        override suspend fun upsertCareers(careers: List<CareerEntity>) = Unit
        override suspend fun deleteCareersFor(accountId: String) = Unit
        override suspend fun updateSelectedCareer(accountId: String, careerId: Long, timestamp: Long) = Unit
        override suspend fun updateLastUsed(accountId: String, timestamp: Long) = Unit
        override suspend fun updateLastSynced(accountId: String, timestamp: Long) = Unit
        override suspend fun delete(accountId: String) {
            rows.update { it - accountId }
        }
    }

    private class Harness(
        testScope: TestScope,
        initialActiveId: AccountId = AccountId("acc-a"),
    ) {
        val prefs = InMemorySharedPreferences()
        val sessionCache = SessionCache(Lazy { prefs })
        val accountDao = FakeAccountDao(
            listOf(
                accountRow(AccountId("acc-a"), lmsUserId = 101),
                accountRow(AccountId("acc-b"), lmsUserId = 202),
            ),
        )
        val activeAccountStore = ActiveAccountStore(
            InMemoryPreferencesDataStore(
                mutablePreferencesOf(stringPreferencesKey("active_account_id") to initialActiveId.value),
            ),
        )
        val careerPickStore = CareerPickStore(InMemoryPreferencesDataStore())
        val credentialsStore: CredentialsStore = mockk(relaxed = true) {
            coEvery { read(any()) } returns AccountCredentials("student@campus.unimib.it", "secret")
        }

        val esse3Factory: Esse3ApiFactory = mockk(relaxed = true)
        val elearningAuthenticator: ElearningAuthenticator = mockk(relaxed = true)
        val careerReconciler: CareerReconciler = mockk(relaxed = true)
        val accountWiper: AccountWiper = mockk(relaxed = true)

        val elearningApiFactory: ElearningApiFactory = mockk {
            every { create(any()) } answers {
                val initialCookie = firstArg<String?>()
                var currentCookie = initialCookie
                mockk<ElearningApi>(relaxed = true) {
                    every { moodleSessionCookie } answers { currentCookie }
                    every { updateMoodleSessionCookie(any()) } answers {
                        currentCookie = firstArg()
                    }
                }
            }
        }

        val sessionManager = SessionManager(
            accountDao = accountDao,
            activeAccountStore = activeAccountStore,
            careerPickStore = careerPickStore,
            credentialsStore = credentialsStore,
            sessionCache = sessionCache,
            esse3Factory = esse3Factory,
            elearningApiFactory = elearningApiFactory,
            elearningAuthenticator = elearningAuthenticator,
            authMutexes = AccountKeyedMutexes(),
            careerReconciler = careerReconciler,
            accountWiper = accountWiper,
            scope = testScope.backgroundScope,
        )

        var now: Instant = Instant.parse("2026-11-30T10:00:00Z")
            set(value) {
                field = value
                sessionManager.clock = Clock.fixed(value, ZoneOffset.UTC)
            }

        init {
            sessionManager.clock = Clock.fixed(now, ZoneOffset.UTC)
        }

        suspend fun seedTokens(
            accountId: AccountId,
            wsToken: String? = "w".repeat(32),
            privateToken: String? = "priv-a",
            moodleSessionCookie: String? = null,
        ) {
            sessionCache.update(accountId) {
                copy(
                    wsToken = wsToken,
                    elearningPrivateToken = privateToken,
                    moodleSessionCookie = moodleSessionCookie,
                )
            }
        }
    }

    @Test
    fun `elearning does not eagerly mint MoodleSession when cookie is null`() = runTest {
        val h = Harness(this)
        h.seedTokens(accountA)
        h.sessionManager.activeAccount.first { it?.id == accountA }

        val session = h.sessionManager.elearning()

        assertThat(session.wsToken).isEqualTo("w".repeat(32))
        assertThat(session.api.moodleSessionCookie).isNull()
        coVerify(exactly = 0) { h.elearningAuthenticator.renewSession(any(), any(), any()) }
    }

    @Test
    fun `concurrent elearningWebSession calls single-flight a single autologin and rotate cookie in place`() = runTest {
        val h = Harness(this)
        h.seedTokens(accountA)
        h.sessionManager.activeAccount.first { it?.id == accountA }

        // Pre-warm WS client so we verify its instance is reused and never closed.
        val initialWsSession = h.sessionManager.elearning()
        val gate = CompletableDeferred<String>()
        coEvery { h.elearningAuthenticator.renewSession("w".repeat(32), "priv-a", 101) } coAnswers {
            gate.await()
        }

        val waiters = List(10) { async { h.sessionManager.elearningWebSession() } }
        advanceUntilIdle()
        gate.complete("fresh-moodle-cookie")
        val results = waiters.awaitAll()

        coVerify(exactly = 1) { h.elearningAuthenticator.renewSession("w".repeat(32), "priv-a", 101) }
        assertThat(results.map { it.webSessionVersion }.distinct()).containsExactly(1L)
        assertThat(results.map { it.api }.distinct()).containsExactly(initialWsSession.api)
        assertThat(initialWsSession.api.moodleSessionCookie).isEqualTo("fresh-moodle-cookie")
        verify(exactly = 0) { initialWsSession.api.close() }
        assertThat(h.sessionCache.read(accountA).moodleSessionCookie).isEqualTo("fresh-moodle-cookie")
    }

    @Test
    fun `concurrent reauthElearning callers share one renewal without closing ElearningApi or falling back to SAML`() = runTest {
        val h = Harness(this)
        h.seedTokens(accountA, moodleSessionCookie = "expired-cookie")
        h.sessionManager.activeAccount.first { it?.id == accountA }

        val staleSession = h.sessionManager.elearningWebSession()
        val gate = CompletableDeferred<String>()
        coEvery { h.elearningAuthenticator.renewSession("w".repeat(32), "priv-a", 101) } coAnswers {
            gate.await()
        }

        val waiters = List(8) { async { h.sessionManager.reauthElearning(stale = staleSession) } }
        advanceUntilIdle()
        gate.complete("renewed-cookie")
        val results = waiters.awaitAll()

        coVerify(exactly = 1) { h.elearningAuthenticator.renewSession("w".repeat(32), "priv-a", 101) }
        assertThat(results.map { it.webSessionVersion }.distinct()).containsExactly(1L)
        assertThat(results.map { it.api }.distinct()).containsExactly(staleSession.api)
        assertThat(staleSession.api.moodleSessionCookie).isEqualTo("renewed-cookie")
        verify(exactly = 0) { staleSession.api.close() }
    }

    @Test
    fun `reauthElearning enforces 6-minute cooldown locally and allows renewal once cooldown expires`() = runTest {
        val h = Harness(this)
        h.seedTokens(accountA)
        h.sessionManager.activeAccount.first { it?.id == accountA }
        coEvery { h.elearningAuthenticator.renewSession("w".repeat(32), "priv-a", 101) } returnsMany listOf(
            "cookie-1",
            "cookie-2",
        )

        val first = h.sessionManager.elearningWebSession()
        assertThat(first.api.moodleSessionCookie).isEqualTo("cookie-1")

        // 2 minutes later: still inside the 6-minute Moodle cooldown -> fail fast without network call or SAML fallback.
        h.now = h.now.plus(Duration.ofMinutes(2))
        val rateLimited = runCatching { h.sessionManager.reauthElearning(stale = first) }.exceptionOrNull()
        assertThat(rateLimited).isInstanceOf(ElearningSessionRenewalException.RateLimited::class.java)
        assertThat((rateLimited as ElearningSessionRenewalException.RateLimited).retryAfter)
            .isEqualTo(Duration.ofMinutes(4))
        coVerify(exactly = 1) { h.elearningAuthenticator.renewSession(any(), any(), any()) }

        // After 6 minutes total: cooldown cleared -> next renewal succeeds cleanly.
        h.now = h.now.plus(Duration.ofMinutes(4))
        val second = h.sessionManager.reauthElearning(stale = first)
        assertThat(second.api.moodleSessionCookie).isEqualTo("cookie-2")
        assertThat(second.webSessionVersion).isEqualTo(2L)
        coVerify(exactly = 2) { h.elearningAuthenticator.renewSession(any(), any(), any()) }
    }

    @Test
    fun `server-reported RateLimited arms local cooldown without SAML fallback`() = runTest {
        val h = Harness(this)
        h.seedTokens(accountA)
        h.sessionManager.activeAccount.first { it?.id == accountA }
        coEvery { h.elearningAuthenticator.renewSession("w".repeat(32), "priv-a", 101) } throws
            ElearningSessionRenewalException.RateLimited("lockout", Duration.ofMinutes(6))

        val firstError = runCatching { h.sessionManager.elearningWebSession() }.exceptionOrNull()
        assertThat(firstError).isInstanceOf(ElearningSessionRenewalException.RateLimited::class.java)

        h.now = h.now.plus(Duration.ofMinutes(1))
        val secondError = runCatching { h.sessionManager.elearningWebSession() }.exceptionOrNull()
        assertThat(secondError).isInstanceOf(ElearningSessionRenewalException.RateLimited::class.java)
        assertThat((secondError as ElearningSessionRenewalException.RateLimited).retryAfter)
            .isEqualTo(Duration.ofMinutes(5))

        // Only the first call hit the server; the second short-circuited locally, and SAML was never called.
        coVerify(exactly = 1) { h.elearningAuthenticator.renewSession(any(), any(), any()) }
    }

    @Test
    fun `missing private token throws MissingPrivateToken, emits RequireReauth, and never falls back to SAML`() = runTest {
        val h = Harness(this)
        h.seedTokens(accountA, privateToken = null, moodleSessionCookie = null)
        h.sessionManager.activeAccount.first { it?.id == accountA }

        val thrown = runCatching { h.sessionManager.elearningWebSession() }.exceptionOrNull()

        assertThat(thrown).isInstanceOf(ElearningSessionRenewalException.MissingPrivateToken::class.java)
        val event = h.sessionManager.events.first()
        assertThat(event).isInstanceOf(AccountEvent.RequireReauth::class.java)
        assertThat((event as AccountEvent.RequireReauth).accountId).isEqualTo(accountA)
        coVerify(exactly = 0) { h.elearningAuthenticator.renewSession(any(), any(), any()) }
    }

    @Test
    fun `InvalidToken from autologin emits RequireReauth and never falls back to SAML`() = runTest {
        val h = Harness(this)
        h.seedTokens(accountA)
        h.sessionManager.activeAccount.first { it?.id == accountA }
        coEvery { h.elearningAuthenticator.renewSession("w".repeat(32), "priv-a", 101) } throws
            ElearningSessionRenewalException.InvalidToken("invalidtoken")

        val thrown = runCatching { h.sessionManager.elearningWebSession() }.exceptionOrNull()

        assertThat(thrown).isInstanceOf(ElearningSessionRenewalException.InvalidToken::class.java)
        val event = h.sessionManager.events.first()
        assertThat(event).isInstanceOf(AccountEvent.RequireReauth::class.java)
        assertThat((event as AccountEvent.RequireReauth).accountId).isEqualTo(accountA)
    }

    @Test
    fun `signOut and switchAccount close cached ElearningApi and clear account state`() = runTest {
        val h = Harness(this)
        h.seedTokens(accountA, wsToken = "a".repeat(32), privateToken = "priv-a")
        h.seedTokens(accountB, wsToken = "b".repeat(32), privateToken = "priv-b")
        h.sessionManager.activeAccount.first { it?.id == accountA }

        val apiA = h.sessionManager.elearning().api

        h.sessionManager.switchAccount(accountB)
        h.sessionManager.activeAccount.first { it?.id == accountB }
        verify(exactly = 1) { apiA.close() }

        val apiB = h.sessionManager.elearning().api
        assertThat(apiB).isNotSameInstanceAs(apiA)

        h.sessionManager.signOut(accountB)
        verify(exactly = 1) { apiB.close() }
    }

    @Test
    fun `switching account mid-renewal does not overwrite the newly active account's ElearningApi`() = runTest {
        val h = Harness(this)
        h.seedTokens(accountA, wsToken = "a".repeat(32), privateToken = "priv-a")
        h.seedTokens(accountB, wsToken = "b".repeat(32), privateToken = "priv-b", moodleSessionCookie = "cookie-b")
        h.sessionManager.activeAccount.first { it?.id == accountA }

        val gate = CompletableDeferred<String>()
        coEvery { h.elearningAuthenticator.renewSession("a".repeat(32), "priv-a", 101) } coAnswers {
            gate.await()
        }

        val renewalDeferred = async { runCatching { h.sessionManager.elearningWebSession() } }
        advanceUntilIdle()

        // Switch to account B and build its client while account A's autologin is still suspended.
        h.sessionManager.switchAccount(accountB)
        h.sessionManager.activeAccount.first { it?.id == accountB }
        val sessionB = h.sessionManager.elearningWebSession()
        assertThat(sessionB.api.moodleSessionCookie).isEqualTo("cookie-b")

        // Now complete account A's renewal: it must NOT overwrite account B's client cookie.
        gate.complete("cookie-a")
        val resultA = renewalDeferred.await()
        assertThat(resultA.isFailure).isTrue()
        assertThat(sessionB.api.moodleSessionCookie).isEqualTo("cookie-b")
        verify(exactly = 0) { sessionB.api.close() }
    }

    @Test
    fun `cancelling coroutine during renewSession propagates CancellationException`() = runTest {
        val h = Harness(this)
        h.seedTokens(accountA)
        h.sessionManager.activeAccount.first { it?.id == accountA }

        val started = CompletableDeferred<Unit>()
        val never = CompletableDeferred<String>()
        coEvery { h.elearningAuthenticator.renewSession("w".repeat(32), "priv-a", 101) } coAnswers {
            started.complete(Unit)
            never.await()
        }

        var caught: Throwable? = null
        val job = launch {
            try {
                h.sessionManager.elearningWebSession()
            } catch (t: Throwable) {
                caught = t
                throw t
            }
        }
        started.await()
        job.cancel()
        job.join()

        assertThat(caught).isInstanceOf(CancellationException::class.java)
    }

    @Test
    fun `verifyElearning fetches site info, closes temp client, and maps errors`() = runTest {
        val h = Harness(this)
        val okApi = mockk<ElearningApi>(relaxed = true)
        coEvery { okApi.moodle.site.getSiteInfo(auth = any()) } returns MoodleSiteInfo(
            siteName = "eLearning UniMiB",
            username = "m.rossi@campus.unimib.it",
            firstName = "Mario",
            lastName = "Rossi",
            fullName = "Mario Rossi",
            lang = "it",
            userId = 4242,
            siteUrl = "https://elearning.unimib.it",
            userPictureUrl = "",
            userIsSiteAdmin = false,
            userMaxUploadFileSize = 1024L,
            userQuota = 2048,
        )
        every { h.elearningApiFactory.create(null) } returns okApi

        val ok = h.sessionManager.verifyElearning("ws-ok", "priv-ok")
        assertThat(ok).isInstanceOf(ElearningVerificationResult.Success::class.java)
        val session = (ok as ElearningVerificationResult.Success).session
        assertThat(session.wsToken).isEqualTo("ws-ok")
        assertThat(session.privateToken).isEqualTo("priv-ok")
        assertThat(session.learning.lmsUserId).isEqualTo(4242)
        verify(exactly = 1) { okApi.close() }

        val badTokenApi = mockk<ElearningApi>(relaxed = true)
        coEvery { badTokenApi.moodle.site.getSiteInfo(auth = any()) } throws MoodleException(
            statusCode = 200,
            errorCode = MoodleException.INVALID_TOKEN,
            errorMessage = "Invalid token",
        )
        every { h.elearningApiFactory.create(null) } returns badTokenApi
        assertThat(h.sessionManager.verifyElearning("ws-bad", null))
            .isEqualTo(ElearningVerificationResult.Failure(SignInFailure.BadCredentials))
        verify(exactly = 1) { badTokenApi.close() }

        val offlineApi = mockk<ElearningApi>(relaxed = true)
        coEvery { offlineApi.moodle.site.getSiteInfo(auth = any()) } throws IOException("offline")
        every { h.elearningApiFactory.create(null) } returns offlineApi
        assertThat(h.sessionManager.verifyElearning("ws-net", null))
            .isEqualTo(ElearningVerificationResult.Failure(SignInFailure.NoConnection))
        verify(exactly = 1) { offlineApi.close() }
    }

    @Test
    fun `completeSignIn saves tokens, activates account, and marks multi-career pick pending`() = runTest {
        val h = Harness(this)
        val esse3 = VerifiedEsse3Session(
            username = "m.rossi@campus.unimib.it",
            password = "secret",
            displayName = "Mario Rossi",
            academic = AcademicIdentity(
                recordUserId = "rec-new",
                personId = 99L,
                fiscalCode = null,
                careers = listOf(
                    Career(
                        id = CareerId(1L),
                        enrollmentTraitId = 1L,
                        programId = 1L,
                        easyStaffProgramCode = "E31",
                        academicYearEnrollmentId = 1L,
                        studentNumber = "900001",
                        description = "Informatica",
                        academicYear = 2024,
                        status = CareerStatus.ACTIVE,
                    ),
                    Career(
                        id = CareerId(2L),
                        enrollmentTraitId = 2L,
                        programId = 2L,
                        easyStaffProgramCode = "F18",
                        academicYearEnrollmentId = 2L,
                        studentNumber = "900002",
                        description = "Informatica Magistrale",
                        academicYear = 2026,
                        status = CareerStatus.PROVISIONAL,
                    ),
                ),
                selectedCareerId = CareerId(1L),
            ),
            jwt = "jwt-new",
        )
        val elearning = VerifiedElearningSession(
            wsToken = "ws-new",
            privateToken = "priv-new",
            learning = LearningIdentity(
                lmsUserId = 4242,
                lmsUsername = "m.rossi@campus.unimib.it",
                locale = "it",
                isSiteAdmin = false,
                maxUploadFileSizeBytes = 1024L,
                storageQuotaBytes = 2048L,
            ),
        )

        val result = h.sessionManager.completeSignIn(esse3, elearning)
        advanceUntilIdle()

        assertThat(result).isInstanceOf(SignInResult.Success::class.java)
        val success = result as SignInResult.Success
        assertThat(success.requiresCareerPick).isTrue()
        assertThat(success.account.learning.lmsUserId).isEqualTo(4242)
        assertThat(h.activeAccountStore.activeAccountId.first()).isEqualTo(success.account.id)
        assertThat(h.careerPickStore.pendingAccountIds.first()).contains(success.account.id.value)

        val cached = h.sessionCache.read(success.account.id)
        assertThat(cached.jwt).isEqualTo("jwt-new")
        assertThat(cached.wsToken).isEqualTo("ws-new")
        assertThat(cached.elearningPrivateToken).isEqualTo("priv-new")
        coVerify {
            h.credentialsStore.save(
                success.account.id,
                AccountCredentials("m.rossi@campus.unimib.it", "secret"),
            )
        }
    }

    @Test
    fun `completeSignIn with a career picked while signing in selects it and asks for no pick`() = runTest {
        val h = Harness(this)
        fun career(id: Long) = Career(
            id = CareerId(id),
            enrollmentTraitId = id,
            programId = id,
            easyStaffProgramCode = "P$id",
            academicYearEnrollmentId = id,
            studentNumber = "90000$id",
            description = "Informatica",
            academicYear = 2024,
            status = CareerStatus.ACTIVE,
        )
        val esse3 = VerifiedEsse3Session(
            username = "m.rossi@campus.unimib.it",
            password = "secret",
            displayName = "Mario Rossi",
            academic = AcademicIdentity(
                recordUserId = "rec-picked",
                personId = 99L,
                fiscalCode = null,
                careers = listOf(career(1L), career(2L)),
                selectedCareerId = CareerId(1L),
            ),
            jwt = "jwt-new",
        )
        val elearning = VerifiedElearningSession(
            wsToken = "ws-new",
            privateToken = null,
            learning = LearningIdentity(
                lmsUserId = 4242,
                lmsUsername = "m.rossi@campus.unimib.it",
                locale = "it",
                isSiteAdmin = false,
                maxUploadFileSizeBytes = 1024L,
                storageQuotaBytes = 2048L,
            ),
        )

        val picked = h.sessionManager.completeSignIn(esse3, elearning, selectedCareerId = CareerId(2L)) as SignInResult.Success
        advanceUntilIdle()

        assertThat(picked.requiresCareerPick).isFalse()
        assertThat(picked.account.academic.selectedCareerId).isEqualTo(CareerId(2L))
        assertThat(h.careerPickStore.pendingAccountIds.first()).doesNotContain(picked.account.id.value)

        // A career that is not one of the account's is ignored.
        val unknown = h.sessionManager.completeSignIn(esse3, elearning, selectedCareerId = CareerId(9L)) as SignInResult.Success
        assertThat(unknown.requiresCareerPick).isTrue()
        assertThat(unknown.account.academic.selectedCareerId).isEqualTo(CareerId(1L))
    }

    private companion object {
        fun accountRow(id: AccountId, lmsUserId: Int): AccountWithCareers = AccountWithCareers(
            account = AccountEntity(
                id = id.value,
                username = "${id.value}@campus.unimib.it",
                displayName = "Student ${id.value}",
                recordUserId = "rec-${id.value}",
                personId = 1L,
                fiscalCode = null,
                selectedCareerId = 1L,
                lmsUserId = lmsUserId,
                lmsUsername = "${id.value}@campus.unimib.it",
                lmsLocale = "it",
                lmsIsSiteAdmin = false,
                lmsMaxUploadBytes = 0L,
                lmsStorageQuotaBytes = 0L,
                createdAtEpochMillis = 0L,
                lastUsedAtEpochMillis = 0L,
                lastSyncedAtEpochMillis = 0L,
            ),
            careers = emptyList(),
        )
    }
}
