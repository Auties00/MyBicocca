package it.attendance100.mybicocca.demo.repository

import it.attendance100.mybicocca.data.repository.PrivacySettingsRepositoryImpl
import it.attendance100.mybicocca.domain.repository.PrivacySettingsRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flowOf
import javax.inject.Inject
import javax.inject.Singleton

/** The real privacy choices, with one support code for every install, so screenshots show the same. */
@Singleton
class DemoPrivacySettingsRepository @Inject constructor(
    private val real: PrivacySettingsRepositoryImpl,
) : PrivacySettingsRepository by real {
    override fun observeDiagnosticId(): Flow<String> = flowOf(DIAGNOSTIC_ID)

    private companion object {
        const val DIAGNOSTIC_ID = "7K3QX2M9TR"
    }
}
