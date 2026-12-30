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
 * @property arrived Answers E-Learning has already.
 */
data class UnsentAnswers(
    val toSend: List<AttemptAnswer>,
    val leftOut: List<LeftOutAnswer>,
    val arrived: List<AttemptAnswer> = emptyList(),
)

/** @property text What the student had answered here, for them to give it again; empty when unreadable. */
data class LeftOutAnswer(val slot: Int, val text: String)

/**
 * An answer kept here is the newer one while E-Learning still has what it had when that was given,
 * or what this device sent since. Both count only with their sequence number, which goes up when the
 * attempt moves on elsewhere. An answer that E-Learning's web page saves on its own leaves the number
 * as it is, but says so. Without that knowledge only a question still open on E-Learning gets the
 * answer, and one that was checked there, and can't be answered any more, never does.
 */
fun List<AttemptAnswer>.comparedWith(questions: List<AttemptQuestion>): UnsentAnswers {
    val toSend = mutableListOf<AttemptAnswer>()
    val leftOut = mutableListOf<LeftOutAnswer>()
    val arrived = mutableListOf<AttemptAnswer>()
    forEach { kept ->
        val question = questions.firstOrNull { it.slot == kept.slot }
        val model = question?.parseQuestion()?.model
        val theirs = model?.savedAnswer()
        val ours = kept.fields.filterKeys { it in theirs?.fields.orEmpty() }
        val known = kept.known
        when {
            question == null || model == null || theirs == null || ours.isEmpty() -> leftOut += LeftOutAnswer(kept.slot, "")
            ours == theirs.fields -> arrived += kept
            question.isLocked() ->
                if (ours.all { (name, value) -> value.readsAs(theirs.fields[name]) }) arrived += kept
                else leftOut += LeftOutAnswer(kept.slot, model.textOf(ours))
            if (known == null) theirs.isOpen && !question.isAutosaved else known.any(question::isStill) ->
                // With the hidden fields of now: they say where the attempt has got to.
                toSend += AttemptAnswer(
                    slot = kept.slot,
                    fields = model.baseFields + ours,
                    known = listOf(question.onElearning()),
                    text = model.textOf(ours),
                    number = question.number,
                )
            ours.all { (name, value) -> value.readsAs(theirs.fields[name]) } -> arrived += kept
            else -> leftOut += LeftOutAnswer(kept.slot, model.textOf(ours))
        }
    }
    return UnsentAnswers(toSend, leftOut, arrived)
}

/**
 * What E-Learning has for the question: its answer, the sequence number if the page gives one, and
 * for an answer the web page saved on its own the time of that, which nothing else tells apart.
 */
fun AttemptQuestion.onElearning(): Map<String, String> {
    val model = parseQuestion().model
    val savedAt = if (isAutosaved) mapOf(SAVED_AT to lastActionAt?.epochSecond.toString()) else emptyMap()
    return model.baseFields.filterKeys(::isSequence) + model.savedAnswer()?.fields.orEmpty() + savedAt
}

private fun AttemptQuestion.isStill(known: Map<String, String>): Boolean {
    val now = onElearning()
    if (now.any { (name, value) -> !isNote(name) && !value.readsAs(known[name]) }) return false
    val number = now.entries.firstOrNull { isSequence(it.key) }
    val sentWith = known[SENT_WITH]
    return when {
        // It can only have arrived as the next one, or not at all if E-Learning had the same already.
        sentWith != null -> !isAutosaved && number?.value.let { it == sentWith || it == sentWith.toIntOrNull()?.plus(1)?.toString() }
        isAutosaved -> known[SAVED_AT] == now[SAVED_AT] && known[number?.key] == number?.value
        else -> number == null || number.key !in known || known[number.key] == number.value
    }
}

