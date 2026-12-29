package it.attendance100.mybicocca.data.repository

import android.content.SharedPreferences
import androidx.datastore.preferences.core.mutablePreferencesOf
import androidx.datastore.preferences.core.stringPreferencesKey
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import dagger.Lazy
import io.ktor.client.HttpClientConfig
import io.ktor.client.plugins.HttpTimeout
import io.mockk.coEvery
import io.mockk.mockk
import it.attendance100.mybicocca.data.coffeecapp.CoffeecAppAuth
import it.attendance100.mybicocca.data.coffeecapp.CoffeecAppBleDispenser
import it.attendance100.mybicocca.data.local.credentials.CoffeecAppAccountStore
import it.attendance100.mybicocca.data.local.credentials.CompassAccountStore
import it.attendance100.mybicocca.data.local.settings.ActiveAccountStore
import it.attendance100.mybicocca.data.network.sendChangesOnce
import it.attendance100.mybicocca.data.remote.coffeecapp.api.CoffeecAppApi
import it.attendance100.mybicocca.data.remote.compass.api.CompassApi
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppRechargeResult
import it.attendance100.mybicocca.domain.model.coffeecapp.OfflineDispenserQr
import it.attendance100.mybicocca.domain.repository.CoffeecAppBluetoothUnavailableException
import it.attendance100.mybicocca.domain.repository.CoffeecAppDispenserException
import it.attendance100.mybicocca.domain.repository.CoffeecAppPaymentException
import it.attendance100.mybicocca.domain.repository.CoffeecAppPaymentUnclearException
import it.attendance100.mybicocca.domain.repository.MensaNotLoggedInException
import it.attendance100.mybicocca.domain.repository.MensaOrderUnclearException
import it.attendance100.mybicocca.testing.Answer
import it.attendance100.mybicocca.testing.FakeService
import it.attendance100.mybicocca.testing.MemoryDataStore
import it.attendance100.mybicocca.testing.MemoryPrefs
import it.attendance100.mybicocca.testing.NoNetwork
import it.attendance100.mybicocca.testing.page
import it.attendance100.mybicocca.testing.toFake
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppUnclear
import java.time.LocalDate
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.cancel
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Before
import org.junit.Test

/**
 * What the app makes of a canteen order, a top-up and a payment at a machine whose answer gets
 * lost, against a made-up service on this machine.
 */
class LostAnswerTest {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val prefs = MemoryPrefs()
    private val lazyPrefs = Lazy<SharedPreferences> { prefs }
    private val activeAccount =
        ActiveAccountStore(MemoryDataStore(mutablePreferencesOf(stringPreferencesKey("active_account_id") to "acc-a")))
    private val compass = CompassAccountStore(lazyPrefs, activeAccount)
    private val coffee = CoffeecAppAccountStore(lazyPrefs, activeAccount)
    private val ble = mockk<CoffeecAppBleDispenser>()
    private val day: LocalDate = LocalDate.of(2026, 12, 28)

    @Before
    fun setUp() = NoNetwork.install()

    @After
    fun tearDown() = scope.cancel()

    private val lost = mapOf(
        "hang up" to Answer(hangUp = true),
        "408" to Answer(408, ""),
        "503 with Retry-After 0" to Answer(503, "", headers = mapOf("Retry-After" to "0")),
        "500" to page(500),
        "maintenance page" to page(200),
        "too late" to Answer(waitMs = 3_000),
    )

    private fun HttpClientConfig<*>.toService(service: FakeService) {
        toFake(service)
        install(HttpTimeout) {
            connectTimeoutMillis = 1_500
            socketTimeoutMillis = 1_500
            requestTimeoutMillis = 1_500
        }
        sendChangesOnce()
    }

    // The canteen

    private fun orders(vararg orders: Pair<Int, LocalDate>) = Answer(
        200,
        orders.joinToString(",", """{"data":{"Reservations":[""", "]}}") { (id, date) ->
            """{"ID":$id,"Code":"C-$id","Date":"$date"}"""
        },
    )

