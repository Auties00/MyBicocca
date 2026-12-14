package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.os.selectAppLanguage
import it.attendance100.mybicocca.ui.component.button.MorphKnob
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.screen.settings.subscreen.language.LOCALE_SYSTEM
import it.attendance100.mybicocca.ui.screen.settings.subscreen.language.currentAppLanguage
import it.attendance100.mybicocca.ui.screen.settings.subscreen.language.component.DeformingFlagBox
import it.attendance100.mybicocca.ui.screen.settings.subscreen.language.component.FlagFrame
import it.attendance100.mybicocca.ui.screen.settings.subscreen.language.component.ItalyFlag
import it.attendance100.mybicocca.ui.screen.settings.subscreen.language.component.UkUsaFlag
import it.attendance100.mybicocca.ui.screen.settings.subscreen.language.component.WavingSelectionWrapper
import it.attendance100.mybicocca.ui.screen.settings.subscreen.language.component.WorldFlag

private data class LanguageChoice(
    val code: String,
    val labelRes: Int,
    val flag: @Composable () -> Unit,
)

private val LanguageChoices = listOf(
    LanguageChoice(LOCALE_SYSTEM, R.string.settings_language_system) { WorldFlag(Modifier.fillMaxSize()) },
    LanguageChoice("it", R.string.settings_language_italian) { ItalyFlag(Modifier.fillMaxSize()) },
    LanguageChoice("en", R.string.settings_language_english) { UkUsaFlag(Modifier.fillMaxSize()) },
)

private val LanguageCardMinWidth = 132.dp
private val LanguageGridSpacing = 12.dp
private val LanguageCardShape = RoundedCornerShape(22.dp)

/**
 * The language step, saving a pick straight to the app locale the way the Settings language page
 * does. Choices sit in a responsive grid sized to the available hero width, and the locale applies
 * in place (the activity handles locale changes), so the onboarding keeps its place on this step.
 */
@Composable
internal fun LanguageStep(
    applySystemBarPadding: Boolean,
    onContinue: () -> Unit,
) {
    val context = LocalContext.current
    var selectedCode by remember { mutableStateOf(currentAppLanguage(context)) }
    LanguageStepPage(
        selectedCode = selectedCode,
        applySystemBarPadding = applySystemBarPadding,
        onSelect = { code ->
            if (code != selectedCode) {
                selectedCode = code
                selectAppLanguage(context, code.takeUnless { it == LOCALE_SYSTEM })
            }
        },
        onContinue = onContinue,
    )
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun LanguageStepPage(
    selectedCode: String,
    applySystemBarPadding: Boolean,
    onSelect: (String) -> Unit,
    onContinue: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()

    OnboardingUnifiedStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        heroHeightFraction = 0.78f,
        bottomActionsSpacing = 8.dp,
        hero = {
            BoxWithConstraints(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 4.dp),
                contentAlignment = Alignment.Center,
            ) {
                val columns = ((maxWidth + LanguageGridSpacing) / (LanguageCardMinWidth + LanguageGridSpacing))
                    .toInt()
                    .coerceIn(1, LanguageChoices.size)
                val cellWidth = (maxWidth - LanguageGridSpacing * (columns - 1)) / columns
                val rows = remember(columns) { LanguageChoices.chunked(columns) }

                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(LanguageGridSpacing, Alignment.CenterVertically),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    rows.forEach { row ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(
                                LanguageGridSpacing,
                                Alignment.CenterHorizontally,
                            ),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            row.forEach { choice ->
                                val selected = selectedCode == choice.code
                                LanguageGridCard(
                                    choice = choice,
                                    selected = selected,
                                    onClick = {
                                        if (!selected) {
                                            haptic.tap()
                                            onSelect(choice.code)
                                        }
                                    },
                                    modifier = Modifier.width(cellWidth),
                                )
                            }
                        }
                    }
                }
            }
        },
        copy = {
            Text(
                text = stringResource(R.string.onboarding_language_title),
                style = MaterialTheme.typography.headlineSmallEmphasized,
                fontWeight = FontWeight.Bold,
                color = scheme.onSurface,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(10.dp))
            Text(
                text = stringResource(R.string.onboarding_language_body),
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier.widthIn(max = 360.dp),
            )
        },
        bottomActions = {
            OnboardingSegmentedActionRow(
                primaryText = stringResource(R.string.onboarding_continue),
                primaryLeadingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
                primaryTestTag = OnboardingTestTags.LANGUAGE_CONTINUE,
                onPrimaryClick = onContinue,
            )
        },
    )
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun LanguageGridCard(
    choice: LanguageChoice,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val motion = MaterialTheme.motionScheme
    val containerColor by animateColorAsState(
        targetValue = if (selected) scheme.primaryContainer.copy(alpha = 0.42f) else scheme.surfaceContainerHigh,
        animationSpec = motion.defaultEffectsSpec(),
        label = "language_card_container",
    )
    val borderColor by animateColorAsState(
        targetValue = if (selected) scheme.primary else scheme.outlineVariant.copy(alpha = 0.55f),
        animationSpec = motion.defaultEffectsSpec(),
        label = "language_card_border",
    )

    Surface(
        shape = LanguageCardShape,
        color = containerColor,
        contentColor = scheme.onSurface,
        border = BorderStroke(if (selected) 2.5.dp else 1.dp, borderColor),
        modifier = modifier
            .clip(LanguageCardShape)
            .selectable(
                selected = selected,
                role = Role.RadioButton,
                onClick = onClick,
            ),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 14.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Box(modifier = Modifier.fillMaxWidth()) {
                WavingSelectionWrapper(isSelected = selected) { isWaving ->
                    DeformingFlagBox(isWaving = isWaving) {
                        FlagFrame(modifier = Modifier.fillMaxWidth()) { choice.flag() }
                    }
                }
            }
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
            ) {
                MorphKnob(checked = selected, uncheckedIcon = null)
                Text(
                    text = stringResource(choice.labelRes),
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                    color = scheme.onSurface,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

@OnboardingScreenPreviews
@Composable
private fun LanguageStepPreview() {
    OnboardingPreviewTheme {
        LanguageStepPage(
            selectedCode = "it",
            applySystemBarPadding = false,
            onSelect = {},
            onContinue = {},
        )
    }
}
