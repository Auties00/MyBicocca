package it.attendance100.mybicocca.data.repository

import android.content.SharedPreferences
import androidx.datastore.preferences.core.mutablePreferencesOf
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import dagger.Lazy
import io.ktor.client.HttpClientConfig
import io.ktor.client.plugins.HttpTimeout
import io.mockk.mockk
import it.attendance100.mybicocca.data.coffeecapp.CoffeecAppAuth
import it.attendance100.mybicocca.data.local.account.MyBicoccaDatabase
import it.attendance100.mybicocca.data.local.credentials.CoffeecAppAccountStore
import it.attendance100.mybicocca.data.local.credentials.CompassAccountStore
import it.attendance100.mybicocca.data.local.credentials.LibraryAccountStore
import it.attendance100.mybicocca.data.local.settings.ActiveAccountStore
import it.attendance100.mybicocca.data.remote.affluences.api.AffluencesApi
import it.attendance100.mybicocca.data.remote.coffeecapp.api.CoffeecAppApi
import it.attendance100.mybicocca.data.remote.compass.api.CompassApi
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.LinkTrouble
import it.attendance100.mybicocca.domain.repository.CoffeecAppInvalidCredentialsException
import it.attendance100.mybicocca.domain.repository.LibraryNotLoggedInException
import it.attendance100.mybicocca.domain.repository.MensaInvalidCredentialsException
import it.attendance100.mybicocca.domain.repository.MensaNotLoggedInException
import it.attendance100.mybicocca.testing.Answer
import it.attendance100.mybicocca.testing.Asked
import it.attendance100.mybicocca.testing.FakeService
import it.attendance100.mybicocca.testing.MemoryDataStore
import it.attendance100.mybicocca.testing.MemoryPrefs
import it.attendance100.mybicocca.testing.NoNetwork
import it.attendance100.mybicocca.testing.page
import it.attendance100.mybicocca.testing.toFake
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.cancel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.Instant

