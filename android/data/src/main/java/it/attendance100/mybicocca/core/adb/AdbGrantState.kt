package it.attendance100.mybicocca.core.adb

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

enum class AdbGrantPhase {
    IDLE,
    SEARCHING,
    PORT_FOUND,
    PAIRING,
    GRANTED,
    ERROR,
}

data class AdbGrantUiState(
    val isPermissionGranted: Boolean = false,
    val phase: AdbGrantPhase = AdbGrantPhase.IDLE,
    val discoveredPort: Int? = null,
    val message: String = "",
    /** The last code typed for this attempt was not 6 digits; the attempt itself goes on. */
    val codeRejected: Boolean = false,
)

/**
 * Device-wide pairing state shared by the onboarding step, the CoffeecApp sheet and the
 * foreground service. The permission check is the source of truth; the phase only describes the
 * current pairing attempt.
 */
object AdbGrantState {
    private val _state = MutableStateFlow(AdbGrantUiState())
    val state: StateFlow<AdbGrantUiState> = _state.asStateFlow()

    fun isPermissionGranted(context: Context): Boolean =
        context.checkSelfPermission(Manifest.permission.WRITE_SECURE_SETTINGS) == PackageManager.PERMISSION_GRANTED

    fun refreshPermission(context: Context) {
        val granted = isPermissionGranted(context)
        _state.update { current ->
            when {
                granted -> current.copy(
                    isPermissionGranted = true,
                    phase = AdbGrantPhase.GRANTED,
                    message = "",
                )

                current.isPermissionGranted -> current.copy(
                    isPermissionGranted = false,
                    phase = AdbGrantPhase.IDLE,
                    discoveredPort = null,
                    message = "",
                )

                else -> current.copy(isPermissionGranted = false)
            }
        }
    }

    fun update(transform: (AdbGrantUiState) -> AdbGrantUiState) {
        _state.update(transform)
    }

    fun resetAttempt() {
        _state.update { current ->
            if (current.isPermissionGranted) current
            else AdbGrantUiState(isPermissionGranted = current.isPermissionGranted)
        }
    }
}
