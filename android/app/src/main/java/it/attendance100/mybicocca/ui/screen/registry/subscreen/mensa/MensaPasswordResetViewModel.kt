package it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.domain.model.mensa.MensaPasswordResetError
import it.attendance100.mybicocca.domain.model.mensa.MensaPasswordResetResult
import it.attendance100.mybicocca.domain.model.mensa.asMensaLoginEmail
import it.attendance100.mybicocca.domain.repository.MensaRepository
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

data class MensaPasswordResetState(
    val email: String = "",
    val submitting: Boolean = false,
    val sentToEmail: String? = null,
    val error: MensaPasswordResetError? = null,
) {
    val canSubmit: Boolean get() = !submitting && email.isNotBlank()
}

@HiltViewModel
class MensaPasswordResetViewModel @Inject constructor(
    private val repository: MensaRepository,
) : ViewModel() {

    private val _state = MutableStateFlow(MensaPasswordResetState())
    val state: StateFlow<MensaPasswordResetState> = _state.asStateFlow()

    /** Resets transient state and prefills [initialEmail] whenever the reset page opens. */
    fun open(initialEmail: String?) {
        _state.value = MensaPasswordResetState(email = initialEmail.orEmpty().trim())
    }

    fun setEmail(value: String) {
        _state.update { it.copy(email = value, error = null) }
    }

    fun submit() {
        val current = _state.value
        if (!current.canSubmit) return
        val normalized = current.email.asMensaLoginEmail()
        _state.update { it.copy(submitting = true, error = null) }
        viewModelScope.launch {
            val result = try {
                repository.requestPasswordReset(normalized)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                MensaPasswordResetResult.Failed(MensaPasswordResetError.Network)
            }
            _state.update {
                when (result) {
                    is MensaPasswordResetResult.Sent -> it.copy(
                        submitting = false,
                        sentToEmail = normalized,
                        error = null,
                    )
                    is MensaPasswordResetResult.Failed -> it.copy(
                        submitting = false,
                        error = result.error,
                    )
                }
            }
        }
    }

    /** Returns from the confirmation view back to the email input to try another address. */
    fun tryAnotherEmail() {
        _state.update { it.copy(sentToEmail = null, error = null) }
    }
}
