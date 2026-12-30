package it.attendance100.mybicocca.data.auth

import android.content.Context
import androidx.work.ListenableWorker
import androidx.work.WorkerParameters
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import io.ktor.client.HttpClientConfig
import io.ktor.client.engine.okhttp.OkHttpConfig
import io.mockk.coEvery
import io.mockk.mockk
import it.attendance100.mybicocca.data.local.credentials.CredentialsStore
import it.attendance100.mybicocca.data.notification.UniversityNotificationRefreshWorker
import it.attendance100.mybicocca.data.remote.esse3.dto.Esse3ExamSessionEnrollmentParameters
import it.attendance100.mybicocca.data.remote.esse3.exception.Esse3Exception
import it.attendance100.mybicocca.domain.model.account.AccountService
import it.attendance100.mybicocca.domain.model.account.Esse3VerificationResult
import it.attendance100.mybicocca.domain.model.account.SignInAgainResult
import it.attendance100.mybicocca.domain.model.account.SignInFailure
import it.attendance100.mybicocca.domain.repository.ExamRepository
import it.attendance100.mybicocca.domain.repository.TaxRepository
import it.attendance100.mybicocca.testing.ADA
import it.attendance100.mybicocca.testing.Answer
import it.attendance100.mybicocca.testing.Asked
import it.attendance100.mybicocca.testing.BEA
import it.attendance100.mybicocca.testing.FakeService
import it.attendance100.mybicocca.testing.NoNetwork
import it.attendance100.mybicocca.testing.SessionRig
import it.attendance100.mybicocca.testing.SessionRig.Companion.ADA_PASSWORD
import it.attendance100.mybicocca.testing.SessionRig.Companion.BEA_PASSWORD
import it.attendance100.mybicocca.testing.page
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.junit.Before
import org.junit.Test
import java.net.InetAddress
import java.net.Socket
import java.net.SocketAddress
import java.util.concurrent.atomic.AtomicInteger
import javax.net.SocketFactory

/** How often a saved Esse3 password leaves the phone, against a made-up Esse3 on this machine. */
class SavedPasswordTest {

    @Before
    fun setUp() = NoNetwork.install()

    private val refused = Answer(401, """{"retCode":-1,"retErrMsg":"Credenziali non valide"}""")
    private val careers = Answer(200, """[{"stuId":1,"matId":1001}]""")
    private val session = Answer(200, """{"user":{"userId":"rec-acc-a","persId":1,"nome":"Ada","cognome":"Prova"},"jwt":"j"}""")

    private val Asked.isHealthCheck get() = "/offerta-service-v1/offerte" in path
    private val Asked.isSignIn get() = path.endsWith("/login")

    /** An Esse3 that is up and accepts only [accepted]. */
    private fun esse3(vararg accepted: String): (Asked) -> Answer = {
        when {
            it.isHealthCheck -> Answer(200, "[]")
            it.password !in accepted -> refused
            it.isSignIn -> session
            else -> careers
        }
    }

    private fun FakeService.sent(password: String) = synchronized(asked) { asked.count { it.password == password } }

    private fun withRig(
        answer: (Asked) -> Answer,
        timeoutMs: Long = 10_000,
        block: suspend SessionRig.(FakeService) -> Unit,
    ) = FakeService(answer).use { service ->
        SessionRig(service, timeoutMs).use { rig -> runBlocking { rig.seed().block(service) } }
    }

    private suspend fun SessionManager.readCareers() = runCatching { esse3().careers.getCareers() }

    @Test
    fun `a refused password leaves twice, whatever asks for it and also after a restart`() = withRig(esse3()) { service ->
        val sessions = start()
        val results = coroutineScope { List(8) { async(Dispatchers.Default) { sessions.readCareers() } }.awaitAll() }
        repeat(3) { sessions.readCareers() }

        results.forEach { assertThat((it.exceptionOrNull() as Esse3Exception).statusCode).isEqualTo(401) }
        assertThat(service.sent(ADA_PASSWORD)).isEqualTo(2)
        assertThat(sessions.ended()).containsExactly(AccountService.ESSE3)

        val afterRestart = start()
        repeat(3) { afterRestart.readCareers() }
        assertThat(service.sent(ADA_PASSWORD)).isEqualTo(2)
        assertThat(afterRestart.ended()).containsExactly(AccountService.ESSE3)
    }

