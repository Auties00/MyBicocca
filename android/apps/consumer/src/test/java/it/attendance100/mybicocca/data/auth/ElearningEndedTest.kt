package it.attendance100.mybicocca.data.auth

import com.google.common.truth.Truth.assertThat
import io.mockk.coEvery
import io.mockk.coVerify
import it.attendance100.mybicocca.data.remote.elearning.dto.MoodleTokenAuth
import it.attendance100.mybicocca.data.remote.elearning.exception.MoodleException
import it.attendance100.mybicocca.domain.model.account.AccountService
import it.attendance100.mybicocca.domain.model.account.ElearningVerificationResult
import it.attendance100.mybicocca.domain.model.account.SignInAgainResult
import it.attendance100.mybicocca.domain.model.account.SignInFailure
import it.attendance100.mybicocca.testing.ADA
import it.attendance100.mybicocca.testing.Answer
import it.attendance100.mybicocca.testing.Asked
import it.attendance100.mybicocca.testing.BEA
import it.attendance100.mybicocca.testing.FakeService
import it.attendance100.mybicocca.testing.NoNetwork
import it.attendance100.mybicocca.testing.SessionRig
import it.attendance100.mybicocca.testing.page
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Before
import org.junit.Test

/** When an E-Learning access counts as ended, against a made-up E-Learning on this machine. */
class ElearningEndedTest {

    @Before
    fun setUp() = NoNetwork.install()

    private val refused = Answer(200, """{"exception":"moodle_exception","errorcode":"invalidtoken","message":"Token non valido"}""")

    private fun siteInfo(userId: Int) = Answer(
        200,
        """{"sitename":"E-Learning","username":"studente-$userId","firstname":"Ada","lastname":"Prova","fullname":"Ada Prova",""" +
            """"lang":"it","userid":$userId,"siteurl":"https://example.invalid","userpictureurl":""}""",
    )

    private fun healthy(maintenance: Int = 0) = Answer(
        200,
        """[{"error":false,"data":{"maintenanceenabled":$maintenance,"enablewebservices":1,"enablemobilewebservice":1}}]""",
    )

    private val Asked.isHealthCheck get() = "service-nologin" in path

    private fun withRig(
        siteInfo: Answer,
        health: Answer = healthy(),
        withPrivateToken: Boolean = true,
        block: suspend SessionRig.(FakeService) -> Unit,
    ) = FakeService { if (it.isHealthCheck) health else siteInfo }.use { service ->
        SessionRig(service, withPrivateToken = withPrivateToken).use { rig -> runBlocking { rig.seed().block(service) } }
    }

    private fun SessionRig.autologinRefuses(errorCode: String) = coEvery { authenticator.renewSession(any(), any(), any()) } throws
        ElearningSessionRenewalException.InvalidToken("no", MoodleException(200, errorCode, "no"))

    private suspend fun SessionManager.openPage() = runCatching { elearningWebSession() }.exceptionOrNull()

    @Test
    fun `a token refused twice ends the access, and nothing is sent any more`() = withRig(refused) { service ->
        autologinRefuses("invalidtoken")
        val sessions = start()

        assertThat(sessions.openPage()).isInstanceOf(ElearningSessionRenewalException.InvalidToken::class.java)
        assertThat(sessions.ended()).containsExactly(AccountService.ELEARNING)
        val sent = service.asked.size

        val afterRestart = start()
        repeat(3) { afterRestart.openPage() }
        assertThat(runCatching { afterRestart.elearning() }.isFailure).isTrue()
        assertThat(service.asked.size).isEqualTo(sent)
        coVerify(exactly = 1) { authenticator.renewSession(any(), any(), any()) }
        assertThat(afterRestart.ended(BEA)).isEmpty()
    }

    @Test
    fun `a refused autologin alone doesn't end the access`() = withRig(siteInfo(101)) {
        autologinRefuses("invalidtoken")
        val sessions = start()
        assertThat(sessions.openPage()).isInstanceOf(ElearningSessionRenewalException.Failed::class.java)
        assertThat(sessions.ended()).isEmpty()
        assertThat(sessions.elearning().wsToken).isNotEmpty()
    }

    @Test
    fun `nothing ends while E-Learning is down or in maintenance`() {
        for (health in listOf(page(503), page(200), healthy(maintenance = 1), Answer(hangUp = true))) {
            withRig(refused, health) {
                autologinRefuses("invalidtoken")
                val sessions = start()
                assertThat(sessions.openPage()).isInstanceOf(ElearningSessionRenewalException.Failed::class.java)
                assertThat(sessions.ended()).isEmpty()
            }
        }
    }

    @Test
    fun `an unclear answer to the second question ends nothing`() {
        for (answer in listOf(page(502), page(200), Answer(200, """{"exception":"e","errorcode":"sitemaintenance","message":"m"}"""))) {
            withRig(answer) {
                autologinRefuses("invalidtoken")
                val sessions = start()
                assertThat(sessions.openPage()).isNotNull()
                assertThat(sessions.ended()).isEmpty()
            }
        }
    }

