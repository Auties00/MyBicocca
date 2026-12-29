package it.attendance100.mybicocca.domain.model.elearning.quiz

import java.time.Instant

/**
 * The answers of one attempt that this device keeps because the platform may not have them.
 *
 * @property quizId Quiz of the attempt; null when an older version of the app kept the answers.
 * @property quizName Its name, for when the quiz isn't on this device any more.
 * @property endsAt When its time is up, if this device ever knew.
 * @property graceSeconds Extra time to submit after that, 0 without any; null when it isn't known.
 * @property isWaitingTold The student knows that they wait here because the quiz is hidden.
 */
data class KeptAnswers(
    val attemptId: AttemptId,
    val quizId: QuizId?,
    val quizName: String?,
    val answers: List<AttemptAnswer>,
    val endsAt: Instant? = null,
    val graceSeconds: Long? = null,
    val isWaitingTold: Boolean = false,
)