    /** How often a password changed after [pauseMs] without a request leaves with twelve at once. */
    private fun sentAfterChange(pauseMs: Long): Int {
        var changed = false
        var sent = 0
        withRig({
            when {
                !changed -> esse3(ADA_PASSWORD)(it)
                it.isHealthCheck -> Answer(200, "[]")
                // Slow enough for the twelve to overlap.
                else -> Answer(401, "{}", waitMs = 200)
            }
        }) { service ->
            val sessions = start()
            assertThat(sessions.readCareers().isSuccess).isTrue()
            // The client's own first call may still be on its way.
            delay(300)
            val before = service.sent(ADA_PASSWORD)

            changed = true
            clockMs += pauseMs
            coroutineScope { List(12) { async(Dispatchers.Default) { sessions.readCareers() } }.awaitAll() }
                .forEach { assertThat(it.isFailure).isTrue() }
            assertThat(sessions.ended()).containsExactly(AccountService.ESSE3)
            sent = service.sent(ADA_PASSWORD) - before
        }
        return sent
    }

    @Test
    fun `a password changed a moment after it was accepted doesn't leave with every request of a page`() {
        // Those on their way together, and the sign-in that settles it.
        assertThat(sentAfterChange(pauseMs = 30_000)).isAtMost(3 + 1)
        assertThat(sentAfterChange(pauseMs = 1_000)).isAtMost(5 + 1)
        // Nobody has asked for over a minute: one goes first.
        assertThat(sentAfterChange(pauseMs = 61_000)).isEqualTo(2)
    }

    private suspend fun SessionManager.bookExam() = runCatching {
        esse3().examsCalendar.postExamCallEnrolledList(1, 2, 3, Esse3ExamSessionEnrollmentParameters(activityChoiceId = 4))
    }

    private fun FakeService.bookings() = count("POST", "/iscritti")

    @Test
    fun `a booking held back by a refusal isn't sent`() = withRig({
        if (it.isHealthCheck) Answer(200, "[]") else Answer(401, "{}", waitMs = 300)
    }) { service ->
        val sessions = start()
        val booked = coroutineScope {
            val reading = async(Dispatchers.Default) { sessions.readCareers() }
            delay(150)
            val booking = async(Dispatchers.Default) { sessions.bookExam() }
            reading.await()
            booking.await()
        }
        assertThat((booked.exceptionOrNull() as Esse3Exception).statusCode).isEqualTo(401)
        assertThat(service.bookings()).isEqualTo(0)
    }

    @Test
    fun `a booking held back by an outage isn't sent, and doesn't read as a lost answer`() =
        withRig({ Answer(hangUp = true, waitMs = 400) }) { service ->
            val sessions = start()
            val booked = coroutineScope {
                val reading = async(Dispatchers.Default) { sessions.readCareers() }
                delay(150)
                clockMs += 1
                val booking = async(Dispatchers.Default) { sessions.bookExam() }
                delay(50)
                clockMs += 1
                reading.await()
                booking.await()
            }
            assertThat((booked.exceptionOrNull() as Esse3Exception).statusCode).isEqualTo(503)
            assertThat(service.bookings()).isEqualTo(0)
        }

    @Test
    fun `a booking that waited for its turn is sent once`() = withRig({
        if (it.isHealthCheck || it.isSignIn) esse3(ADA_PASSWORD)(it) else Answer(200, "[]", waitMs = 200)
    }) { service ->
        val sessions = start()
        coroutineScope {
            repeat(8) { launch(Dispatchers.Default) { sessions.readCareers() } }
            delay(50)
            assertThat(sessions.bookExam().isSuccess).isTrue()
        }
        assertThat(service.bookings()).isEqualTo(1)
    }

    /** The background work of every six hours, reading through [sessions] as the real repositories do. */
    private suspend fun runBackgroundWork(sessions: SessionManager): ListenableWorker.Result {
        val exams = mockk<ExamRepository> {
            coEvery { getExamResults(any()) } coAnswers { sessions.esse3().careers.getCareers(); emptyList() }
            coEvery { getExamCalls(any()) } coAnswers { sessions.esse3().careers.getCareers(); emptyList() }
        }
        val taxes = mockk<TaxRepository> {
            coEvery { getInvoices(any()) } coAnswers { sessions.esse3().careers.getCareers(); emptyList() }
        }
        return UniversityNotificationRefreshWorker(
            mockk<Context>(relaxed = true), mockk<WorkerParameters>(relaxed = true), sessions, exams, taxes, mockk(relaxed = true),
        ).doWork()
    }

