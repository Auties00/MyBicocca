package it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptAnswer
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptQuestion
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.LeftOutAnswer
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.comparedWith
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.parseQuestion
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.state.ClozeSegment
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.state.QuestionUiModel
import org.junit.Test

/** Questions answered inside their own text, in fields and menus, as Moodle writes them. */
class QuestionWithGapsTest {

    private fun question(field: String = "", menu: String = "", sequence: Int = 1) = AttemptQuestion(
        slot = 3, type = "multianswer", pageIndex = 0,
        html = """
            <div class="formulation clearfix">
              <input type="hidden" name="q7:3_:sequencecheck" value="$sequence">
              <p>The capital of France is
                <span class="subquestion"><label class="subq accesshide" for="a">Answer 1</label>
                <input type="text" name="q7:3_sub1_answer" value="$field" id="a" size="1"></span>
                and it lies on the
                <span class="subquestion"><label class="subq visually-hidden" for="b">Answer 2</label>
                <select id="b" class="select menuq7:3_sub2_answer" name="q7:3_sub2_answer">
                  <option value="">&nbsp;</option>
                  <option value="0"${if (menu == "0") " selected" else ""}>Seine</option>
                  <option value="1"${if (menu == "1") " selected" else ""}>Rh&ocirc;ne</option>
                </select></span>.</p>
            </div>
        """.trimIndent(),
        state = "todo", mark = null, maxMark = 1.0, flagged = false, sequenceCheck = "$sequence",
    )

    private fun AttemptQuestion.gaps() = parseQuestion().model as QuestionUiModel.Cloze

    @Test
    fun `the gaps stand between the pieces of the text they belong to`() {
        val segments = question(field = "Paris", menu = "0").gaps().segments
        assertThat(segments.map { it::class }).containsExactly(
            ClozeSegment.TextChunk::class, ClozeSegment.TextGap::class,
            ClozeSegment.TextChunk::class, ClozeSegment.MenuGap::class, ClozeSegment.TextChunk::class,
        ).inOrder()
        assertThat((segments[0] as ClozeSegment.TextChunk).html).contains("The capital of France is")
        assertThat((segments[0] as ClozeSegment.TextChunk).html).doesNotContain("Answer 1")
        val field = segments[1] as ClozeSegment.TextGap
        assertThat(field.fieldName).isEqualTo("q7:3_sub1_answer")
        assertThat(field.initialValue).isEqualTo("Paris")
        assertThat((segments[2] as ClozeSegment.TextChunk).html).contains("and it lies on the")
        assertThat((segments[2] as ClozeSegment.TextChunk).html).doesNotContain("Answer 2")
        val menu = segments[3] as ClozeSegment.MenuGap
        assertThat(menu.fieldName).isEqualTo("q7:3_sub2_answer")
        assertThat(menu.options.map { it.label }).containsExactly("", "Seine", "Rh\u00f4ne").inOrder()
        assertThat(menu.initialValue).isEqualTo("0")
    }

    private val changed = AttemptAnswer(
        slot = 3,
        fields = mapOf("q7:3_:sequencecheck" to "1", "q7:3_sub1_answer" to "Paris", "q7:3_sub2_answer" to "0"),
        known = listOf(mapOf("q7:3_:sequencecheck" to "1", "q7:3_sub1_answer" to "Lyon", "q7:3_sub2_answer" to "")),
    )

    @Test
    fun `gaps filled in during an outage go when E-Learning still has the ones before`() {
        val unsent = listOf(changed).comparedWith(listOf(question(field = "Lyon")))
        assertThat(unsent.leftOut).isEmpty()
        assertThat(unsent.toSend.single().fields).isEqualTo(changed.fields)
    }

    @Test
    fun `gaps filled in elsewhere meanwhile stay, with the ones given here told in words`() {
        val unsent = listOf(changed).comparedWith(listOf(question(field = "Nice", menu = "1", sequence = 2)))
        assertThat(unsent.toSend).isEmpty()
        assertThat(unsent.leftOut).containsExactly(LeftOutAnswer(3, "Paris, Seine"))
    }

    @Test
    fun `gaps E-Learning already has are neither sent nor told`() {
        val unsent = listOf(changed).comparedWith(listOf(question(field = "Paris", menu = "0", sequence = 2)))
        assertThat(unsent.toSend).isEmpty()
        assertThat(unsent.leftOut).isEmpty()
    }
}
