package it.attendance100.mybicocca.domain.usecase.privacy

import com.google.common.truth.Truth.assertThat
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.domain.repository.PrivacySettingsRepository
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.test.runTest
import org.junit.Test

/** The support code is the diagnostic id split for reading out, following every rotation. */
class ObserveSupportCodeUseCaseTest {

    @Test
    fun `streams each diagnostic id as a support code`() = runTest {
        val repository = mockk<PrivacySettingsRepository> {
            every { observeDiagnosticId() } returns flowOf("ABCDE12345", "7QW2MK9X4P")
        }

        val codes = ObserveSupportCodeUseCase(repository)().toList()

        assertThat(codes).containsExactly("ABCDE-12345", "7QW2M-K9X4P").inOrder()
    }
}