    @Test
    fun `a refused password leaves twice in all, however often the background work runs`() = withRig(esse3()) { service ->
        // Every run is a start of its own, six hours after the one before.
        repeat(4) {
            assertThat(runBackgroundWork(start())).isEqualTo(ListenableWorker.Result.success())
            clockMs += 6 * 60 * 60_000L
        }
        assertThat(service.sent(ADA_PASSWORD)).isEqualTo(2)

        val sessions = start()
        repeat(3) { sessions.readCareers() }
        runBackgroundWork(sessions)
        assertThat(service.sent(ADA_PASSWORD)).isEqualTo(2)
        assertThat(sessions.ended()).containsExactly(AccountService.ESSE3)
    }

    @Test
    fun `the background work comes back after an outage and never spends the second try on it`() {
        withRig({ if (it.isHealthCheck) page(503) else refused }) { service ->
            repeat(4) {
                assertThat(runBackgroundWork(start())).isEqualTo(ListenableWorker.Result.retry())
                clockMs += 6 * 60 * 60_000L
            }
            assertThat(service.sent(ADA_PASSWORD)).isEqualTo(1)
            assertThat(start().ended()).isEmpty()
        }
    }

    @Test
    fun `a refusal while Esse3 is in trouble concludes nothing, and the second try waits for it`() {
        var healthy = false
        withRig({ if (it.isHealthCheck && !healthy) page(503) else esse3()(it) }) { service ->
            val sessions = start()
            repeat(5) { sessions.readCareers() }
            assertThat(service.sent(ADA_PASSWORD)).isEqualTo(1)
            assertThat(sessions.ended()).isEmpty()

            healthy = true
            val afterRestart = start()
            repeat(5) { afterRestart.readCareers() }
            assertThat(service.sent(ADA_PASSWORD)).isEqualTo(2)
            assertThat(afterRestart.ended()).containsExactly(AccountService.ESSE3)
        }
    }

    @Test
    fun `a password that works again after the trouble is kept`() {
        var healthy = false
        withRig({
            when {
                healthy -> esse3(ADA_PASSWORD)(it)
                it.isHealthCheck -> page(503)
                else -> refused
            }
        }) {
            val sessions = start()
            assertThat(sessions.readCareers().isFailure).isTrue()

            healthy = true
            clockMs += 6 * 60_000
            assertThat(sessions.readCareers().isSuccess).isTrue()
            assertThat(sessions.ended()).isEmpty()
            assertThat(credentials.refusals(ADA)).isEqualTo(0)
        }
    }

    @Test
    fun `an outage never costs the password, whatever it looks like`() {
        val outages = mapOf(
            "hang up" to Answer(hangUp = true),
            "too late" to Answer(waitMs = 3_000),
            "500" to page(500),
            "503" to page(503),
            "maintenance page" to page(200),
            "429" to page(429),
            "403 page" to page(403),
        )
        outages.forEach { (name, outage) ->
            withRig({ outage }, timeoutMs = 1_000) {
                val sessions = start()
                repeat(2) { assertWithMessage(name).that(sessions.readCareers().isFailure).isTrue() }
                assertWithMessage(name).that(sessions.ended()).isEmpty()
                assertWithMessage(name).that(credentials.refusals(ADA)).isEqualTo(0)
            }
        }
    }

    @Test
    fun `a page that says no to a good password doesn't end the access`() =
        withRig({ if ("/libretti" in it.path) Answer(401, "{}") else esse3(ADA_PASSWORD)(it) }) { service ->
            val sessions = start()
            repeat(4) {
                val error = runCatching { sessions.esse3().transcript.getCareerSegments() }.exceptionOrNull()
                assertThat((error as Esse3Exception).statusCode).isEqualTo(401)
            }
            assertThat(sessions.readCareers().isSuccess).isTrue()
            assertThat(sessions.ended()).isEmpty()
            // Each refusal is settled by one sign-in: the password may have changed since the last.
            assertThat(service.count("GET", "/login")).isAtMost(5)
        }

    /** An address that says no to a good password, until [changed]: then all of them do. */
    private fun oneAddressSaysNo(changed: () -> Boolean, afterwards: Answer): (Asked) -> Answer = {
        when {
            it.isHealthCheck -> Answer(200, "[]")
            changed() -> afterwards
            "/libretti" in it.path -> refused
            else -> esse3(ADA_PASSWORD)(it)
        }
    }

