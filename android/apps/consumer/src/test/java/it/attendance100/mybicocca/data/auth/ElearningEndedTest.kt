package it.attendance100.mybicocca.data.auth

import com.google.common.truth.Truth.assertThat
import io.mockk.coEvery
import io.mockk.coVerify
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
import kotlinx.coroutines.runBlocking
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
}