/**
 * When the canteen, CoffeecApp and the library end a link and when they are only in trouble,
 * against a made-up service on this machine. An outage deletes nothing, an ended link loses only its
 * keys, and one account's trouble stays its own.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class EndedLinkTest {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val prefs = MemoryPrefs()
    private val lazyPrefs = Lazy<SharedPreferences> { prefs }
    private val activeAccount =
        ActiveAccountStore(MemoryDataStore(mutablePreferencesOf(stringPreferencesKey("active_account_id") to "acc-a")))
    private val compass = CompassAccountStore(lazyPrefs, activeAccount)
    private val coffee = CoffeecAppAccountStore(lazyPrefs, activeAccount)
    private val affluences = LibraryAccountStore(lazyPrefs, activeAccount)
    private lateinit var db: MyBicoccaDatabase

    @Before
    fun setUp() {
        NoNetwork.install()
        db = Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext(), MyBicoccaDatabase::class.java)
            .allowMainThreadQueries()
            .build()
    }

    @After
    fun tearDown() {
        scope.cancel()
        db.close()
    }

    private fun HttpClientConfig<*>.toService(service: FakeService) {
        toFake(service)
        install(HttpTimeout) {
            connectTimeoutMillis = 10_000
            socketTimeoutMillis = 10_000
            requestTimeoutMillis = 10_000
        }
    }

    private suspend fun until(what: String, condition: suspend () -> Boolean) =
        withTimeout(5_000) { while (!condition()) delay(20) }.also { assertWithMessage(what).that(condition()).isTrue() }

    private val outages = mapOf(
        "hang up" to Answer(hangUp = true),
        "429" to Answer(429, "{}"),
        "500" to page(500),
        "503" to page(503),
        "maintenance page" to page(200),
        "maintenance page with 401" to page(401),
        "403" to Answer(403, "{}"),
    )

    // The canteen

    private val refused = Answer(401, """{"message":"Unauthenticated."}""")
    private val menus = Answer(200, """{"data":{"Menus":[]}}""")
    private val profile = Answer(200, """{"data":{"Name":"Ada","Email":"ada@example.invalid"}}""")

    private fun canteen(service: FakeService, now: () -> Long = System::currentTimeMillis) =
        MensaRepositoryImpl(CompassApi { toService(service) }, compass, scope, now) { mockk(relaxed = true) }

    private fun canteenService(profile: (Asked) -> Answer, menus: Answer = this.menus, orders: Answer = refused) = FakeService {
        when {
            "/common/user" in it.path -> profile(it)
            "/menu/get/frontend" in it.path -> menus
            "/history" in it.path -> orders
            else -> Answer()
        }
    }

    @Test
    fun `the canteen's outages keep the link`() = runBlocking {
        compass.setSession("ada@example.invalid", "token-a", "Ada", "U-A")
        outages.filterKeys { it != "maintenance page with 401" }.forEach { (name, answer) ->
            canteenService({ answer }, menus = answer, orders = answer).use { service ->
                val repository = canteen(service)
                assertWithMessage(name).that(runCatching { repository.refreshAccountInfo() }.exceptionOrNull())
                    .isNotInstanceOf(MensaNotLoggedInException::class.java)
                assertWithMessage(name).that(runCatching { repository.getTakeawayReservations() }.exceptionOrNull())
                    .isNotInstanceOf(MensaNotLoggedInException::class.java)
            }
            assertWithMessage(name).that(compass.authToken()).isEqualTo("token-a")
            assertWithMessage(name).that(compass.hasEnded()).isFalse()
        }
    }

    @Test
    fun `a 401 of the canteen counts only while its public side answers`() = runBlocking {
        compass.setSession("ada@example.invalid", "token-a", "Ada", "U-A")
        canteenService({ page(401) }, menus = page(503)).use { service ->
            val error = runCatching { canteen(service).refreshAccountInfo() }.exceptionOrNull()
            assertThat(error).isNotNull()
            assertThat(error).isNotInstanceOf(MensaNotLoggedInException::class.java)
        }
        assertThat(compass.authToken()).isEqualTo("token-a")
    }

    @Test
    fun `a 401 on an order alone doesn't end the canteen's link`() = runBlocking {
        compass.setSession("ada@example.invalid", "token-a", "Ada", "U-A")
        canteenService({ profile }).use { service ->
            val repository = canteen(service)
            repeat(3) {
                assertThat(runCatching { repository.getTakeawayReservations() }.exceptionOrNull())
                    .isNotInstanceOf(MensaNotLoggedInException::class.java)
            }
            assertThat(service.count(path = "/common/user")).isEqualTo(1)
        }
        assertThat(compass.authToken()).isEqualTo("token-a")
    }

    @Test
    fun `an ended canteen link loses only its key`() = runBlocking {
        compass.setSession("ada@example.invalid", "token-a", "Ada", "U-A")
        canteenService({ refused }).use { service ->
            val repository = canteen(service)
            until("stored session shown") { repository.observeSession().first() != null }

            val errors = coroutineScope {
                List(4) { async(Dispatchers.Default) { runCatching { repository.getTakeawayReservations() }.exceptionOrNull() } }.awaitAll()
            }

            errors.forEach { assertThat(it).isInstanceOf(MensaNotLoggedInException::class.java) }
            // One check for all four.
            assertThat(service.count(path = "/common/user")).isEqualTo(1)
            val shown = repository.observeSession().first()
            assertThat(shown?.linkEnded).isTrue()
            assertThat(shown?.email).isEqualTo("ada@example.invalid")
            assertThat(shown?.barcode).isEqualTo("U-A")
            assertThat(repository.isLoggedIn()).isFalse()
        }
        // The next start shows the same.
        canteenService({ refused }).use { service ->
            val restarted = canteen(service)
            until("ended link shown") { restarted.observeSession().first()?.linkEnded == true }
            assertThat(service.asked).isEmpty()
        }
        compass.setSession("ada@example.invalid", "token-new", "Ada", "U-A")
        assertThat(compass.hasEnded()).isFalse()
    }

    @Test
    fun `a canteen refusal that comes after a switch stays with its account`() = runBlocking {
        compass.setSession("ada@example.invalid", "token-a", "Ada", "U-A")
        activeAccount.set(AccountId("acc-b"))
        compass.setSession("bob@example.invalid", "token-b", "Bob", "U-B")
        activeAccount.set(AccountId("acc-a"))
        canteenService({
            // The student switches while the canteen is still answering.
            runBlocking { activeAccount.set(AccountId("acc-b")) }
            refused
        }).use { service ->
            val repository = canteen(service)
            runCatching { repository.refreshAccountInfo() }

            until("the other account shown") { repository.observeSession().first()?.email == "bob@example.invalid" }
            assertThat(repository.observeSession().first()?.linkEnded).isFalse()
        }
        assertThat(compass.authToken()).isEqualTo("token-b")
        assertThat(compass.hasEnded()).isFalse()
        activeAccount.set(AccountId("acc-a"))
        assertThat(compass.authToken()).isNull()
        assertThat(compass.hasEnded()).isTrue()
    }

    @Test
    fun `only the canteen's own 401 means a wrong password`() = runBlocking {
        fun signIn(answer: Answer) = FakeService { answer }.use { service ->
            runBlocking { runCatching { canteen(service).login("ada@example.invalid", "password") }.exceptionOrNull() }
        }
        assertThat(signIn(refused)).isInstanceOf(MensaInvalidCredentialsException::class.java)
        listOf(Answer(200, """{"data":{}}"""), page(200), page(401), page(503), Answer(403, "{}")).forEach {
            assertWithMessage("${it.status} ${it.type}").that(signIn(it)).isNotInstanceOf(MensaInvalidCredentialsException::class.java)
        }
    }

    // CoffeecApp

    @Test
    fun `only CoffeecApp's own refusal means a wrong password`() = runBlocking {
        fun signIn(answer: Answer) = FakeService { answer }.use { service ->
            runBlocking { runCatching { coffeecApp(service).login("+390000000000", "password") }.exceptionOrNull() }
        }
        assertThat(signIn(Answer(401, """{"code":"InvalidCredentials"}"""))).isInstanceOf(CoffeecAppInvalidCredentialsException::class.java)
        listOf(page(400), page(401), page(503)).forEach {
            assertWithMessage("${it.status}").that(signIn(it)).isNotInstanceOf(CoffeecAppInvalidCredentialsException::class.java)
        }
    }

    private val user = Answer(200, """{"wallet":{"totalBalance":2500,"subWallets":[]}}""")

    private suspend fun coffeeSignIn(expiresIn: Long = 3_600_000) {
        coffee.saveAuth(CoffeecAppAuth("access", "refresh", "uid-a", "Bearer", System.currentTimeMillis() + expiresIn), "+390000000000")
        coffee.saveWallet(1_500)
    }

    private fun coffeecApp(service: FakeService, now: () -> Long = System::currentTimeMillis) =
        CoffeecAppRepositoryImpl(CoffeecAppApi { toService(service) }, coffee, mockk(relaxed = true), scope, now)

    @Test
    fun `an outage of CoffeecApp's renewal keeps the link`() = runBlocking {
        val lessLucky = outages + mapOf("400 page" to page(400), "401 without a code" to Answer(401, "{}"))
        lessLucky.forEach { (name, answer) ->
            coffeeSignIn(expiresIn = -1_000)
            FakeService { answer }.use { service ->
                val repository = coffeecApp(service)
                until("stored session shown") { repository.observeSession().first() != null }

                repository.refresh()

                val shown = repository.observeSession().first()
                // A refusal that doesn't say why may stay one for good, so the student hears of it.
                val trouble = if (answer.status == 400 || answer.status == 401) LinkTrouble.UNCLEAR else null
                assertWithMessage(name).that(shown?.linkTrouble).isEqualTo(trouble)
                assertWithMessage(name).that(shown?.wallet?.totalBalanceMilliEuros).isEqualTo(1_500)
                assertWithMessage(name).that(repository.isLoggedIn()).isTrue()
            }
        }
    }

    @Test
    fun `a refusal without a reason is forgotten once CoffeecApp works again`() = runBlocking {
        coffeeSignIn(expiresIn = -1_000)
        var works = false
        FakeService { if (!works) Answer(401, "{}") else if (it.path.endsWith("/oauth/token")) renewal("refresh-2") else user }.use { service ->
            val repository = coffeecApp(service)
            until("stored session shown") { repository.observeSession().first() != null }
            repository.refresh()
            assertThat(repository.observeSession().first()?.linkTrouble).isEqualTo(LinkTrouble.UNCLEAR)

            works = true
            repository.refresh()
            assertThat(repository.observeSession().first()?.linkTrouble).isNull()
            assertThat(repository.observeSession().first()?.wallet?.totalBalanceMilliEuros).isEqualTo(2_500)
        }
    }

    private fun renewal(refreshToken: String) = Answer(
        200,
        """{"access_token":"access-of-$refreshToken","refresh_token":"$refreshToken","uid":"uid-a","token_type":"Bearer","expires_in":3600}""",
    )

    /** A CoffeecApp that takes each refresh token once; [meanwhile] happens during the first renewal. */
    private fun takesEachTokenOnce(meanwhile: () -> Unit): FakeService {
        var valid = "refresh"
        var renewals = 0
        return FakeService {
            when {
                !it.path.endsWith("/oauth/token") -> user
                "refresh_token=$valid&" !in "${it.body}&" -> Answer(400, """{"error":"invalid_grant"}""")
                else -> {
                    valid = "refresh-${++renewals}"
                    if (renewals == 1) meanwhile()
                    renewal(valid)
                }
            }
        }
    }

    @Test
    fun `a renewal answered after a switch is kept for the account that asked`() = runBlocking {
        coffeeSignIn(expiresIn = -1_000)
        takesEachTokenOnce { runBlocking { activeAccount.set(AccountId("acc-b")) } }.use { service ->
            val repository = coffeecApp(service)
            repository.refresh()
            assertThat(coffee.snapshot().toAuth()).isNull()

            activeAccount.set(AccountId("acc-a"))
            assertThat(coffee.snapshot().refreshToken).isEqualTo("refresh-1")
            until("its session shown") { repository.observeSession().first()?.uid == "uid-a" }
            repository.refresh()
            assertThat(repository.observeSession().first()?.linkTrouble).isNull()
            assertThat(coffee.snapshot().ended).isFalse()
        }
    }

    @Test
    fun `a renewal is kept although the student left the page`() = runBlocking {
        coffeeSignIn(expiresIn = -1_000)
        val asked = CompletableDeferred<Unit>()
        val left = CompletableDeferred<Unit>()
        takesEachTokenOnce { asked.complete(Unit); runBlocking { left.await() } }.use { service ->
            val repository = coffeecApp(service)
            val page = scope.launch { repository.refresh() }
            asked.await()
            page.cancel()
            left.complete(Unit)

            until("new key saved") { coffee.snapshot().refreshToken == "refresh-1" }
        }
    }

    @Test
    fun `CoffeecApp's refusal after a switch ends the link of the account that asked`() = runBlocking {
        activeAccount.set(AccountId("acc-b"))
        coffee.saveAuth(CoffeecAppAuth("access-b", "refresh-b", "uid-b", "Bearer", System.currentTimeMillis() + 3_600_000), "+391111111111")
        activeAccount.set(AccountId("acc-a"))
        coffeeSignIn(expiresIn = -1_000)
        FakeService {
            if (it.path.endsWith("/oauth/token")) {
                runBlocking { activeAccount.set(AccountId("acc-b")) }
                Answer(400, """{"error":"invalid_grant"}""")
            } else user
        }.use { service ->
            val repository = coffeecApp(service)
            repository.refresh()

            until("the other account shown") { repository.observeSession().first()?.uid == "uid-b" }
            assertThat(repository.observeSession().first()?.linkTrouble).isNull()
            assertThat(coffee.snapshot().refreshToken).isEqualTo("refresh-b")
            activeAccount.set(AccountId("acc-a"))
            assertThat(coffee.snapshot().ended).isTrue()
        }
    }

    @Test
    fun `a new phone or tag confirmed after a switch doesn't end up with the other account`() = runBlocking {
        coffeeSignIn()
        suspend fun otherAccountAfter(change: suspend (CoffeecAppRepositoryImpl) -> Unit): CoffeecAppAccountStore.Snapshot {
            activeAccount.set(AccountId("acc-a"))
            FakeService {
                runBlocking { activeAccount.set(AccountId("acc-b")) }
                Answer(200, "{}")
            }.use { service -> runCatching { change(coffeecApp(service)) } }
            assertThat(activeAccount.activeAccountId.first()).isEqualTo(AccountId("acc-b"))
            return coffee.snapshot()
        }

        assertThat(otherAccountAfter { it.changePhone("+390000000001", "captcha") }.accessToken).isNull()
        assertThat(otherAccountAfter { it.linkTag("04A1B2C3", null, null) }.tagUidHex).isNull()
        assertThat(coffee.snapshot().phone).isNull()
    }

    @Test
    fun `CoffeecApp's own refusal of the renewal ends the link and keeps what was saved`() = runBlocking {
        coffeeSignIn(expiresIn = -1_000)
        FakeService { Answer(400, """{"error":"invalid_grant"}""") }.use { service ->
            val repository = coffeecApp(service)
            repeat(3) { repository.refresh() }

            val shown = repository.observeSession().first()
            assertThat(shown?.linkTrouble).isEqualTo(LinkTrouble.ENDED)
            assertThat(shown?.phone).isEqualTo("+390000000000")
            assertThat(shown?.wallet?.totalBalanceMilliEuros).isEqualTo(1_500)
            assertThat(repository.isLoggedIn()).isFalse()
            assertThat(service.count("POST", "/oauth/token")).isEqualTo(1)
        }
    }

    @Test
    fun `a CoffeecApp that refuses even new keys is asked for one renewal a minute`() = runBlocking {
        coffeeSignIn()
        var minutes = 0L
        var renewals = 0
        val start = System.currentTimeMillis()
        FakeService {
            if (it.path.endsWith("/oauth/token")) {
                renewals++
                Answer(200, """{"access_token":"access-$renewals","refresh_token":"refresh","uid":"uid-a","token_type":"Bearer","expires_in":3600}""")
            } else {
                Answer(401, """{"code":"Unauthorized"}""")
            }
        }.use { service ->
            val repository = coffeecApp(service) { start + minutes * 60_000 }
            repeat(4) { repository.refresh() }
            assertThat(renewals).isEqualTo(1)
            assertThat(repository.observeSession().first()?.linkTrouble).isEqualTo(LinkTrouble.UNCLEAR)
            assertThat(repository.isLoggedIn()).isTrue()

            minutes = 2
            repository.refresh()
            assertThat(renewals).isEqualTo(2)

            service.answer = { user }
            repository.refresh()
            assertThat(repository.observeSession().first()?.linkTrouble).isNull()
            assertThat(repository.observeSession().first()?.wallet?.totalBalanceMilliEuros).isEqualTo(2_500)
        }
    }

    // The library

    private val libraries = Answer(200, """{"data":[]}""")
    private val gone = Answer(400, """{"error":"invalid_token","errorMessage":"No user found for this token."}""")
    private val bookings = Answer(
        200,
        """{"results":[{"reservation_id":7,"resource_name":"Posto 7","site_name":"Biblioteca",
            "reservation_start_datetime":"2099-01-10T09:00:00+01:00","reservation_end_datetime":"2099-01-10T11:00:00+01:00"}]}""",
    )

    private fun library(service: FakeService) =
        LibraryRepositoryImpl(AffluencesApi { toService(service) }, db.libraryReservationDao(), affluences, mockk(relaxed = true), scope)

    private suspend fun librarySignIn(email: String = "ada@example.invalid", token: String = "token-a") {
        affluences.setApiKey("key")
        affluences.setLastCheckinAt(Instant.now())
        affluences.setSession(email, token)
    }

    private fun libraryService(own: () -> Answer, public: Answer = libraries) = FakeService {
        when {
            "/myreservations" in it.path -> own()
            "/children" in it.path -> public
            else -> Answer()
        }
    }

    @Test
    fun `the library's outages keep the link and the bookings`() = runBlocking {
        librarySignIn()
        var own = bookings
        var public = libraries
        FakeService {
            when {
                "/myreservations" in it.path -> own
                "/children" in it.path -> public
                else -> Answer()
            }
        }.use { service ->
            val repository = library(service)
            repository.refreshReservations()
            assertThat(repository.observeReservations().first()).hasSize(1)

            (outages + ("refusal during an outage" to gone)).forEach { (name, answer) ->
                own = answer
                public = page(503)
                assertWithMessage(name).that(runCatching { repository.refreshReservations() }.exceptionOrNull())
                    .isNotInstanceOf(LibraryNotLoggedInException::class.java)
                assertWithMessage(name).that(repository.isLoggedIn()).isTrue()
                assertWithMessage(name).that(repository.observeReservations().first()).hasSize(1)
            }
        }
    }

    @Test
    fun `one refusal the library doesn't repeat ends nothing`() = runBlocking {
        librarySignIn()
        var asked = 0
        libraryService({ if (asked++ == 0) gone else bookings }).use { service ->
            val repository = library(service)
            assertThat(runCatching { repository.refreshReservations() }.exceptionOrNull())
                .isNotInstanceOf(LibraryNotLoggedInException::class.java)
            assertThat(repository.isLoggedIn()).isTrue()
        }
    }

    @Test
    fun `an ended library link keeps the e-mail and the bookings`() = runBlocking {
        librarySignIn()
        var own = bookings
        libraryService({ own }).use { service ->
            val repository = library(service)
            repository.refreshReservations()
            own = gone

            assertThat(runCatching { repository.refreshReservations() }.exceptionOrNull())
                .isInstanceOf(LibraryNotLoggedInException::class.java)

            assertThat(repository.isLoggedIn()).isFalse()
            assertThat(repository.observeLinkEnded().first()).isTrue()
            assertThat(repository.observeLinkedEmail().first()).isEqualTo("ada@example.invalid")
            assertThat(repository.observeReservations().first()).hasSize(1)
        }
    }

    @Test
    fun `each account keeps its own bookings`() = runBlocking {
        librarySignIn()
        libraryService({ bookings }).use { service ->
            val repository = library(service)
            repository.refreshReservations()

            activeAccount.set(AccountId("acc-b"))
            until("nothing of the other account") { repository.observeReservations().first().isEmpty() }

            activeAccount.set(AccountId("acc-a"))
            service.answer = { page(503) }
            until("the saved bookings") { repository.observeReservations().first().size == 1 }

            repository.logout()
            assertThat(repository.observeReservations().first()).isEmpty()
            assertThat(repository.observeLinkedEmail().first()).isNull()
            assertThat(repository.observeLinkEnded().first()).isFalse()
        }
    }
}
