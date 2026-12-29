package it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.ui.component.button.PrimaryActionButton
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.component.modal.SheetHeight

object EndedAnswersTestTags {
    const val WINDOW = "ended_answers_window"
    const val SEEN = "ended_answers_seen"
}

/** Tells the student, wherever they are in the app, which answers an ended attempt went without. */
@Composable
fun EndedAnswersWindow(viewModel: EndedAnswersViewModel = hiltViewModel()) {
    val attempt by viewModel.attempt.collectAsStateWithLifecycle()
    val shown = attempt ?: return
    // Only the button puts it away: these words are nowhere else.
    PredictiveModalBottomSheet(
        onDismiss = {},
        height = SheetHeight.WrapContent,
        gesturesEnabled = false,
        confirmDismiss = { false },
    ) {
        EndedAnswersContent(shown, onSeen = { viewModel.onSeen(shown) })
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun EndedAnswersContent(attempt: EndedAttempt, onSeen: () -> Unit, modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    Column(
        modifier = modifier
            .fillMaxWidth()
            .navigationBarsPadding()
            .padding(start = 24.dp, end = 24.dp, top = 4.dp, bottom = 24.dp)
            .testTag(EndedAnswersTestTags.WINDOW),
        verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        Column(
            modifier = Modifier
                .weight(1f, fill = false)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Column {
                Text(
                    // Nothing may be claimed that the words below leave open.
                    text = stringResource(
                        if (attempt.missing.isEmpty() && attempt.waiting.isEmpty()) R.string.elearning_quiz_ended_title_unsure
                        else R.string.elearning_quiz_ended_title,
                    ),
                    style = MaterialTheme.typography.headlineSmallEmphasized,
                    color = scheme.onSurface,
                    modifier = Modifier.semantics { heading() },
                )
                attempt.quizName?.let {
                    Text(text = it, style = MaterialTheme.typography.titleSmall, color = scheme.onSurfaceVariant)
                }
            }
            Answers(attempt.missing) { stringResource(R.string.elearning_quiz_ended_missing) }
            Answers(attempt.unsure) { stringResource(R.string.elearning_quiz_ended_unsure) }
            Answers(attempt.waiting) { stringResource(R.string.elearning_quiz_hidden_waiting) }
            Answers(attempt.replaced) {
                pluralStringResource(
                    R.plurals.elearning_quiz_answers_left_out,
                    attempt.replaced.size,
                    attempt.replaced.joinToString { it.shownNumber },
                )
            }
        }
        PrimaryActionButton(
            text = stringResource(R.string.elearning_quiz_ended_seen),
            onClick = onSeen,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 56.dp)
                .testTag(EndedAnswersTestTags.SEEN),
        )
    }
}

/** What has become of [answers], in words, and then each of them; nothing without any. */
@Composable
private fun Answers(answers: List<EndedAnswer>, words: @Composable () -> String) {
    if (answers.isEmpty()) return
    Text(
        text = words(),
        style = MaterialTheme.typography.bodyLarge,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    answers.forEach { Answer(it) }
}

@Composable
private fun Answer(answer: EndedAnswer) {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp)) {
            Text(
                text = stringResource(R.string.elearning_quiz_ended_question, answer.shownNumber),
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            SelectionContainer {
                Text(text = answer.text.ifBlank { "—" }, style = MaterialTheme.typography.bodyLarge)
            }
        }
    }
}

private val EndedAnswer.shownNumber: String get() = number ?: slot.toString()
