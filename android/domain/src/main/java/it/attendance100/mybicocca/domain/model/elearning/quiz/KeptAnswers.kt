package it.attendance100.mybicocca.domain.model.elearning.quiz

/**
 * The answers of one attempt that this device keeps because the platform may not have them.
 *
 * @property quizId Quiz of the attempt; null when an older version of the app kept the answers.
 * @property quizName Its name, for when the quiz isn't on this device any more.
 */
data class KeptAnswers(
    val attemptId: AttemptId,
    val quizId: QuizId?,
    val quizName: String?,
    val answers: List<AttemptAnswer>,
)
