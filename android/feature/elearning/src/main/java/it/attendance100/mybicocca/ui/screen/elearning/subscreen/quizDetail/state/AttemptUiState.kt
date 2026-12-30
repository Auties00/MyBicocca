package it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.state

import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptAnswer
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptId
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptPage
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptReview
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.LeftOutAnswer

/**
 * The attempt flow as the quiz sheet renders it: [Idle] when no attempt is open, [Loading]
 * while one starts or a review is fetched, [Resuming] while one already begun is opened again, which
 * the student may walk away from, [InProgress] for a live attempt, [Submitting] while
 * it finishes, [Overdue] when its time is up and it only waits for the student to submit it, and
 * [Reviewing] for a finished attempt's read-only review.
 */
sealed interface AttemptUiState {
    data object Idle : AttemptUiState
    data object Loading : AttemptUiState
    data object Resuming : AttemptUiState

    /**
     * A live attempt showing [page]; [answers] and [flagged] accumulate across page loads.
     *
     * @property unsaved The last save didn't reach E-Learning; it is tried again until it does.
     * @property turning Another page is on its way.
     * @property timeUp The time is up as far as this device can tell; E-Learning has the last word.
     * @property overdue E-Learning says that the time is up and has the answers, but still wants the
     *   attempt submitted.
     * @property late Some answers may have come too late for E-Learning to take them.
     * @property leftOut Answers kept on this device that gave way to E-Learning's.
     */
    data class InProgress(
        val attemptId: AttemptId,
        val page: AttemptPage,
        val answers: List<AttemptAnswer>,
        val flagged: Set<Int>,
        val unsaved: Boolean = false,
        val turning: Boolean = false,
        val timeUp: Boolean = false,
        val overdue: Boolean = false,
        val late: Boolean = false,
        val leftOut: List<LeftOutAnswer> = emptyList(),
    ) : AttemptUiState
    data class Overdue(val attemptId: AttemptId) : AttemptUiState
    data class Submitting(val attemptId: AttemptId) : AttemptUiState
    data class Reviewing(val review: AttemptReview) : AttemptUiState
}