    /** Orders for [day]; the service lists [before] until the order arrives and [after] from then on. */
    private fun order(answer: Answer, before: Answer, after: Answer): Pair<Result<Pair<Int?, String?>>, Int> {
        var ordered = false
        return FakeService {
            when {
                "/history" in it.path -> if (ordered) after else before
                "/invio_prenotazione" in it.path -> answer.also { ordered = true }
                else -> Answer()
            }
        }.use { service ->
            runBlocking {
                compass.setSession("ada@example.invalid", "token-a", "Ada", "U-A")
                val repository = MensaRepositoryImpl(CompassApi { toService(service) }, compass, scope) { mockk(relaxed = true) }
                val result = runCatching { repository.submitTakeawayOrder(1, 1, 1, 1, day, null, mapOf(1 to 1), null) }
                result to service.count("POST", "/invio_prenotazione")
            }
        }
    }

    @Test
    fun `an order whose answer is lost is found among the orders`() {
        lost.forEach { (name, answer) ->
            val (result, sent) = order(answer, before = orders(7 to day), after = orders(7 to day, 8 to day))
            assertWithMessage(name).that(result.getOrNull()).isEqualTo(8 to "C-8")
            assertWithMessage(name).that(sent).isEqualTo(1)
        }
    }

    @Test
    fun `an order that is not among the orders is unclear, never sent again`() {
        lost.forEach { (name, answer) ->
            val (result, sent) = order(answer, before = orders(7 to day), after = orders(7 to day))
            assertWithMessage(name).that(result.exceptionOrNull()).isInstanceOf(MensaOrderUnclearException::class.java)
            assertWithMessage(name).that(sent).isEqualTo(1)
        }
    }

    @Test
    fun `only a new order for the same day counts as this one`() {
        val hangUp = Answer(hangUp = true)
        val otherDay = order(hangUp, before = orders(), after = orders(8 to day.plusDays(1))).first
        val unknownBefore = order(hangUp, before = page(500), after = orders(8 to day)).first

        assertThat(otherDay.exceptionOrNull()).isInstanceOf(MensaOrderUnclearException::class.java)
        assertThat(unknownBefore.exceptionOrNull()).isInstanceOf(MensaOrderUnclearException::class.java)
    }

    /** Orders three times without an answer; [listed] is what the list holds after that many were sent. */
    private fun threeOrders(listed: List<Answer>): List<Boolean> {
        var sent = 0
        return FakeService {
            when {
                "/history" in it.path -> listed[sent]
                "/invio_prenotazione" in it.path -> Answer(hangUp = true).also { sent++ }
                else -> Answer()
            }
        }.use { service ->
            runBlocking {
                compass.setSession("ada@example.invalid", "token-a", "Ada", "U-A")
                val repository = MensaRepositoryImpl(CompassApi { toService(service) }, compass, scope) { mockk(relaxed = true) }
                List(listed.size - 1) {
                    val result = runCatching { repository.submitTakeawayOrder(1, 1, 1, 1, day, null, mapOf(1 to 1), null) }
                    if (result.isFailure) assertThat(result.exceptionOrNull()).isInstanceOf(MensaOrderUnclearException::class.java)
                    result.isSuccess
                }
            }
        }
    }

    @Test
    fun `an older order that arrives late is not taken for this one`() {
        // The first order shows up only after the second one, which is still missing, went out.
        assertThat(threeOrders(listOf(orders(), orders(), orders(8 to day), orders(8 to day, 9 to day))))
            .containsExactly(false, false, false).inOrder()
    }