/** Whether the question can't be answered any more, as once it has been checked on the web. */
private fun AttemptQuestion.isLocked(): Boolean {
    val inputs = Jsoup.parseBodyFragment(html).select(
        "div.formulation input:not([type=hidden]):not([type=submit]):not([type=button]), " +
            "div.formulation select, div.formulation textarea",
    )
    return inputs.isNotEmpty() && inputs.all { it.hasAttr("disabled") || it.hasAttr("readonly") }
}

/** Whether the review of an ended attempt shows this answer; null when that can't be told from it. */
fun AttemptAnswer.isIn(review: List<AttemptQuestion>): Boolean? {
    val theirs = review.firstOrNull { it.slot == slot }?.parseQuestion()?.model?.savedAnswer()?.fields ?: return null
    val ours = fields.filterKeys { it in theirs }
    if (ours.isEmpty()) return null
    return ours.all { (name, value) -> value.readsAs(theirs[name]) }
}

/** An answer in words, as this question shows it. */
fun AttemptQuestion.textOf(fields: Map<String, String>): String = parseQuestion().model.textOf(fields)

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
    get() = known?.singleOrNull()?.filterKeys { !isNote(it) }
        ?.let { it.isNotEmpty() && it.all { (name, value) -> fields[name] == value } } ?: false

/** The answer after it was sent; until E-Learning says so, it may have this one or an earlier one. */
fun AttemptAnswer.sent(sent: Map<String, String>, arrived: Boolean): AttemptAnswer {
    // Its arrival itself makes the sequence number go up.
    val number = sent.entries.firstOrNull { isSequence(it.key) }?.value
    val now = sent.filterKeys { !isNote(it) } + (number?.let { mapOf(SENT_WITH to it) } ?: emptyMap())
    return copy(known = if (arrived) listOf(now) else known?.let { (it + listOf(now)).distinct() })
}

/** The answer after E-Learning refused the save it was [before]; that changed nothing there. */
fun AttemptAnswer.refused(before: AttemptAnswer): AttemptAnswer {
    val noted = before.sent(before.fields, arrived = false).known.orEmpty() - before.known.orEmpty().toSet()
    return copy(known = known?.minus(noted.toSet()))
}

/**
 * These answers as they fit after a save of this device whose answer got lost. Where one was sent
 * with the sequence number it still has, that save may have made it go up; where one was sent with a
 * later number, as after several saves without a new page, that is the next to try. Null when no such
 * save is known, or when it had all that is here now: then E-Learning has them, or somebody else's instead.
 */
fun List<AttemptAnswer>.afterOwnSave(): List<AttemptAnswer>? {
    if (all { answer -> answer.sentAsNow().let { sent -> sent.isNotEmpty() && sent.all(answer::isAs) } }) return null
    return map { it.next() }.takeIf { it != this }
}

/** What was sent for the question with the sequence number the answer still has. */
private fun AttemptAnswer.sentAsNow(): List<Map<String, String>> =
    known.orEmpty().filter { it[SENT_WITH] != null && it[SENT_WITH] == sequence()?.value }

private fun AttemptAnswer.isAs(sent: Map<String, String>) =
    sent.all { (name, value) -> isNote(name) || fields[name] == value }

private fun AttemptAnswer.next(): AttemptAnswer {
    val (name, number) = sequence() ?: return this
    val now = number.toIntOrNull() ?: return this
    val next = if (sentAsNow().isNotEmpty()) now + 1
    else known.orEmpty().mapNotNull { it[SENT_WITH]?.toIntOrNull() }.filter { it > now }.minOrNull() ?: return this
    return copy(fields = fields + (name to "$next"))
}

private fun AttemptAnswer.sequence() = fields.entries.firstOrNull { isSequence(it.key) }

private fun isSequence(name: String) = name.endsWith("sequencecheck")

/** What stands beside the answer itself in [AttemptAnswer.known]. */
private fun isNote(name: String) = isSequence(name) || name == SENT_WITH || name == SAVED_AT

/** The sequence number an answer was sent with, and the time of one the web page saved on its own. */
private const val SENT_WITH = "sent:with"
private const val SAVED_AT = "saved:at"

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
