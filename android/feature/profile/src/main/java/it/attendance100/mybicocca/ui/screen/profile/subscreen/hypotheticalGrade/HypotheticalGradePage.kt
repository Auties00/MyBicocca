package it.attendance100.mybicocca.ui.screen.profile.subscreen.hypotheticalGrade

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandHorizontally
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.transcript.GradeRollup
import it.attendance100.mybicocca.ui.component.input.accentFieldColors
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.theme.accentText
import java.util.Locale

private const val MIN_PASSING_GRADE = 18
private const val MAX_GRADE = 31

/**
 * Pinned header of the hypothetical-average sheet: what the projection extends — the graded exam
 * count (arithmetic) or the graded credits (weighted) — once [rollup] has loaded.
 */
@Composable
fun hypotheticalGradeHeader(rollup: GradeRollup?, isWeighted: Boolean): SheetHeaderSpec =
    SheetHeaderSpec(
        title = stringResource(R.string.hyp_title),
        subtitle = rollup?.let {
            if (isWeighted) {
                stringResource(R.string.hyp_subtitle_weighted, formatCredits(it.gradedCreditsSum))
            } else {
                pluralStringResource(R.plurals.hyp_subtitle_arithmetic, it.gradedExamCount, it.gradedExamCount)
            }
        },
    )

private fun formatCredits(value: Float): String {
    val asInt = value.toInt()
    return if (value == asInt.toFloat()) asInt.toString() else String.format(Locale.getDefault(), "%.1f", value)
}

/**
 * Hypothetical-average calculator sheet page (titled by [hypotheticalGradeHeader]): a stat card showing the current arithmetic or
 * weighted average with an animated arrow to the projected value, a signed delta chip
 * beneath it, and the grade input — plus an optional CFU input in weighted mode. The
 * projection extends the displayed [currentArithmetic]/[currentWeighted] average — the same
 * value shown on the profile tile — with the hypothetical entry, using [GradeRollup] only
 * for the exam count (arithmetic) or credit total (weighted). Anchoring to the displayed
 * average keeps the projection consistent with what the user already sees, so a grade above
 * the current average always moves it up and vice versa. Out-of-range input is flagged
 * inline and produces no projection.
 */
@Composable
fun HypotheticalGradePage(
    rollup: GradeRollup?,
    currentArithmetic: Float?,
    currentWeighted: Float?,
    isWeighted: Boolean,
) {
    val primaryColor = MaterialTheme.colorScheme.accentText()
    val textColor = MaterialTheme.colorScheme.onSurface
    val grayColor = MaterialTheme.colorScheme.onSurfaceVariant

    var gradeText by rememberSaveable { mutableStateOf("") }
    var cfuText by rememberSaveable { mutableStateOf("") }

    val grade = gradeText.toIntOrNull()
    val cfu = cfuText.toIntOrNull()
    val gradeValid = grade != null && grade in MIN_PASSING_GRADE..MAX_GRADE

    val current = if (isWeighted) currentWeighted else currentArithmetic
    val projected: Float? = when {
        rollup == null || current == null || grade == null || !gradeValid -> null
        !isWeighted -> {
            val n = rollup.gradedExamCount
            (current * n + grade) / (n + 1)
        }

        cfu != null && cfu > 0 -> {
            val credits = rollup.gradedCreditsSum
            (current * credits + grade * cfu) / (credits + cfu)
        }
        else -> null
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(start = 24.dp, end = 24.dp, bottom = 24.dp),
    ) {
        Column(
            modifier = Modifier.fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            HypotheticalStatCard(
                title = if (isWeighted) {
                    stringResource(R.string.profile_weighted_average)
                } else {
                    stringResource(R.string.profile_arithmetic_average)
                },
                currentValue = current,
                newValue = projected,
                textColor = textColor,
                grayColor = grayColor,
                primaryColor = primaryColor,
            )
            DifferenceIndicator(difference = if (projected != null && current != null) projected - current else null)
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            OutlinedTextField(
                value = gradeText,
                onValueChange = { if (it.length <= 2) gradeText = it.filter(Char::isDigit) },
                label = { Text(stringResource(R.string.hyp_grade_label)) },
                placeholder = {
                    Text(
                        stringResource(R.string.hyp_grade_placeholder),
                        color = grayColor
                    )
                },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                singleLine = true,
                isError = grade != null && grade < MIN_PASSING_GRADE,
                supportingText = when {
                    grade != null && grade < MIN_PASSING_GRADE -> {
                        { Text(stringResource(R.string.hyp_grade_invalid)) }
                    }

                    grade != null && grade > MAX_GRADE -> {
                        { Text(stringResource(R.string.hyp_grade_too_high)) }
                    }
                    else -> null
                },
                modifier = Modifier.weight(1f),
                shape = RoundedCornerShape(16.dp),
                colors = accentFieldColors(),
            )

            if (isWeighted) {
                OutlinedTextField(
                    value = cfuText,
                    onValueChange = { if (it.length <= 2) cfuText = it.filter(Char::isDigit) },
                    label = { Text(stringResource(R.string.common_cfu)) },
                    placeholder = {
                        Text(
                            stringResource(R.string.common_optional),
                            color = grayColor
                        )
                    },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    singleLine = true,
                    isError = cfu != null && cfu <= 0,
                    supportingText = if (cfu != null && cfu <= 0) {
                        { Text(stringResource(R.string.hyp_cfu_invalid)) }
                    } else null,
                    modifier = Modifier.weight(1f),
                    shape = RoundedCornerShape(16.dp),
                    colors = accentFieldColors(),
                )
            }
        }

        Spacer(modifier = Modifier.height(16.dp))
    }
}