    @Test
    fun `an account saved without its private token has to sign in again and loses nothing`() =
        withRig(siteInfo(101), withPrivateToken = false) {
            val sessions = start()
            assertThat(sessions.ended()).containsExactly(AccountService.ELEARNING)
            assertThat(sessions.elearning().wsToken).isNotEmpty()
            assertThat(credentials.read(ADA)).isNotNull()

            assertThat(sessions.signInAgainToElearning(ADA, "neu".repeat(10), "p2")).isEqualTo(SignInAgainResult.Done)
            assertThat(sessions.ended()).isEmpty()
            assertThat(savedTokens.read(ADA).elearningPrivateToken).isEqualTo("p2")
        }

    @Test
    fun `a sign-in without its private token fails and saves nothing`() = withRig(siteInfo(101)) { service ->
        val sessions = start()
        for (privateToken in listOf(null, "", " ")) {
            assertThat(sessions.verifyElearning("token", privateToken))
                .isEqualTo(ElearningVerificationResult.Failure(SignInFailure.IncompleteElearning))
            assertThat(sessions.signInAgainToElearning(ADA, "token", privateToken))
                .isEqualTo(SignInAgainResult.Failed(SignInFailure.IncompleteElearning))
        }
        assertThat(savedTokens.read(ADA).wsToken).isEqualTo("w".repeat(32))
        assertThat(service.asked).isEmpty()
    }

    @Test
    fun `signing in again as another student changes nothing`() = withRig(siteInfo(999)) {
        val sessions = start()
        assertThat(sessions.signInAgainToElearning(ADA, "token", "private"))
            .isEqualTo(SignInAgainResult.OtherAccount("acc-a@campus.unimib.it", "studente-999"))
        assertThat(savedTokens.read(ADA).wsToken).isEqualTo("w".repeat(32))
    }

    private suspend fun SessionRig.until(condition: suspend () -> Boolean) = withTimeout(5_000) { while (!condition()) delay(20) }

    @Test
    fun `an ordinary request notices that the token has ended, and one check settles it`() = withRig(refused) { service ->
        val sessions = start()
        val session = sessions.elearning()

        repeat(5) { runCatching { session.api.moodle.site.getSiteInfo(auth = MoodleTokenAuth(session.wsToken)) } }

        until { sessions.ended() == setOf(AccountService.ELEARNING) }
        assertThat(service.asked.count { it.isHealthCheck }).isEqualTo(1)
        // The five requests and the one question.
        assertThat(service.asked.count { !it.isHealthCheck }).isEqualTo(6)
        assertThat(sessions.ended(BEA)).isEmpty()
    }

    @Test
    fun `an ordinary request refused while E-Learning is in maintenance ends nothing`() = withRig(refused, healthy(maintenance = 1)) { service ->
        val sessions = start()
        val session = sessions.elearning()

        runCatching { session.api.moodle.site.getSiteInfo(auth = MoodleTokenAuth(session.wsToken)) }

        until { service.asked.any { it.isHealthCheck } }
        delay(200)
        assertThat(sessions.ended()).isEmpty()
    }

    @Test
    fun `an outage isn't read as a refused sign-in`() {
        fun signIn(answer: Answer, health: Answer): SignInFailure {
            var failure: SignInFailure? = null
            withRig(answer, health) {
                failure = (start().verifyElearning("token", "private") as ElearningVerificationResult.Failure).reason
            }
            return failure!!
        }
        val noAccess = Answer(200, """{"exception":"e","errorcode":"accessexception","message":"m"}""")

        assertThat(signIn(refused, page(503))).isEqualTo(SignInFailure.BadCredentials)
        assertThat(signIn(noAccess, healthy())).isEqualTo(SignInFailure.BadCredentials)
        assertThat(signIn(noAccess, page(503))).isNotEqualTo(SignInFailure.BadCredentials)
        assertThat(signIn(page(401), page(503))).isNotEqualTo(SignInFailure.BadCredentials)
    }

    @Test
    fun `careers keep their course type when Esse3 doesn't tell it`() {
        var types = page(503)
        FakeService {
            when {
                it.path.contains("/login") -> Answer(200, """{"user":{"userId":"rec-acc-a","persId":1,"nome":"Ada","cognome":"Prova"},"jwt":"j"}""")
                it.path.contains("/libretti") -> types
                it.path.contains("/carriere") -> Answer(200, """[{"stuId":1,"matId":1001,"cdsId":1,"matricola":"900001"}]""")
                else -> Answer(200, "[]")
            }
        }.use { service ->
            SessionRig(service).use { rig ->
                runBlocking {
                    val sessions = rig.seed().start()
                    sessions.refreshCareers(ADA)
                    val kept = rig.accountDao.getById(ADA.value)!!
                    assertThat(kept.careers.single().courseTypeCode).isEqualTo("L2")
                    assertThat(kept.account.lastSyncedAtEpochMillis).isEqualTo(0)

                    types = Answer(200, """[{"stuId":1,"tipoCorsoCod":"LM"}]""")
                    sessions.refreshCareers(ADA)
                    val updated = rig.accountDao.getById(ADA.value)!!
                    assertThat(updated.careers.single().courseTypeCode).isEqualTo("LM")
                    assertThat(updated.account.lastSyncedAtEpochMillis).isGreaterThan(0)
                }
            }
        }
    }
}
