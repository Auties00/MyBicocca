package it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail

import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptId
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.state.AttemptUiState
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Lets the quiz page and [WaitingAnswers] send an attempt's answers one after the other, never
 * together. The page goes first: it says when it wants an attempt, and which one it has open.
 */
@Singleton
class AttemptTurns @Inject constructor() {
    private class Turn {
        val mutex = Mutex()
        val wanted = AtomicInteger()
    }

    private val turns = ConcurrentHashMap<AttemptId, Turn>()
    private val pages = MutableStateFlow<List<StateFlow<AttemptUiState>>>(emptyList())

    /** The attempts open on a quiz page. */
    @OptIn(ExperimentalCoroutinesApi::class)
    val open: Flow<Set<AttemptId>> = pages.flatMapLatest { pages ->
        if (pages.isEmpty()) flowOf(emptySet())
        else combine(pages) { states -> states.mapNotNull { it.attemptId }.toSet() }
    }.distinctUntilChanged()

    fun opened(page: StateFlow<AttemptUiState>) = pages.update { it + page }

    fun closed(page: StateFlow<AttemptUiState>) = pages.update { pages -> pages.filterNot { it === page } }

    suspend fun <T> ofPage(id: AttemptId, block: suspend () -> T): T {
        val turn = turnOf(id)
        turn.wanted.incrementAndGet()
        return try {
            turn.mutex.withLock { block() }
        } finally {
            turn.wanted.decrementAndGet()
        }
    }

    /** Runs [block] unless the page has the attempt; it should stop once the page wants it. */
    suspend fun <T> inBackground(id: AttemptId, block: suspend (isWanted: () -> Boolean) -> T): T? {
        val turn = turnOf(id)
        val isWanted = { turn.wanted.get() > 0 || pages.value.any { it.value.attemptId == id } }
        return turn.mutex.withLock { if (isWanted()) null else block(isWanted) }
    }

    private fun turnOf(id: AttemptId) = turns.computeIfAbsent(id) { Turn() }

    private val AttemptUiState.attemptId: AttemptId?
        get() = when (this) {
            is AttemptUiState.InProgress -> attemptId
            is AttemptUiState.Submitting -> attemptId
            is AttemptUiState.Overdue -> attemptId
            AttemptUiState.Idle, AttemptUiState.Loading, AttemptUiState.Resuming, is AttemptUiState.Reviewing -> null
        }
}
