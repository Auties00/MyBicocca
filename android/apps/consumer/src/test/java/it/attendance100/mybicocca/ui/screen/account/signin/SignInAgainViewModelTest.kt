package it.attendance100.mybicocca.ui.screen.account.signin

import com.google.common.truth.Truth.assertThat
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.data.auth.ElearningAuthenticator
import it.attendance100.mybicocca.data.auth.ElearningLogin
import it.attendance100.mybicocca.data.auth.MoodleAuthCallback
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.AccountService.ELEARNING
import it.attendance100.mybicocca.domain.model.account.AccountService.ESSE3
import it.attendance100.mybicocca.domain.model.account.EndedAccess
import it.attendance100.mybicocca.domain.model.account.SignInAgainResult
import it.attendance100.mybicocca.domain.model.account.SignInFailure
import it.attendance100.mybicocca.domain.usecase.account.ObserveAccountsUseCase
import it.attendance100.mybicocca.domain.usecase.account.ObserveEndedAccessUseCase
import it.attendance100.mybicocca.domain.usecase.account.SignInAgainUseCase
import it.attendance100.mybicocca.testing.MainDispatcherRule
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test

class SignInAgainViewModelTest {

    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    private fun account(id: String): Account = mockk {
        every { this@mockk.id } returns AccountId(id)
        every { username } returns "$id@example.invalid"
    }

    private val ada = account("ada")
    private val adaId = AccountId("ada")
    private val bea = account("bea")
    private val ended = MutableStateFlow<Pair<Account, EndedAccess>?>(null)
    private val signInAgain: SignInAgainUseCase = mockk()
    private val authenticator: ElearningAuthenticator = mockk {
        every { createBrowserLoginUrl(any(), any()) } returns "https://example.invalid/login"
        every { parseCallbackUri("back") } returns ElearningLogin("token", "private")
    }

    private fun viewModel(accounts: List<Account> = listOf(ada)) = SignInAgainViewModel(
        observeAccounts = mockk<ObserveAccountsUseCase> { every { this@mockk() } returns flowOf(accounts) },
        observeEndedAccess = mockk<ObserveEndedAccessUseCase> { every { this@mockk() } returns ended },
        signInAgain = signInAgain,
        elearningAuthenticator = authenticator,
        moodleAuthCallback = MoodleAuthCallback(authenticator),
    )

    @Test
    fun `only a sign-in that worked makes the open page load again`() = runTest {
        ended.value = ada to EndedAccess(setOf(ESSE3))
        val vm = viewModel()
        vm.setPassword("nuova")
        coEvery { signInAgain.toEsse3(any(), any()) } returns SignInAgainResult.Failed(SignInFailure.Unknown)
        vm.signIn()
        assertThat(vm.signIns.value).isEmpty()

        coEvery { signInAgain.toEsse3(any(), any()) } returns SignInAgainResult.Done
        vm.signIn()
        assertThat(vm.signIns.value).containsExactly(ESSE3, 1)
    }

    @Test
    fun `the window shows only while something has ended`() {
        val vm = viewModel()
        assertThat(vm.state.value.windowOpen).isFalse()
        assertThat(vm.state.value.barShown).isFalse()

        ended.value = ada to EndedAccess(setOf(ESSE3))
        assertThat(vm.state.value.windowOpen).isTrue()

        ended.value = null
        assertThat(vm.state.value.windowOpen).isFalse()
    }

    @Test
    fun `putting it off leaves the bar, until another service ends too`() {
        val vm = viewModel()
        ended.value = ada to EndedAccess(setOf(ESSE3))
        vm.putOff()
        assertThat(vm.state.value.windowOpen).isFalse()
        assertThat(vm.state.value.barShown).isTrue()

        ended.value = ada to EndedAccess(setOf(ESSE3, ELEARNING))
        assertThat(vm.state.value.windowOpen).isTrue()

        vm.putOff()
        vm.reopen()
        assertThat(vm.state.value.windowOpen).isTrue()
        assertThat(vm.state.value.barShown).isFalse()
    }

