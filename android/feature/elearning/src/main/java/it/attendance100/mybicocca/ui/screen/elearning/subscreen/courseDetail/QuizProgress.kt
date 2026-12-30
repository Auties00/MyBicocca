package it.attendance100.mybicocca.ui.screen.elearning.subscreen.courseDetail

import it.attendance100.mybicocca.domain.model.elearning.course.CompletionState
import it.attendance100.mybicocca.domain.model.elearning.quiz.Quiz

/** How many of a course's quizzes that Moodle tracks are done. */
data class QuizProgress(val done: Int, val tracked: Int)

/** Worth a bar when there are a few quizzes and Moodle tracks at least half of them; null otherwise. */
fun quizProgress(quizzes: List<Quiz>, completion: Map<Int, CompletionState>): QuizProgress? {
    val tracked = quizzes.mapNotNull { completion[it.cmId] }.filter { it.isTracked }
    if (quizzes.size < 2 || tracked.size * 2 < quizzes.size) return null
    return QuizProgress(done = tracked.count { it.isCompleted }, tracked = tracked.size)
}