    @Test
    fun `a password changed right after a refusal was settled doesn't leave with every request`() {
        var changed = false
        withRig(oneAddressSaysNo({ changed }, Answer(401, "{}", waitMs = 100))) { service ->
            val sessions = start()
            runCatching { sessions.esse3().transcript.getCareerSegments() }
            delay(200)
            clockMs += 2_000
            changed = true
            val before = service.sent(ADA_PASSWORD)
            repeat(2) { coroutineScope { List(20) { async(Dispatchers.Default) { sessions.readCareers() } }.awaitAll() } }

            assertThat(service.sent(ADA_PASSWORD) - before).isAtMost(5 + 1)
            assertThat(sessions.ended()).containsExactly(AccountService.ESSE3)
        }
    }

    @Test
    fun `a sign-in whose answer gets lost isn't tried again at once`() = withRig({
        if (it.isHealthCheck) Answer(200, "[]") else if (it.isSignIn) Answer(hangUp = true) else refused
    }) { service ->
        val sessions = start()
        repeat(6) { sessions.readCareers() }
        assertThat(service.sent(ADA_PASSWORD)).isEqualTo(2)
        assertThat(sessions.ended()).isEmpty()

        clockMs += 5 * 60_000 + 1
        repeat(6) { sessions.readCareers() }
        assertThat(service.sent(ADA_PASSWORD)).isEqualTo(3)
    }

    /** A network where a new connection takes [ms] while [isSlow]. */
    private class SlowToConnect(private val ms: Long, private val isSlow: () -> Boolean) : SocketFactory() {
        override fun createSocket() = object : Socket() {
            override fun connect(endpoint: SocketAddress?, timeout: Int) {
                if (isSlow()) Thread.sleep(ms)
                super.connect(endpoint, timeout)
            }
        }
        override fun createSocket(host: String?, port: Int) = throw UnsupportedOperationException()
        override fun createSocket(host: String?, port: Int, local: InetAddress?, localPort: Int) = throw UnsupportedOperationException()
        override fun createSocket(host: InetAddress?, port: Int) = throw UnsupportedOperationException()
        override fun createSocket(host: InetAddress?, port: Int, local: InetAddress?, localPort: Int) = throw UnsupportedOperationException()
    }

    @Test
    fun `a sign-in that never got a connection is tried again right away`() {
        var isSlow = false
        // A connection that is just giving its last answer isn't dropped before the sign-in, which would
        // go out on it, so none is kept.
        val refusedAndOver = Answer(refused.status, refused.body, headers = mapOf("Connection" to "close"))
        val answer: (Asked) -> Answer = {
            // The sign-in that settles the refusal comes next, on a connection of its own.
            if (it.isHealthCheck) Answer(200, "[]").also { isSlow = true } else if (it.isSignIn) session else refusedAndOver
        }
        FakeService(answer).use { service ->
            val slow: HttpClientConfig<*>.() -> Unit = {
                @Suppress("UNCHECKED_CAST")
                (this as HttpClientConfig<OkHttpConfig>).engine { config { socketFactory(SlowToConnect(2_000) { isSlow }) } }
            }
            SessionRig(service, timeoutMs = 700, configure = slow).use { rig ->
                runBlocking {
                    val sessions = rig.seed().start()
                    assertThat(sessions.readCareers().isFailure).isTrue()
                    assertThat(service.count(path = "/login")).isEqualTo(0)

                    isSlow = false
                    service.answer = { if (it.isHealthCheck) Answer(200, "[]") else answer(it) }
                    sessions.readCareers()
                    assertThat(service.count(path = "/login")).isEqualTo(1)
                }
            }
        }
    }

    @Test
    fun `a password is settled although Esse3 closes its connections without a word`() {
        fun Answer.closing() = Answer(status, body, type, headers, thenClose = true)
        withRig({ (if ("/libretti" in it.path) refused else esse3(ADA_PASSWORD)(it)).closing() }) { service ->
            val sessions = start()
            repeat(3) {
                delay(200)
                val error = runCatching { sessions.esse3().transcript.getCareerSegments() }.exceptionOrNull()
                assertThat((error as Esse3Exception).statusCode).isEqualTo(401)
                delay(200)
                assertThat(sessions.readCareers().isSuccess).isTrue()
            }
            assertThat(sessions.ended()).isEmpty()
        }
    }

