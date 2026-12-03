package it.attendance100.mybicocca.domain.usecase.account

import com.google.common.truth.Truth.assertThat
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.domain.model.account.AcademicIdentity
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.Esse3VerificationResult
import it.attendance100.mybicocca.domain.model.account.LearningIdentity
import it.attendance100.mybicocca.domain.model.account.SignInFailure
import it.attendance100.mybicocca.domain.model.account.VerifiedEsse3Session
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.repository.AccountRepository
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.time.Instant

class VerifyEsse3SignInUseCaseTest {

    private val existingAccount = Account(
        id = AccountId("acc-1"),
        username = "m.rossi@campus.unimib.it",
        displayName = "Mario Rossi",
        academic = AcademicIdentity(
            recordUserId = "u1",
            personId = 1L,
            fiscalCode = null,
            careers = emptyList(),
            selectedCareerId = CareerId(1L),
        ),
        learning = LearningIdentity(
            lmsUserId = 10,
            lmsUsername = "mario.lms@campus.unimib.it",
            locale = "it",
            isSiteAdmin = false,
            maxUploadFileSizeBytes = 0L,
            storageQuotaBytes = 0L,
        ),
        createdAt = Instant.EPOCH,
        lastUsedAt = Instant.EPOCH,
        lastSyncedAt = Instant.EPOCH,
    )

    private val repository: AccountRepository = mockk()

    @Test
    fun `rejects duplicate username by normalized local part without calling repository`() = runTest {
        every { repository.observeAccounts() } returns flowOf(listOf(existingAccount))
        val useCase = VerifyEsse3SignInUseCase(repository)

        assertThat(useCase("M.ROSSI", "secret"))
            .isEqualTo(Esse3VerificationResult.Failure(SignInFailure.AlreadySignedIn))
        assertThat(useCase("mario.lms@campus.unimib.it", "secret"))
            .isEqualTo(Esse3VerificationResult.Failure(SignInFailure.AlreadySignedIn))

        coVerify(exactly = 0) { repository.verifyEsse3(any(), any()) }
    }

    @Test
    fun `rejects blank username or password before calling repository`() = runTest {
        every { repository.observeAccounts() } returns flowOf(emptyList())
        val useCase = VerifyEsse3SignInUseCase(repository)

        assertThat(useCase("   ", "secret"))
            .isEqualTo(Esse3VerificationResult.Failure(SignInFailure.BadCredentials))
        assertThat(useCase("l.bianchi", "  "))
            .isEqualTo(Esse3VerificationResult.Failure(SignInFailure.BadCredentials))

        coVerify(exactly = 0) { repository.verifyEsse3(any(), any()) }
    }

    @Test
    fun `delegates new account verification to repository`() = runTest {
        val verified = VerifiedEsse3Session(
            username = "l.bianchi@campus.unimib.it",
            password = "secret",
            displayName = "Laura Bianchi",
            academic = existingAccount.academic,
            jwt = "jwt",
        )
        every { repository.observeAccounts() } returns flowOf(listOf(existingAccount))
        coEvery { repository.verifyEsse3("l.bianchi@campus.unimib.it", "secret") } returns
            Esse3VerificationResult.Success(verified)

        val useCase = VerifyEsse3SignInUseCase(repository)

        assertThat(useCase("l.bianchi@campus.unimib.it", "secret"))
            .isEqualTo(Esse3VerificationResult.Success(verified))
    }
}