    @Test
    fun `once the older order is in the list the next one is recognised again`() {
        var reads = 0
        var sent = 0
        FakeService {
            when {
                // Empty around the first order; then the first has arrived, then the second as well.
                "/history" in it.path -> when {
                    reads++ < 2 -> orders()
                    sent < 2 -> orders(8 to day)
                    else -> orders(8 to day, 9 to day)
                }
                "/invio_prenotazione" in it.path -> Answer(hangUp = true).also { sent++ }
                else -> Answer()
            }
        }.use { service ->
            runBlocking {
                compass.setSession("ada@example.invalid", "token-a", "Ada", "U-A")
                val repository = MensaRepositoryImpl(CompassApi { toService(service) }, compass, scope) { mockk(relaxed = true) }
                suspend fun order() = runCatching { repository.submitTakeawayOrder(1, 1, 1, 1, day, null, mapOf(1 to 1), null) }
                assertThat(order().exceptionOrNull()).isInstanceOf(MensaOrderUnclearException::class.java)
                assertThat(order().getOrNull()).isEqualTo(9 to "C-9")
            }
        }
    }

    @Test
    fun `an order is seen through when the app's window closes, and an older one never passes for the next`() {
        var sent = 0
        FakeService {
            when {
                "/history" in it.path -> if (sent < 2) orders() else orders(8 to day)
                "/invio_prenotazione" in it.path -> Answer(hangUp = true, waitMs = 600).also { sent++ }
                else -> Answer()
            }
        }.use { service ->
            runBlocking {
                compass.setSession("ada@example.invalid", "token-a", "Ada", "U-A")
                val repository = MensaRepositoryImpl(CompassApi { toService(service) }, compass, scope) { mockk(relaxed = true) }
                suspend fun order() = repository.submitTakeawayOrder(1, 1, 1, 1, day, null, mapOf(1 to 1), null)
                val closed = scope.launch { runCatching { order() } }
                while (sent == 0) delay(20)
                closed.cancelAndJoin()

                // The order of the closed window arrives during the next one.
                assertThat(runCatching { order() }.exceptionOrNull()).isInstanceOf(MensaOrderUnclearException::class.java)
                assertThat(service.count("POST", "/invio_prenotazione")).isEqualTo(2)
            }
        }
    }

    @Test
    fun `an order that was answered isn't taken for an older one without an answer`() {
        var sent = 0
        FakeService {
            when {
                // The second is order 8; the first arrives as 9 only while the third goes out.
                "/history" in it.path -> listOf(orders(), orders(), orders(8 to day), orders(8 to day, 9 to day))[sent]
                "/invio_prenotazione" in it.path -> {
                    sent++
                    if (sent == 2) Answer(200, """{"status":"success","reservation_id":8,"code":"C-8"}""") else Answer(hangUp = true)
                }
                else -> Answer()
            }
        }.use { service ->
            runBlocking {
                compass.setSession("ada@example.invalid", "token-a", "Ada", "U-A")
                val repository = MensaRepositoryImpl(CompassApi { toService(service) }, compass, scope) { mockk(relaxed = true) }
                val results = List(3) { runCatching { repository.submitTakeawayOrder(1, 1, 1, 1, day, null, mapOf(1 to 1), null) } }
                assertThat(results.map { it.isSuccess }).containsExactly(false, true, false).inOrder()
                assertThat(results.last().exceptionOrNull()).isInstanceOf(MensaOrderUnclearException::class.java)
            }
        }
    }

    @Test
    fun `an order never goes out on the account switched to meanwhile`() {
        val service = FakeService { Answer() }
        service.answer = {
            if ("/history" in it.path) runBlocking { compass.setSession("bob@example.invalid", "token-b", "Bob", "U-B") }
            if ("/history" in it.path) orders() else Answer(hangUp = true)
        }
        service.use {
            runBlocking {
                compass.setSession("ada@example.invalid", "token-a", "Ada", "U-A")
                val repository = MensaRepositoryImpl(CompassApi { toService(service) }, compass, scope) { mockk(relaxed = true) }
                val result = runCatching { repository.submitTakeawayOrder(1, 1, 1, 1, day, null, mapOf(1 to 1), null) }
                assertThat(result.exceptionOrNull()).isInstanceOf(MensaNotLoggedInException::class.java)
                assertThat(service.count("POST", "/invio_prenotazione")).isEqualTo(0)
                // Bob stays signed in.
                assertThat(compass.authToken()).isEqualTo("token-b")
            }
        }
    }

