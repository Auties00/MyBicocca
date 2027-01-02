package it.attendance100.mybicocca.ui.screen.elearning.subscreen.courseDetail

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.elearning.course.CompletionState
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.domain.model.elearning.quiz.Quiz
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizId
import org.junit.Test

class QuizProgressTest {

    private fun quizzes(count: Int) = (1..count).map {
        Quiz(QuizId(it), CourseId(3), it, "Quiz $it", null, null, null, null, null, null, 1, null, 1.0, 1.0, null, null, null)
    }

    private fun completion(vararg done: Boolean) = done.withIndex().associate { (index, isDone) ->
        val cmId = index + 1
        cmId to CompletionState(cmId, isDone, completedAt = null, isManual = false, isAutomatic = true, isTracked = true)
    }

    @Test
    fun `the quizzes still to do count, and those Moodle doesn't track are left out`() {
        assertThat(quizProgress(quizzes(4), completion(true, false, false))).isEqualTo(QuizProgress(done = 1, tracked = 3))
        assertThat(quizProgress(quizzes(2), completion(false, false))).isEqualTo(QuizProgress(done = 0, tracked = 2))
    }

    @Test
    fun `no bar for a single quiz, or when Moodle tracks less than half of them`() {
        assertThat(quizProgress(quizzes(1), completion(true))).isNull()
        assertThat(quizProgress(quizzes(3), completion(true))).isNull()
        assertThat(quizProgress(quizzes(2), completion(true))).isEqualTo(QuizProgress(done = 1, tracked = 1))
    }
}
