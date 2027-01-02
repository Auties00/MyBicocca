package it.attendance100.mybicocca.domain.usecase.privacy

import it.attendance100.mybicocca.domain.repository.PrivacySettingsRepository
import kotlinx.coroutines.flow.Flow
import javax.inject.Inject

/**
 * Streams whether usage and performance data (Firebase Performance traces and Analytics events)
 * may be collected, for the toggle in the security sheet.
 */
class ObserveUsageDataEnabledUseCase @Inject constructor(
    private val repository: PrivacySettingsRepository,
) {
    operator fun invoke(): Flow<Boolean> = repository.observeUsageDataEnabled()
}
