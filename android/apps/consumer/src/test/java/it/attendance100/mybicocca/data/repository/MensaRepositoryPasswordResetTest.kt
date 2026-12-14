package it.attendance100.mybicocca.data.repository

import com.google.common.truth.Truth.assertThat
import io.mockk.coEvery
import io.mockk.mockk
import it.attendance100.mybicocca.data.local.credentials.CompassAccountStore
import it.attendance100.mybicocca.data.remote.compass.api.CompassApi
import it.attendance100.mybicocca.data.remote.compass.reset.CompassPasswordResetClient
import it.attendance100.mybicocca.data.remote.compass.reset.CompassPasswordResetReply
import it.attendance100.mybicocca.data.remote.compass.reset.CompassPasswordResetUnavailable
import it.attendance100.mybicocca.domain.model.mensa.MensaPasswordResetError
import it.attendance100.mybicocca.domain.model.mensa.MensaPasswordResetResult
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.io.IOException

class MensaRepositoryPasswordResetTest {

    private fun repositoryWith(client: CompassPasswordResetClient): MensaRepositoryImpl {
        val api = mockk<CompassApi>(relaxed = true)
        val store = mockk<CompassAccountStore>(relaxed = true)
        coEvery { store.email() } returns null
        coEvery { store.authToken() } returns null
        return MensaRepositoryImpl(
            api = api,
            accountStore = store,
            appScope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined),
            resetClientFactory = { client },
        )
    }

    @Test
    fun `maps sent reply to Sent result`() = runTest {
        val client = mockk<CompassPasswordResetClient>(relaxed = true)
        coEvery { client.requestPasswordReset("m.rossi@campus.unimib.it") } returns
            CompassPasswordResetReply.Sent("Richiesta inviata.")

        val result = repositoryWith(client).requestPasswordReset("  m.rossi@campus.unimib.it  ")

        assertThat(result).isEqualTo(MensaPasswordResetResult.Sent("Richiesta inviata."))
    }

    @Test
    fun `maps typed Compass error replies to domain errors`() {
        assertThat(CompassPasswordResetReply.InvalidEmail("Mail non valida").toDomain())
            .isEqualTo(MensaPasswordResetResult.Failed(MensaPasswordResetError.InvalidEmail("Mail non valida")))
        assertThat(CompassPasswordResetReply.UnknownAccount("Non trovato").toDomain())
            .isEqualTo(MensaPasswordResetResult.Failed(MensaPasswordResetError.UnknownEmail("Non trovato")))
        assertThat(CompassPasswordResetReply.CaptchaInvalid("Captcha errato").toDomain())
            .isEqualTo(MensaPasswordResetResult.Failed(MensaPasswordResetError.CaptchaInvalid("Captcha errato")))
        assertThat(CompassPasswordResetReply.Disabled("Non abilitato").toDomain())
            .isEqualTo(MensaPasswordResetResult.Failed(MensaPasswordResetError.Unavailable("Non abilitato")))
        assertThat(CompassPasswordResetReply.ServerError("Errore generico").toDomain())
            .isEqualTo(MensaPasswordResetResult.Failed(MensaPasswordResetError.ServerMessage("Errore generico")))
    }

    @Test
    fun `maps unavailable and network exceptions to typed failures`() = runTest {
        val unavailableClient = mockk<CompassPasswordResetClient>(relaxed = true)
        coEvery { unavailableClient.requestPasswordReset(any()) } throws CompassPasswordResetUnavailable("Changed")
        assertThat(repositoryWith(unavailableClient).requestPasswordReset("a@b.it"))
            .isEqualTo(MensaPasswordResetResult.Failed(MensaPasswordResetError.Unavailable("Changed")))

        val offlineClient = mockk<CompassPasswordResetClient>(relaxed = true)
        coEvery { offlineClient.requestPasswordReset(any()) } throws IOException("No network")
        assertThat(repositoryWith(offlineClient).requestPasswordReset("a@b.it"))
            .isEqualTo(MensaPasswordResetResult.Failed(MensaPasswordResetError.Network))
    }

    @Test(expected = CancellationException::class)
    fun `rethrows cancellation exception`() = runTest {
        val client = mockk<CompassPasswordResetClient>(relaxed = true)
        coEvery { client.requestPasswordReset(any()) } throws CancellationException("cancelled")
        repositoryWith(client).requestPasswordReset("a@b.it")
    }
}