    /** The app's canteen as it is after a start, with what is saved. */
    private fun canteen(service: FakeService) =
        MensaRepositoryImpl(CompassApi { toService(service) }, CompassAccountStore(lazyPrefs, activeAccount), scope) { mockk(relaxed = true) }

    private suspend fun MensaRepositoryImpl.order() = submitTakeawayOrder(1, 1, 1, 1, day, null, mapOf(1 to 1), null)

    @Test
    fun `an order the app was closed on is told at the next start, until the student knows`() {
        FakeService { if ("/history" in it.path) orders() else Answer(hangUp = true, waitMs = 1_200) }.use { service ->
            runBlocking {
                compass.setSession("ada@example.invalid", "token-a", "Ada", "U-A")
                val closed = canteen(service)
                scope.launch { runCatching { closed.order() } }
                while (service.count("POST", "/invio_prenotazione") == 0) delay(20)
                // It is still on its way, so there is nothing to tell yet.
                assertThat(closed.observeUnclearOrder().first()).isFalse()

                val next = canteen(service)
                withTimeout(5_000) { next.observeUnclearOrder().first { it } }
                compass.setSession("bob@example.invalid", "token-b", "Bob", "U-B")
                assertThat(canteen(service).run { withTimeoutOrNull(500) { observeUnclearOrder().first { it } } }).isNull()

                compass.setSession("ada@example.invalid", "token-a", "Ada", "U-A")
                next.unclearOrderTold()
                assertThat(next.observeUnclearOrder().first()).isFalse()
                assertThat(canteen(service).run { withTimeoutOrNull(500) { observeUnclearOrder().first { it } } }).isNull()
            }
        }
    }

    @Test
    fun `an order from before a restart that arrives late doesn't pass for the next one`() {
        var sent = 0
        FakeService {
            when {
                "/history" in it.path -> if (sent < 2) orders() else orders(8 to day)
                "/invio_prenotazione" in it.path -> Answer(hangUp = true).also { sent++ }
                else -> Answer()
            }
        }.use { service ->
            runBlocking {
                compass.setSession("ada@example.invalid", "token-a", "Ada", "U-A")
                val before = canteen(service)
                assertThat(runCatching { before.order() }.exceptionOrNull()).isInstanceOf(MensaOrderUnclearException::class.java)
                before.unclearOrderTold()
                assertThat(runCatching { canteen(service).order() }.exceptionOrNull()).isInstanceOf(MensaOrderUnclearException::class.java)
            }
        }
    }

    @Test
    fun `an order that is known to have arrived, or to have been refused, leaves nothing behind`() {
        val before = prefs.keys()
        order(Answer(200, """{"status":"success","reservation_id":8,"code":"C-8"}"""), before = orders(), after = orders(8 to day))
        order(Answer(hangUp = true), before = orders(), after = orders(8 to day))
        order(Answer(422, """{"message":"Turno al completo"}"""), before = orders(), after = orders())
        order(Answer(200, """{"status":"error"}"""), before = orders(), after = orders())
        assertThat((prefs.keys() - before).filter { "unanswered" in it }).isEmpty()

        order(Answer(hangUp = true), before = orders(), after = orders())
        assertThat(prefs.keys()).contains("compass:unanswered")
        runBlocking { compass.clearAccount(AccountId("acc-a")) }
        assertThat(prefs.keys()).contains("compass:unanswered")
        runBlocking { CompassAccountStore(lazyPrefs, activeAccount).clearAccount(AccountId("acc-a")) }
        assertThat(prefs.keys()).doesNotContain("compass:unanswered")
    }

    @Test
    fun `a refused order stays a refusal`() {
        val refused = Answer(422, """{"message":"Turno al completo"}""")
        val (result, sent) = order(refused, before = orders(), after = orders())

        assertThat(result.exceptionOrNull()).isNotNull()
        assertThat(result.exceptionOrNull()).isNotInstanceOf(MensaOrderUnclearException::class.java)
        assertThat(sent).isEqualTo(1)
    }

