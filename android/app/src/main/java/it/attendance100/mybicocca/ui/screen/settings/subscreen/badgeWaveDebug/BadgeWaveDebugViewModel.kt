package it.attendance100.mybicocca.ui.screen.settings.subscreen.badgeWaveDebug

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.settings.BadgeCardTheme
import it.attendance100.mybicocca.domain.usecase.account.GetUserPhotoUseCase
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.settings.ObserveBadgeCardThemeUseCase
import it.attendance100.mybicocca.domain.usecase.settings.SetBadgeCardThemeUseCase
import it.attendance100.mybicocca.ui.screen.profile.component.BadgeWaveDebugState
import it.attendance100.mybicocca.ui.screen.profile.component.WaveSpec
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.mapLatest
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.io.File
import javax.inject.Inject

/**
 * Backing state for [BadgeWaveDebugPage] and the debug quick-trigger pill on `ProfileScreen`.
 *
 * Edits push into [BadgeWaveDebugState] so the tuned [WaveSpec] applies immediately across the
 * Profile badge, the CoffeecApp NFC overlay and the Onboarding preview; finish toggles are ignored
 * while [BadgeWaveDebugState.isWaveRunning] is true.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@HiltViewModel
class BadgeWaveDebugViewModel @Inject constructor(
    observeActiveAccount: ObserveActiveAccountUseCase,
    private val getUserPhoto: GetUserPhotoUseCase,
    observeBadgeCardTheme: ObserveBadgeCardThemeUseCase,
    private val setBadgeCardThemeUseCase: SetBadgeCardThemeUseCase,
) : ViewModel() {

    val account: StateFlow<Account?> = observeActiveAccount()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    val activeCareer: StateFlow<Career?> = account
        .map { acc ->
            val selectedId = acc?.academic?.selectedCareerId
            acc?.academic?.careers?.firstOrNull { it.id == selectedId }
                ?: acc?.academic?.careers?.firstOrNull()
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    val photoFile: StateFlow<File?> = account
        .mapLatest { acc ->
            if (acc == null) return@mapLatest null
            val path = runCatching { getUserPhoto(acc.id) }.getOrNull().orEmpty()
            path.takeIf { it.isNotBlank() }?.let(::File)?.takeIf { it.exists() }
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    val badgeCardTheme: StateFlow<BadgeCardTheme> = observeBadgeCardTheme()
        .stateIn(viewModelScope, SharingStarted.Eagerly, BadgeCardTheme.Default)

    val spec: StateFlow<WaveSpec> = BadgeWaveDebugState.specOverride
        .map { it ?: WaveSpec.Default }
        .stateIn(viewModelScope, SharingStarted.Eagerly, BadgeWaveDebugState.specOverride.value ?: WaveSpec.Default)

    val isWaveRunning: StateFlow<Boolean> = BadgeWaveDebugState.isWaveRunning

    fun updateSpec(transform: (WaveSpec) -> WaveSpec) {
        val next = transform(spec.value)
        BadgeWaveDebugState.updateSpec(next)
    }

    fun resetSpec() {
        BadgeWaveDebugState.updateSpec(null)
    }

    fun toggleFinish() {
        if (BadgeWaveDebugState.isWaveRunning.value) return
        val next = when (badgeCardTheme.value) {
            BadgeCardTheme.Default -> BadgeCardTheme.White
            BadgeCardTheme.White -> BadgeCardTheme.Default
        }
        viewModelScope.launch {
            setBadgeCardThemeUseCase(next)
        }
    }
}
