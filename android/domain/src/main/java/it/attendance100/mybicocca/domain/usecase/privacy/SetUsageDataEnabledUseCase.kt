package it.attendance100.mybicocca.domain.usecase.privacy

import it.attendance100.mybicocca.domain.repository.PrivacySettingsRepository
import javax.inject.Inject

/**
 * Persists the usage-data opt-in. Opting out also gives the install a new diagnostic id, so data
 * sent after opting back in can't be linked to what came before.
 */
class SetUsageDataEnabledUseCase @Inject constructor(
    private val repository: PrivacySettingsRepository,
) {
    suspend operator fun invoke(enabled: Boolean) = repository.setUsageDataEnabled(enabled)
}
