package it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import javax.inject.Inject

/** Holds the ended attempt that [EndedAnswersWindow] tells the student about. */
@HiltViewModel
class EndedAnswersViewModel @Inject constructor(private val waiting: WaitingAnswers) : ViewModel() {
    val attempt: StateFlow<EndedAttempt?> =
        waiting.ended.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    fun onSeen(attempt: EndedAttempt) {
        viewModelScope.launch { waiting.seen(attempt) }
    }
}