    // CoffeecApp

    private fun balance(milliEuros: Long) =
        Answer(200, """{"wallet":{"totalBalance":$milliEuros,"subWallets":[{"id":"w1","type":"x","balance":$milliEuros}]}}""")

    private fun <T> withCoffeecApp(
        payment: (sentBefore: Int) -> Answer,
        before: Answer,
        after: Answer,
        block: suspend CoffeecAppRepositoryImpl.() -> T,
    ): Pair<Result<T>, FakeService> {
        var sent = 0
        val service = FakeService {
            when {
                it.path.endsWith("/info") -> if (sent > 0) after else before
                it.method == "POST" -> payment(sent++)
                else -> Answer(200, "[]")
            }
        }
        return service.use {
            runBlocking {
                coffee.saveAuth(
                    CoffeecAppAuth("access", "refresh", "uid-a", "Bearer", System.currentTimeMillis() + 3_600_000),
                    "+390000000000",
                )
                val repository = CoffeecAppRepositoryImpl(CoffeecAppApi { toService(service) }, coffee, ble, scope)
                runCatching { repository.block() } to service
            }
        }
    }

    @Test
    fun `a top-up whose answer is lost is done when the balance grew by it`() {
        lost.forEach { (name, answer) ->
            val (result, service) = withCoffeecApp({ answer }, balance(1_000), balance(6_000)) { rechargeWithCard("card", 5_000) }
            assertWithMessage(name).that(result.getOrNull()).isEqualTo(CoffeecAppRechargeResult.Completed)
            assertWithMessage(name).that(service.count("POST", "/wallets/recharge")).isEqualTo(1)
        }
    }

    @Test
    fun `a top-up the balance doesn't show is unclear, never sent again`() {
        val balances = mapOf("same" to balance(1_000), "less" to balance(500), "unknown" to page(503))
        lost.forEach { (name, answer) ->
            balances.forEach { (after, balance) ->
                val (result, service) = withCoffeecApp({ answer }, balance(1_000), balance) { rechargeWithCard("card", 5_000) }
                assertWithMessage("$name, balance $after").that(result.exceptionOrNull())
                    .isInstanceOf(CoffeecAppPaymentUnclearException::class.java)
                assertWithMessage("$name, balance $after").that(service.count("POST", "/wallets/recharge")).isEqualTo(1)
            }
        }
    }

    /** Tops up by 5 euros without an answer, but for the one [answered], as often as there are [balances]: before and after each. */
    private fun topUps(vararg balances: Pair<Long, Long>, answered: Int? = null): List<Boolean> {
        var sent = 0
        var asked = 0
        return FakeService {
            when {
                it.path.endsWith("/info") -> balance(if (asked < sent) balances[sent - 1].second else balances[asked].first)
                it.method == "POST" ->
                    if (sent++ == answered) Answer(200, """{"status":"succeeded","transactionId":"tx"}""") else Answer(hangUp = true)
                else -> Answer(200, "[]")
            }
        }.use { service ->
            runBlocking {
                coffee.saveAuth(
                    CoffeecAppAuth("access", "refresh", "uid-a", "Bearer", System.currentTimeMillis() + 3_600_000),
                    "+390000000000",
                )
                val repository = CoffeecAppRepositoryImpl(CoffeecAppApi { toService(service) }, coffee, ble, scope)
                List(balances.size) {
                    val result = runCatching { repository.rechargeWithCard("card", 5_000) }
                    if (result.isFailure) assertThat(result.exceptionOrNull()).isInstanceOf(CoffeecAppPaymentUnclearException::class.java)
                    asked++
                    result.isSuccess
                }
            }
        }
    }

    @Test
    fun `an older top-up of the same amount that arrives late is not taken for this one`() {
        assertThat(topUps(1_000L to 1_000L, 1_000L to 6_000L, 6_000L to 11_000L)).containsExactly(false, false, false).inOrder()
    }