/** Current average with a "→ projected" suffix that expands in once a projection exists. */
@Composable
private fun HypotheticalStatCard(
    modifier: Modifier = Modifier,
    title: String,
    currentValue: Float?,
    newValue: Float?,
    textColor: Color,
    grayColor: Color,
    primaryColor: Color,
) {
    Card(
        modifier = modifier,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerHigh),
        shape = RoundedCornerShape(12.dp),
    ) {
        Column(
            modifier = Modifier
                .padding(12.dp)
                .fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text(text = title, color = grayColor, fontSize = 11.sp, maxLines = 1)
            Row(
                verticalAlignment = Alignment.Bottom,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(
                    text = currentValue?.let { String.format(Locale.getDefault(), "%.2f", it) } ?: "—",
                    color = textColor,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                )
                AnimatedVisibility(
                    visible = newValue != null,
                    enter = fadeIn() + expandHorizontally(),
                    exit = fadeOut() + shrinkHorizontally(),
                ) {
                    Row(
                        verticalAlignment = Alignment.Bottom,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Text(text = "→", color = grayColor, fontSize = 14.sp)
                        Text(
                            text = newValue?.let { String.format(Locale.getDefault(), "%.2f", it) } ?: "",
                            color = primaryColor,
                            fontSize = 18.sp,
                            fontWeight = FontWeight.Bold,
                        )
                    }
                }
            }
        }
    }
}

/**
 * Signed delta chip — green for gains, red for losses — in a fixed-height slot so the
 * layout does not shift as the chip appears and disappears.
 */
@Composable
private fun DifferenceIndicator(
    modifier: Modifier = Modifier,
    difference: Float?,
) {
    val isPositive = difference != null && difference >= 0

    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(20.dp),
        contentAlignment = Alignment.Center,
    ) {
        AnimatedVisibility(visible = difference != null, enter = fadeIn(), exit = fadeOut()) {
            val chipColor = if (isPositive) Color(0xFF4CAF50).copy(alpha = 0.15f) else Color(0xFFF44336).copy(alpha = 0.15f)
            val chipTextColor = if (isPositive) Color(0xFF2E7D32) else Color(0xFFC62828)

            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(chipColor)
                    .padding(horizontal = 8.dp, vertical = 2.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    modifier = Modifier.offset(y = (-2.85).dp),
                    text = difference?.let {
                        String.format(Locale.getDefault(), "%s%.2f", if (it >= 0) "+" else "", it)
                    } ?: "",
                    color = chipTextColor,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Medium,
                )
            }
        }
    }
}
