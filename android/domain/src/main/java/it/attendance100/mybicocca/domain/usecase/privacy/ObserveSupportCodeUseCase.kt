package it.attendance100.mybicocca.domain.usecase.privacy

import it.attendance100.mybicocca.core.observability.supportCode
import it.attendance100.mybicocca.domain.repository.PrivacySettingsRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import javax.inject.Inject

/**
 * Streams the support code (the diagnostic id as `ABCDE-12345`) the security sheet shows, so the
 * user can quote it in a bug report and the reports this install sent can be found.
 */
class ObserveSupportCodeUseCase @Inject constructor(
    private val repository: PrivacySettingsRepository,
) {
    operator fun invoke(): Flow<String> = repository.observeDiagnosticId().map(::supportCode)
}