    @Test
    fun `once the older top-up is in the balance the next one is recognised again`() {
        assertThat(topUps(1_000L to 1_000L, 6_000L to 11_000L)).containsExactly(false, true).inOrder()
    }

    @Test
    fun `a top-up that was answered isn't taken for an older one without an answer`() {
        // The second brings the balance the first would have brought; the first arrives during the third.
        assertThat(topUps(1_000L to 1_000L, 1_000L to 6_000L, 6_000L to 11_000L, answered = 1))
            .containsExactly(false, true, false).inOrder()
    }

    /** The app's CoffeecApp as it is after a start, with what is saved. */
    private fun coffeecApp(service: FakeService) =
        CoffeecAppRepositoryImpl(CoffeecAppApi { toService(service) }, CoffeecAppAccountStore(lazyPrefs, activeAccount), ble, scope)

    private suspend fun signInToCoffeecApp() = coffee.saveAuth(
        CoffeecAppAuth("access", "refresh", "uid-a", "Bearer", System.currentTimeMillis() + 3_600_000),
        "+390000000000",
    )

    @Test
    fun `a top-up and a payment the app was closed on are told at the next start, until the student knows`() {
        val topUp = CoffeecAppUnclear("uid-a", CoffeecAppUnclear.Kind.TopUp)
        val payment = CoffeecAppUnclear("uid-a", CoffeecAppUnclear.Kind.MachinePayment)
        coEvery { ble.authorize(any(), any()) } coAnswers { secondArg<suspend () -> Unit>()() }
        FakeService { if (it.method == "POST") Answer(hangUp = true, waitMs = 1_200) else balance(1_000) }.use { service ->
            runBlocking {
                signInToCoffeecApp()
                val closed = coffeecApp(service)
                scope.launch { runCatching { closed.rechargeWithCard("card", 5_000) } }
                while (service.count("POST", "/wallets/recharge") == 0) delay(20)
                scope.launch { runCatching { closed.offlineDispense(qr) {} } }
                while (service.count("POST", "/offline") == 0) delay(20)
                assertThat(closed.observeUnclear().first()).isEmpty()

                val next = coffeecApp(service)
                assertThat(next.observeUnclear().first()).containsExactly(topUp, payment).inOrder()
                next.unclearTold(topUp)
                assertThat(next.observeUnclear().first()).containsExactly(payment)
                assertThat(coffeecApp(service).observeUnclear().first()).containsExactly(payment)
            }
        }
    }

    @Test
    fun `a top-up from before a restart that arrives late doesn't pass for the next one`() {
        var sent = 0
        FakeService {
            if (it.method == "POST") Answer(hangUp = true).also { sent++ } else balance(if (sent < 2) 1_000 else 6_000)
        }.use { service ->
            runBlocking {
                signInToCoffeecApp()
                repeat(2) {
                    val result = runCatching { coffeecApp(service).rechargeWithCard("card", 5_000) }
                    assertWithMessage("$it").that(result.exceptionOrNull()).isInstanceOf(CoffeecAppPaymentUnclearException::class.java)
                }
            }
        }
    }

    @Test
    fun `a payment that is known to be done, or refused, leaves nothing behind`() {
        payAtMachine(Answer(200, """{"transactionId":"tx"}"""))
        payAtMachine(Answer(402, """{"code":"LowBalance"}"""))
        withCoffeecApp({ Answer(hangUp = true) }, balance(1_000), balance(6_000)) { rechargeWithCard("card", 5_000) }
        assertThat(prefs.keys()).doesNotContain("coffeecapp:unanswered")

        payAtMachine(Answer(200, """{"transactionId":"tx"}"""), machineFails = true)
        assertThat(prefs.keys()).contains("coffeecapp:unanswered")
    }

    @Test
    fun `a refused top-up stays a refusal`() {
        val refused = Answer(402, """{"code":"CardDeclined"}""")
        val (result, _) = withCoffeecApp({ refused }, balance(1_000), balance(1_000)) { rechargeWithCard("card", 5_000) }

        assertThat(result.exceptionOrNull()).isInstanceOf(CoffeecAppPaymentException::class.java)
    }

