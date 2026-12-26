package it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext

import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptAnswer
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptQuestion
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.state.ChoiceOption
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.state.ClozeSegment
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.state.QuestionUiModel
import org.jsoup.Jsoup

/**
 * Answers kept on this device, compared with those E-Learning has.
 *
 * @property toSend Answers E-Learning has nothing newer for.
 * @property leftOut Answers to questions E-Learning has got another one to meanwhile, which stays.
 */
data class UnsentAnswers(val toSend: List<AttemptAnswer>, val leftOut: List<LeftOutAnswer>)

/** @property text What the student had answered here, for them to give it again; empty when unreadable. */
data class LeftOutAnswer(val slot: Int, val text: String)

/**
 * An answer kept here is the newer one while E-Learning still has what it had when that was given,
 * or what this device sent since. The first of these counts only with its sequence number, which
 * goes up when the attempt moves on elsewhere. Without that knowledge only a question still open on
 * E-Learning gets the answer.
 */
fun List<AttemptAnswer>.comparedWith(questions: List<AttemptQuestion>): UnsentAnswers {
    val toSend = mutableListOf<AttemptAnswer>()
    val leftOut = mutableListOf<LeftOutAnswer>()
    forEach { kept ->
        val model = questions.firstOrNull { it.slot == kept.slot }?.parseQuestion()?.model
        val theirs = model?.savedAnswer()
        val ours = kept.fields.filterKeys { it in theirs?.fields.orEmpty() }
        val known = kept.known
        when {
            model == null || theirs == null || ours.isEmpty() -> leftOut += LeftOutAnswer(kept.slot, "")
            ours == theirs.fields -> Unit
            if (known == null) theirs.isOpen else known.any(model::isStill) ->
                // With the hidden fields of now: they say where the attempt has got to.
                toSend += AttemptAnswer(kept.slot, model.baseFields + ours, known = listOf(model.onElearning()))
            ours.all { (name, value) -> value.readsAs(theirs.fields[name]) } -> Unit
            else -> leftOut += LeftOutAnswer(kept.slot, model.textOf(ours))
        }
    }
    return UnsentAnswers(toSend, leftOut)
}

/** What E-Learning has for the question: its answer, and the sequence number if the page gives one. */
fun QuestionUiModel.onElearning(): Map<String, String> =
    baseFields.filterKeys(::isSequence) + savedAnswer()?.fields.orEmpty()

private fun QuestionUiModel.isStill(known: Map<String, String>) =
    onElearning().all { (name, value) -> value.readsAs(known[name]) || (isSequence(name) && name !in known) }

/** Moodle keeps short answers without the blanks around them. */
private fun String.readsAs(other: String?) = other != null && trim(*BLANKS) == other.trim(*BLANKS)

/** Whether [questions] have this answer, but not with the same blanks around it. */
fun AttemptAnswer.differsInBlanks(questions: List<AttemptQuestion>): Boolean {
    val theirs = questions.firstOrNull { it.slot == slot }?.parseQuestion()?.model?.savedAnswer()?.fields.orEmpty()
    val ours = fields.filterKeys { it in theirs }
    return ours.isNotEmpty() && ours != theirs && ours.all { (name, value) -> value.readsAs(theirs[name]) }
}

/** Whether E-Learning is known to have exactly this answer. */
val AttemptAnswer.hasArrived: Boolean
    get() = known?.singleOrNull()?.filterKeys { !isSequence(it) }
        ?.let { it.isNotEmpty() && it.all { (name, value) -> fields[name] == value } } ?: false

/** The answer after it was sent; until E-Learning says so, it may have this one or an earlier one. */
fun AttemptAnswer.sent(sent: Map<String, String>, arrived: Boolean): AttemptAnswer {
    // Its arrival itself makes the sequence number go up.
    val now = sent.filterKeys { !isSequence(it) }
    return copy(known = if (arrived) listOf(now) else known?.let { (it + listOf(now)).distinct() })
}

private fun isSequence(name: String) = name.endsWith("sequencecheck")

/** An answer in words, as the question shows it. */
private fun QuestionUiModel.textOf(fields: Map<String, String>): String = when (this) {
    is QuestionUiModel.SingleChoice -> options.filter { it.value == fields[fieldName] }.joinToString { it.text() }
    is QuestionUiModel.MultiChoice -> options.filter { fields[it.fieldName] == "1" }.joinToString { it.text() }
    is QuestionUiModel.TextEntry -> fields[fieldName].orEmpty()
    is QuestionUiModel.Essay -> fields[fieldName].orEmpty()
    is QuestionUiModel.Cloze -> segments.mapNotNull { gap ->
        when (gap) {
            is ClozeSegment.TextGap -> fields[gap.fieldName]
            is ClozeSegment.MenuGap -> gap.options.firstOrNull { it.value == fields[gap.fieldName] }?.label
            is ClozeSegment.TextChunk -> null
        }?.takeIf { it.isNotBlank() }
    }.joinToString()
    is QuestionUiModel.Unsupported -> ""
}

private fun ChoiceOption.text(): String = Jsoup.parseBodyFragment(labelHtml).text()

private class SavedAnswer(val fields: Map<String, String>, val isOpen: Boolean)

/** What E-Learning has for a question; null when the app can't read its answer. */
private fun QuestionUiModel.savedAnswer(): SavedAnswer? = when (this) {
    is QuestionUiModel.SingleChoice -> {
        val selected = options.firstOrNull { it.initiallySelected }?.value.orEmpty()
        SavedAnswer(mapOf(fieldName to selected), isOpen = selected.isEmpty() || selected == NO_CHOICE)
    }

    is QuestionUiModel.MultiChoice -> SavedAnswer(
        options.associate { it.fieldName to if (it.initiallySelected) "1" else "0" },
        isOpen = options.none { it.initiallySelected },
    )

    is QuestionUiModel.TextEntry -> SavedAnswer(mapOf(fieldName to initialValue), isOpen = initialValue.isBlank())
    is QuestionUiModel.Essay -> SavedAnswer(mapOf(fieldName to initialValue), isOpen = initialValue.isBlank())
    is QuestionUiModel.Cloze -> {
        val texts = segments.filterIsInstance<ClozeSegment.TextGap>()
        val menus = segments.filterIsInstance<ClozeSegment.MenuGap>()
        SavedAnswer(
            texts.associate { it.fieldName to it.initialValue } + menus.associate { it.fieldName to it.initialValue },
            isOpen = texts.all { it.initialValue.isBlank() } && menus.all { it.initialValue.isEmpty() || it.initialValue == NO_MENU_CHOICE },
        )
    }

    is QuestionUiModel.Unsupported -> null
}

/** What PHP's trim() takes away. */
private val BLANKS = charArrayOf(' ', '\t', '\n', '\r', '\u0000', '\u000B')

/** Moodle's own option for taking a choice back. */
private const val NO_CHOICE = "-1"
private const val NO_MENU_CHOICE = "0"