    /**
     * How often a password is refused that changes while four requests are on their way, just after
     * Esse3 has accepted the sign-in that settles another address's refusal. The four hear the
     * refusal after [fourTakeMs], the sign-in is answered after 300.
     */
    private fun refusedWhenChangedWhileSettling(fourTakeMs: Long): Int {
        val timesRefused = AtomicInteger()
        var underWay = false
        var changed = false
        fun refusedAfter(ms: Long) = Answer(401, "{}", waitMs = ms).also { timesRefused.incrementAndGet() }
        withRig({
            when {
                it.isHealthCheck -> Answer(200, "[]")
                changed -> refusedAfter(400)
                "/libretti" in it.path -> refused
                !underWay -> esse3(ADA_PASSWORD)(it)
                it.isSignIn -> {
                    changed = true
                    Answer(200, session.body, waitMs = 300)
                }
                else -> refusedAfter(fourTakeMs)
            }
        }) {
            val sessions = start()
            assertThat(sessions.readCareers().isSuccess).isTrue()
            delay(300)
            underWay = true
            coroutineScope {
                repeat(4) { launch(Dispatchers.Default) { sessions.readCareers() } }
                delay(50)
                launch(Dispatchers.Default) { runCatching { sessions.esse3().transcript.getCareerSegments() } }
                delay(50)
                repeat(20) { launch(Dispatchers.Default) { sessions.readCareers() } }
            }
            sessions.readCareers()
            assertThat(sessions.ended()).containsExactly(AccountService.ESSE3)
        }
        return timesRefused.get()
    }

    @Test
    fun `a password changed while a refusal is being settled doesn't leave with every request`() {
        // Refused before the sign-in is answered, and after it.
        assertThat(refusedWhenChangedWhileSettling(fourTakeMs = 200)).isAtMost(5 + 1)
        assertThat(refusedWhenChangedWhileSettling(fourTakeMs = 600)).isAtMost(5 + 1)
    }

    @Test
    fun `one that goes first counts those still on their way`() {
        var changed = false
        withRig({
            if (!changed || it.isHealthCheck) esse3(ADA_PASSWORD)(it) else Answer(401, "{}", waitMs = 500)
        }) { service ->
            val sessions = start()
            assertThat(sessions.readCareers().isSuccess).isTrue()
            delay(300)
            val before = service.sent(ADA_PASSWORD)
            changed = true
            coroutineScope {
                repeat(5) { launch(Dispatchers.Default) { sessions.readCareers() } }
                delay(150)
                // Over a minute since Esse3 last accepted the password.
                clockMs += 61_000
                repeat(10) { launch(Dispatchers.Default) { sessions.readCareers() } }
            }
            assertThat(service.sent(ADA_PASSWORD) - before).isAtMost(5 + 1)
            assertThat(sessions.ended()).containsExactly(AccountService.ESSE3)
        }
    }

    @Test
    fun `an outage that starts right after a health check doesn't end the access`() {
        var down = false
        withRig({
            when {
                down -> if (it.isHealthCheck) page(503) else refused
                else -> oneAddressSaysNo({ false }, refused)(it)
            }
        }) {
            val sessions = start()
            runCatching { sessions.esse3().transcript.getCareerSegments() }
            clockMs += 30_000
            down = true
            repeat(4) { sessions.readCareers() }
            assertThat(sessions.ended()).isEmpty()
            assertThat(credentials.refusals(ADA)).isLessThan(CredentialsStore.FINAL_REFUSALS)
        }
    }

    @Test
    fun `a booking held back by a sign-in that fails says that it wasn't sent`() {
        listOf(page(500), page(504), page(200), page(429), Answer(hangUp = true)).forEach { failure ->
            withRig({
                if (it.isHealthCheck) Answer(200, "[]") else if (it.isSignIn) failure else Answer(401, "{}", waitMs = 300)
            }) { service ->
                val sessions = start()
                val booked = coroutineScope {
                    val reading = async(Dispatchers.Default) { sessions.readCareers() }
                    delay(150)
                    clockMs += 1
                    val booking = async(Dispatchers.Default) { sessions.bookExam() }
                    delay(50)
                    clockMs += 1
                    reading.await()
                    booking.await()
                }
                assertThat((booked.exceptionOrNull() as Esse3Exception).errorCode).isEqualTo("mybicocca_not_sent")
                assertThat(service.bookings()).isEqualTo(0)
            }
        }
    }

    @Test
    fun `a 403 ends the access only when it names the credentials`() {
        val body = """{"retCode":-1,"retErrMsg":"Credenziali scadute"}"""
        withRig({ if (it.isHealthCheck) Answer(200, "[]") else Answer(403, body) }) { service ->
            val sessions = start()
            repeat(3) { sessions.readCareers() }
            assertThat(service.sent(ADA_PASSWORD)).isEqualTo(2)
            assertThat(sessions.ended()).containsExactly(AccountService.ESSE3)
        }
        withRig({ if (it.isHealthCheck) Answer(200, "[]") else Answer(403, """{"retErrMsg":"Non autorizzato"}""") }) {
            val sessions = start()
            repeat(3) { sessions.readCareers() }
            assertThat(sessions.ended()).isEmpty()
        }
    }