    @Test
    fun `both ended are two steps, Esse3 first`() = runTest {
        coEvery { signInAgain.toEsse3(adaId, "nuova") } answers {
            ended.value = ada to EndedAccess(setOf(ELEARNING))
            SignInAgainResult.Done
        }
        coEvery { signInAgain.toElearning(adaId, "token", "private") } answers {
            ended.value = null
            SignInAgainResult.Done
        }
        val vm = viewModel()
        ended.value = ada to EndedAccess(setOf(ELEARNING, ESSE3))
        assertThat(vm.state.value.service).isEqualTo(ESSE3)
        assertThat(vm.state.value.step to vm.state.value.steps).isEqualTo(1 to 2)

        vm.setPassword("nuova")
        vm.signIn()
        assertThat(vm.state.value.service).isEqualTo(ELEARNING)
        assertThat(vm.state.value.step to vm.state.value.steps).isEqualTo(2 to 2)
        assertThat(vm.state.value.password).isEmpty()

        vm.signIn()
        assertThat(vm.browser.first().private).isFalse()
        vm.onBrowserRedirect("back")
        assertThat(vm.state.value.windowOpen).isFalse()
    }

    @Test
    fun `a typed password leaves once, however often the button is pressed`() {
        coEvery { signInAgain.toEsse3(any(), any()) } coAnswers { kotlinx.coroutines.awaitCancellation() }
        val vm = viewModel()
        ended.value = ada to EndedAccess(setOf(ESSE3))
        vm.setPassword("nuova")
        repeat(3) { vm.signIn() }
        coVerify(exactly = 1) { signInAgain.toEsse3(adaId, "nuova") }
    }

    @Test
    fun `a wrong password stays in the window with its reason`() {
        coEvery { signInAgain.toEsse3(any(), any()) } returns SignInAgainResult.Failed(SignInFailure.BadCredentials)
        val vm = viewModel()
        ended.value = ada to EndedAccess(setOf(ESSE3))
        vm.setPassword("sbagliata")
        vm.signIn()
        assertThat(vm.state.value.error).isEqualTo(SignInAgainError.Failed(ESSE3, SignInFailure.BadCredentials))
        assertThat(vm.state.value.busy).isFalse()
        vm.setPassword("altra")
        assertThat(vm.state.value.error).isNull()
    }

    @Test
    fun `another student in the browser is told, and the next try asks anew`() = runTest {
        coEvery { signInAgain.toElearning(any(), any(), any()) } returns SignInAgainResult.OtherAccount("ada", "bea")
        val vm = viewModel()
        ended.value = ada to EndedAccess(setOf(ELEARNING))
        vm.signIn()
        assertThat(vm.browser.first().private).isFalse()
        vm.onBrowserRedirect("back")
        assertThat(vm.state.value.error).isEqualTo(SignInAgainError.OtherAccount("ada", "bea"))
        vm.signIn()
        assertThat(vm.browser.first().private).isTrue()
    }

    @Test
    fun `with several accounts the browser asks which one`() = runTest {
        val vm = viewModel(listOf(ada, bea))
        ended.value = ada to EndedAccess(setOf(ELEARNING))
        vm.signIn()
        assertThat(vm.browser.first().private).isTrue()
    }

    @Test
    fun `another account starts afresh`() {
        val vm = viewModel(listOf(ada, bea))
        ended.value = ada to EndedAccess(setOf(ESSE3))
        vm.setPassword("di-ada")
        vm.putOff()
        ended.value = bea to EndedAccess(setOf(ESSE3))
        assertThat(vm.state.value.username).isEqualTo("bea@example.invalid")
        assertThat(vm.state.value.password).isEmpty()
        assertThat(vm.state.value.windowOpen).isTrue()
    }

    @Test
    fun `a sign-in meant for onboarding is left alone`() {
        val callback = MoodleAuthCallback(authenticator)
        val vm = SignInAgainViewModel(
            observeAccounts = mockk { every { this@mockk() } returns flowOf(listOf(ada)) },
            observeEndedAccess = mockk { every { this@mockk() } returns ended },
            signInAgain = signInAgain,
            elearningAuthenticator = authenticator,
            moodleAuthCallback = callback,
        )
        ended.value = ada to EndedAccess(setOf(ELEARNING))
        callback.deliverCallbackUri("back")
        assertThat(vm.state.value.busy).isFalse()
        coVerify(exactly = 0) { signInAgain.toElearning(any(), any(), any()) }
    }
}
