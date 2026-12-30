package it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.state

import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptId

/**
 * One-shot events of the quiz sheet: attempt lifecycle markers ([AttemptStarted],
 * [AttemptSubmitted]) and [RefreshFailed], which carries refresh and attempt-action failures
 * alike and surfaces as an error snackbar. [AttemptClosed] says that the platform had already
 * ended the attempt, [TimeUp] that it was submitted at the end of the time, perhaps too late for the
 * last answers, [NotSubmitted] that the platform gave it up because nobody submitted it in time, and
 * [Unclear] that neither its answer nor its list says whether the attempt was submitted.
 */
sealed interface QuizDetailOneShotEvent {
    data class AttemptStarted(val id: AttemptId) : QuizDetailOneShotEvent
    data class AttemptSubmitted(val id: AttemptId) : QuizDetailOneShotEvent
    data class AttemptClosed(val cause: Throwable) : QuizDetailOneShotEvent
    data class TimeUp(val late: Boolean) : QuizDetailOneShotEvent
    data object NotSubmitted : QuizDetailOneShotEvent
    data class Unclear(val cause: Throwable) : QuizDetailOneShotEvent
    data class RefreshFailed(val cause: Throwable) : QuizDetailOneShotEvent
}
