package it.attendance100.mybicocca.domain.usecase.career

import com.google.common.truth.Truth.assertThat
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.data.repository.CareerInViewRepositoryImpl
import it.attendance100.mybicocca.domain.model.account.AcademicIdentity
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.LearningIdentity
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.time.Instant

/**
 * The career in view: the newest open career by default, the one switched to afterwards, kept per
 * account, and back to the default when the career switched to is gone.
 */
class CareerInViewUseCaseTest {

    private val closed = career(1L, "MATEMATICA", 2023, CareerStatus.OTHER)
    private val open = career(2L, "INFORMATICA", 2021, CareerStatus.ACTIVE)
    private val newerOpen = career(3L, "INFORMATICA", 2025, CareerStatus.PROVISIONAL)

    private val active = MutableStateFlow<Account?>(account("a", listOf(closed, open, newerOpen)))
    private val observeActiveAccount: ObserveActiveAccountUseCase = mockk { every { this@mockk.invoke() } returns active }
    private val useCase = CareerInViewUseCase(observeActiveAccount, CareerInViewRepositoryImpl())

    @Test
    fun `the newest open career is in view first, closed careers last`() = runTest {
        val view = useCase().first()!!

        assertThat(view.id).isEqualTo(newerOpen.id)
        assertThat(view.careers.map { it.id }).containsExactly(newerOpen.id, open.id, closed.id).inOrder()
        assertThat(view.switchable).isTrue()
        assertThat(view.isClosed).isFalse()
    }

    @Test
    fun `two careers with the same short name get their enrolment year`() = runTest {
        val view = useCase().first()!!

        assertThat(view.nameOf(open)).isEqualTo("Informatica 2021")
        assertThat(view.nameOf(newerOpen)).isEqualTo("Informatica 2025")
    }

    @Test
    fun `switching to a closed career keeps it in view and offers the newest open one`() = runTest {
        useCase.show(AccountId("a"), closed.id)

        val view = useCase().first()!!
        assertThat(view.id).isEqualTo(closed.id)
        assertThat(view.isClosed).isTrue()
        assertThat(view.newestOpen?.id).isEqualTo(newerOpen.id)
    }

    @Test
    fun `the choice is per account and falls back when the career is gone`() = runTest {
        useCase.show(AccountId("a"), open.id)
        active.value = account("b", listOf(closed))

        val other = useCase().first()!!
        assertThat(other.id).isEqualTo(closed.id)
        // One career still gets its switch, but labels need not name it.
        assertThat(other.switchable).isTrue()
        assertThat(other.several).isFalse()

        active.value = account("a", listOf(closed, newerOpen))
        assertThat(useCase().first()!!.id).isEqualTo(newerOpen.id)
    }

    @Test
    fun `nobody signed in means no career in view`() = runTest {
        active.value = null

        assertThat(useCase().first()).isNull()
    }

    private fun career(id: Long, description: String, year: Int, status: CareerStatus) = Career(
        id = CareerId(id),
        enrollmentTraitId = id,
        programId = id,
        easyStaffProgramCode = "P$id",
        academicYearEnrollmentId = id,
        studentNumber = "900001",
        description = description,
        academicYear = year,
        status = status,
        courseTypeCode = null,
    )

    private fun account(id: String, careers: List<Career>) = Account(
        id = AccountId(id),
        username = "$id@campus.unimib.it",
        displayName = "Student",
        academic = AcademicIdentity(recordUserId = id, personId = 1L, fiscalCode = null, careers = careers),
        learning = LearningIdentity(
            lmsUserId = 1,
            lmsUsername = id,
            locale = "it",
            isSiteAdmin = false,
            maxUploadFileSizeBytes = 0L,
            storageQuotaBytes = 0L,
        ),
        createdAt = Instant.EPOCH,
        lastUsedAt = Instant.EPOCH,
        lastSyncedAt = Instant.EPOCH,
    )
}
