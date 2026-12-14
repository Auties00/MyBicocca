package it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa

import com.google.common.truth.Truth.assertThat
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.mockk
import it.attendance100.mybicocca.domain.model.mensa.MensaPasswordResetError
import it.attendance100.mybicocca.domain.model.mensa.MensaPasswordResetResult
import it.attendance100.mybicocca.domain.repository.MensaRepository
import it.attendance100.mybicocca.testing.MainDispatcherRule
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test

class MensaPasswordResetViewModelTest {

    @get:Rule
    val main = MainDispatcherRule()

    private val repository = mockk<MensaRepository>()

    @Test
    fun `open prefills email and clears prior status`() = runTest {
        coEvery { repository.requestPasswordReset("m.rossi@campus.unimib.it") } returns
            MensaPasswordResetResult.Sent("Ok")
        val vm = MensaPasswordResetViewModel(repository)
        vm.open("m.rossi")
        assertThat(vm.state.value.email).isEqualTo("m.rossi@campus.unimib.it")
        vm.submit()
        assertThat(vm.state.value.sentToEmail).isEqualTo("m.rossi@campus.unimib.it")

        vm.open("other@example.com")
        assertThat(vm.state.value.email).isEqualTo("other@example.com")
        assertThat(vm.state.value.sentToEmail).isNull()
        assertThat(vm.state.value.error).isNull()
    }

    @Test
    fun `submit validates email format locally without calling repository`() = runTest {
        val vm = MensaPasswordResetViewModel(repository)
        vm.open(null)
        vm.setEmail("bad@invalid")
        vm.submit()

        assertThat(vm.state.value.error).isInstanceOf(MensaPasswordResetError.InvalidEmail::class.java)
        assertThat(vm.state.value.sentToEmail).isNull()
        coVerify(exactly = 0) { repository.requestPasswordReset(any()) }

        vm.setEmail("m.rossi@campus.unimib.it")
        assertThat(vm.state.value.error).isNull()
    }

    @Test
    fun `submit sends valid email and marks sent`() = runTest {
        coEvery { repository.requestPasswordReset("m.rossi@campus.unimib.it") } returns
            MensaPasswordResetResult.Sent("Sent")
        val vm = MensaPasswordResetViewModel(repository)
        vm.open("m.rossi")
        vm.submit()

        coVerify(exactly = 1) { repository.requestPasswordReset("m.rossi@campus.unimib.it") }
        assertThat(vm.state.value.submitting).isFalse()
        assertThat(vm.state.value.sentToEmail).isEqualTo("m.rossi@campus.unimib.it")
        assertThat(vm.state.value.error).isNull()
    }

    @Test
    fun `submit surfaces repository errors and editing email clears them`() = runTest {
        val error = MensaPasswordResetError.ServerMessage("Recupero password non abilitato.")
        coEvery { repository.requestPasswordReset("m.rossi@example.invalid") } returns
            MensaPasswordResetResult.Failed(error)
        val vm = MensaPasswordResetViewModel(repository)
        vm.open("m.rossi@example.invalid")
        vm.submit()

        assertThat(vm.state.value.error).isEqualTo(error)
        assertThat(vm.state.value.sentToEmail).isNull()

        vm.setEmail("fixed@campus.unimib.it")
        assertThat(vm.state.value.error).isNull()
    }

    @Test
    fun `tryAnotherEmail returns to the form keeping the typed email`() = runTest {
        coEvery { repository.requestPasswordReset("m.rossi@campus.unimib.it") } returns
            MensaPasswordResetResult.Sent()
        val vm = MensaPasswordResetViewModel(repository)
        vm.open("m.rossi@campus.unimib.it")
        vm.submit()
        assertThat(vm.state.value.sentToEmail).isNotNull()

        vm.tryAnotherEmail()
        assertThat(vm.state.value.sentToEmail).isNull()
        assertThat(vm.state.value.email).isEqualTo("m.rossi@campus.unimib.it")
    }
}