    @Test
    fun `the confirmation after the bank's page is looked up the same way`() {
        val toVerify = Answer(200, """{"status":"not_verified","nextOperation":"retry","transactionId":"tx","url":"https://bank.invalid"}""")
        fun confirm(after: Answer) = withCoffeecApp(
            { sentBefore -> if (sentBefore == 0) toVerify else Answer(hangUp = true) }, balance(1_000), after,
        ) {
            val asked = rechargeWithCard("card", 5_000) as CoffeecAppRechargeResult.RequiresVerification
            confirmCardRecharge(asked.transactionId)
        }

        assertThat(confirm(balance(6_000)).first.isSuccess).isTrue()
        val (unclear, service) = confirm(balance(1_000))
        assertThat(unclear.exceptionOrNull()).isInstanceOf(CoffeecAppPaymentUnclearException::class.java)
        assertThat(service.count("POST", "/wallets/recharge")).isEqualTo(2)
    }

    private val qr = OfflineDispenserQr(1, "M-1", "tx", "Macchina", 50, "EUR", 0)

    private fun payAtMachine(answer: Answer, machineFails: Boolean = false): Pair<Result<Any>, Int> {
        coEvery { ble.authorize(any(), any()) } coAnswers {
            secondArg<suspend () -> Unit>()()
            if (machineFails) throw CoffeecAppBluetoothUnavailableException("The machine went out of reach.")
        }
        val (result, service) = withCoffeecApp({ answer }, balance(1_000), balance(1_000)) { offlineDispense(qr) {} }
        return result to service.count("POST", "/offline")
    }

    @Test
    fun `a payment at a machine whose answer is lost is unclear, never sent again`() {
        lost.forEach { (name, answer) ->
            val (result, sent) = payAtMachine(answer)
            assertWithMessage(name).that(result.exceptionOrNull()).isInstanceOf(CoffeecAppPaymentUnclearException::class.java)
            assertWithMessage(name).that(sent).isEqualTo(1)
        }
    }

    @Test
    fun `a recorded payment the machine never heard of is unclear, not failed`() {
        val (result, _) = payAtMachine(Answer(200, """{"transactionId":"tx"}"""), machineFails = true)

        assertThat(result.exceptionOrNull()).isInstanceOf(CoffeecAppPaymentUnclearException::class.java)
    }

    @Test
    fun `a second payment doesn't go out while one is on its way`() {
        coEvery { ble.authorize(any(), any()) } coAnswers { secondArg<suspend () -> Unit>()() }
        val (results, service) = withCoffeecApp({ Answer(200, """{"transactionId":"tx"}""", waitMs = 600) }, balance(1_000), balance(1_000)) {
            coroutineScope {
                val first = async(Dispatchers.Default) { runCatching { offlineDispense(qr) {} } }
                delay(200)
                val second = runCatching { offlineDispense(qr) {} }
                val later = first.await().let { runCatching { offlineDispense(qr) {} } }
                listOf(first.await(), second, later).map { it.isSuccess }
            }
        }
        assertThat(results.getOrThrow()).containsExactly(true, false, true).inOrder()
        assertThat(service.count("POST", "/offline")).isEqualTo(2)
    }

    @Test
    fun `a payment that was refused, or never sent, stays a failure`() {
        val (refused, _) = payAtMachine(Answer(402, """{"code":"LowBalance"}"""))
        assertThat(refused.exceptionOrNull()).isInstanceOf(CoffeecAppDispenserException::class.java)

        coEvery { ble.authorize(any(), any()) } throws CoffeecAppBluetoothUnavailableException("Not found.")
        val (neverSent, service) = withCoffeecApp({ Answer() }, balance(1_000), balance(1_000)) { offlineDispense(qr) {} }
        assertThat(neverSent.exceptionOrNull()).isInstanceOf(CoffeecAppBluetoothUnavailableException::class.java)
        assertThat(service.count("POST", "/offline")).isEqualTo(0)
    }
}