    @Test
    fun `one account's refused password leaves the other alone`() = withRig(esse3(BEA_PASSWORD)) { service ->
        val sessions = start()
        sessions.readCareers()
        sessions.switchAccount(BEA)
        sessions.activeAccount.first { it?.id == BEA }

        assertThat(sessions.readCareers().isSuccess).isTrue()
        assertThat(sessions.ended(ADA)).containsExactly(AccountService.ESSE3)
        assertThat(sessions.ended(BEA)).isEmpty()
        assertThat(service.sent(ADA_PASSWORD)).isEqualTo(2)
    }

    @Test
    fun `a typed password leaves once`() = withRig(esse3()) { service ->
        val sessions = start()
        val adding = sessions.verifyEsse3("nuova@campus.unimib.it", "sbagliata")
        val again = sessions.signInAgainToEsse3(ADA, "sbagliata-2")

        assertThat(adding).isEqualTo(Esse3VerificationResult.Failure(SignInFailure.BadCredentials))
        assertThat(again).isEqualTo(SignInAgainResult.Failed(SignInFailure.BadCredentials))
        assertThat(service.sent("sbagliata")).isEqualTo(1)
        assertThat(service.sent("sbagliata-2")).isEqualTo(1)
        assertThat(credentials.read(ADA)?.password).isEqualTo(ADA_PASSWORD)
    }

    @Test
    fun `a typed password leaves once, also when the answer gets lost`() = withRig({ Answer(hangUp = true) }) { service ->
        val sessions = start()
        sessions.verifyEsse3("nuova@campus.unimib.it", "scritta")
        assertThat(service.sent("scritta")).isEqualTo(1)
    }

    @Test
    fun `the new password takes the old one's place and everything updates again`() = withRig(esse3("nuova")) { service ->
        val sessions = start()
        sessions.readCareers()
        assertThat(sessions.endedAccess.first()[ADA]?.services).containsExactly(AccountService.ESSE3)

        assertThat(sessions.signInAgainToEsse3(ADA, "nuova")).isEqualTo(SignInAgainResult.Done)

        assertThat(sessions.endedAccess.first()).isEmpty()
        assertThat(credentials.read(ADA)?.password).isEqualTo("nuova")
        assertThat(savedTokens.read(ADA).wsToken).isNotNull()
        assertThat(sessions.readCareers().isSuccess).isTrue()
        assertThat(service.sent(ADA_PASSWORD)).isEqualTo(2)
    }

    @Test
    fun `a new password can't be checked while Esse3 is down, and the saved one stays`() = withRig({ page(503) }) {
        val sessions = start()
        assertThat(sessions.signInAgainToEsse3(ADA, "nuova")).isEqualTo(SignInAgainResult.Failed(SignInFailure.Unknown))
        assertThat(credentials.read(ADA)?.password).isEqualTo(ADA_PASSWORD)
    }

    @Test
    fun `an account saved without its password asks for it and sends nothing`() = withRig(esse3()) { service ->
        credentials.delete(ADA)
        val sessions = start()
        val error = sessions.readCareers().exceptionOrNull()

        assertThat((error as Esse3Exception).statusCode).isEqualTo(401)
        assertThat(sessions.endedAccess(ADA)?.passwordSaved).isFalse()
        assertThat(sessions.ended()).containsExactly(AccountService.ESSE3)
        assertThat(service.asked).isEmpty()
    }

    @Test
    fun `leaving a page is no failure for the others`() = withRig({
        if ("/libretti" in it.path) careers.also { Thread.sleep(1_500) } else esse3(ADA_PASSWORD)(it)
    }) {
        val sessions = start()
        coroutineScope {
            val left = async(Dispatchers.Default) { runCatching { sessions.esse3().transcript.getCareerSegments() } }
            delay(300)
            val other = async(Dispatchers.Default) { sessions.readCareers() }
            delay(200)
            left.cancel()
            assertThat(other.await().isSuccess).isTrue()
        }
        assertThat(credentials.refusals(ADA)).isLessThan(CredentialsStore.FINAL_REFUSALS)
        assertThat(sessions.ended()).isEmpty()
    }
}
