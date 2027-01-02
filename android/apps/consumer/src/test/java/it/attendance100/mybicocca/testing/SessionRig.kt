package it.attendance100.mybicocca.testing

import android.content.SharedPreferences
import androidx.datastore.preferences.core.mutablePreferencesOf
import androidx.datastore.preferences.core.stringPreferencesKey
import dagger.Lazy
import io.ktor.client.HttpClientConfig
import io.ktor.client.plugins.HttpTimeout
import io.mockk.coEvery
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.data.auth.AccountKeyedMutexes
import it.attendance100.mybicocca.data.auth.AccountWiper
import it.attendance100.mybicocca.data.auth.CareerReconciler
import it.attendance100.mybicocca.data.auth.ElearningApiFactory
import it.attendance100.mybicocca.data.auth.ElearningAuthenticator
import it.attendance100.mybicocca.data.auth.Esse3ApiFactory
import it.attendance100.mybicocca.data.auth.Esse3RateLimits
import it.attendance100.mybicocca.data.auth.ServiceHealth
import it.attendance100.mybicocca.data.auth.SessionCache
import it.attendance100.mybicocca.data.auth.SessionManager
import it.attendance100.mybicocca.data.local.account.AccountDao
import it.attendance100.mybicocca.data.local.account.AccountEntity
import it.attendance100.mybicocca.data.local.account.AccountWithCareers
import it.attendance100.mybicocca.data.local.account.CareerEntity
import it.attendance100.mybicocca.data.local.credentials.AccountCredentials
import it.attendance100.mybicocca.data.local.credentials.CredentialsStore
import it.attendance100.mybicocca.data.local.settings.ActiveAccountStore
import it.attendance100.mybicocca.data.mapper.account.toEntity
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.AccountService
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import java.time.Clock
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset

/** Rows that live as long as the test, in place of the database. */
class MemoryAccountDao(initial: List<AccountWithCareers>) : AccountDao {
    private val rows = MutableStateFlow(initial.associateBy { it.account.id })
    override fun observeAll(): Flow<List<AccountWithCareers>> = rows.map { it.values.toList() }
    override fun observeById(id: String): Flow<AccountWithCareers?> = rows.map { it[id] }
    override suspend fun getById(id: String): AccountWithCareers? = rows.value[id]
    override suspend fun findByRecordUserId(recordUserId: String): AccountWithCareers? =
        rows.value.values.firstOrNull { it.account.recordUserId == recordUserId }
    override suspend fun upsertAccount(account: AccountEntity) =
        rows.update { it + (account.id to AccountWithCareers(account, it[account.id]?.careers.orEmpty())) }
    override suspend fun upsertCareers(careers: List<CareerEntity>) = rows.update { all ->
        all.mapValues { (id, row) -> row.copy(careers = row.careers + careers.filter { it.accountId == id }) }
    }
    override suspend fun deleteCareersFor(accountId: String) =
        rows.update { all -> all.mapValues { (id, row) -> if (id == accountId) row.copy(careers = emptyList()) else row } }
    override suspend fun updateLastUsed(accountId: String, timestamp: Long) = Unit
    override suspend fun updateLastSynced(accountId: String, timestamp: Long) = rows.update { all ->
        all.mapValues { (id, row) -> if (id == accountId) row.copy(account = row.account.copy(lastSyncedAtEpochMillis = timestamp)) else row }
    }
    override suspend fun delete(accountId: String) = rows.update { it - accountId }
}

val ADA = AccountId("acc-a")
val BEA = AccountId("acc-b")

private fun accountRow(id: AccountId, lmsUserId: Int) = AccountWithCareers(
    account = AccountEntity(
        id = id.value,
        username = "${id.value}@campus.unimib.it",
        displayName = "Studente ${id.value}",
        recordUserId = "rec-${id.value}",
        personId = 1L,
        fiscalCode = null,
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
    careers = listOf(
        Career(
            id = CareerId(1),
            enrollmentTraitId = 1001L,
            programId = 1L,
            easyStaffProgramCode = "E0",
            academicYearEnrollmentId = 2024L,
            studentNumber = "900001",
            description = "Corso inventato",
            academicYear = 2024,
            status = CareerStatus.ACTIVE,
            courseTypeCode = "L2",
        ).toEntity(id),
    ),
)

/**
 * The app's own session classes with two made-up accounts, every client turned to [service].
 * What is saved outlives [start], so a second start is the app after a restart.
 */
class SessionRig(
    private val service: FakeService,
    private val timeoutMs: Long = 10_000,
    withPrivateToken: Boolean = true,
    private val configure: HttpClientConfig<*>.() -> Unit = {},
) : AutoCloseable {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    val lazyPrefs = MemoryPrefs().let { prefs -> Lazy<SharedPreferences> { prefs } }
    val activeAccountStore =
        ActiveAccountStore(MemoryDataStore(mutablePreferencesOf(stringPreferencesKey("active_account_id") to ADA.value)))
    val accountDao = MemoryAccountDao(listOf(accountRow(ADA, 101), accountRow(BEA, 202)))
    val authenticator: ElearningAuthenticator = mockk(relaxed = true)

    /** Moved on by hand, so that a minute doesn't take one. */
    @Volatile
    var clockMs = 1_000_000L

    private val clock = object : Clock() {
        override fun getZone(): ZoneId = ZoneOffset.UTC
        override fun withZone(zone: ZoneId): Clock = this
        override fun instant(): Instant = Instant.ofEpochMilli(clockMs)
    }

    val credentials get() = CredentialsStore(lazyPrefs)
    val savedTokens get() = SessionCache(lazyPrefs)
    private val seedPrivateToken = "p".repeat(64).takeIf { withPrivateToken }

    private val toService: HttpClientConfig<*>.() -> Unit = {
        toFake(service)
        install(HttpTimeout) {
            connectTimeoutMillis = timeoutMs
            socketTimeoutMillis = timeoutMs
            requestTimeoutMillis = timeoutMs
        }
        configure()
    }

    suspend fun seed() = apply {
        credentials.save(ADA, AccountCredentials("acc-a@campus.unimib.it", ADA_PASSWORD))
        credentials.save(BEA, AccountCredentials("acc-b@campus.unimib.it", BEA_PASSWORD))
        for (id in listOf(ADA, BEA)) {
            savedTokens.update(id) { copy(wsToken = "w".repeat(32), elearningPrivateToken = seedPrivateToken) }
        }
    }

    suspend fun start(): SessionManager {
        val sessions = SessionManager(
            accountDao = accountDao,
            activeAccountStore = activeAccountStore,
            credentialsStore = credentials,
            sessionCache = savedTokens,
            esse3Factory = Esse3ApiFactory(Esse3RateLimits(), toService),
            elearningApiFactory = ElearningApiFactory(toService),
            elearningAuthenticator = authenticator,
            authMutexes = AccountKeyedMutexes(),
            careerReconciler = mockk<CareerReconciler> { every { reconcile(any(), any(), any()) } returns emptyList() },
            accountWiper = mockk<AccountWiper> { coEvery { wipe(any()) } returns Unit },
            serviceHealth = ServiceHealth(toService) { clockMs },
            scope = scope,
        )
        sessions.clock = clock
        sessions.activeAccount.first { it?.id == ADA }
        return sessions
    }

    suspend fun SessionManager.ended(id: AccountId = ADA): Set<AccountService> = endedAccess(id)?.services.orEmpty()

    override fun close() = scope.cancel()

    companion object {
        const val ADA_PASSWORD = "vecchia-password"
        const val BEA_PASSWORD = "altra-password"
    }
}
