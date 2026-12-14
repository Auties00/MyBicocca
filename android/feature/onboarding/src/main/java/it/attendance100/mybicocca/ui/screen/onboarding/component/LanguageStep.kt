package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.os.selectAppLanguage
import it.attendance100.mybicocca.ui.component.button.MorphKnob
import it.attendance100.mybicocca.ui.component.directory.SegmentedTile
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

/**
 * The language step, saving a pick straight to the app locale the way the Settings language page
 * does. Each choice leads with its flag, and the locale applies in place (the activity handles
 * locale changes), so the onboarding keeps its place on this step.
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
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 4.dp),
                verticalArrangement = Arrangement.Center,
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    LanguageChoices.forEachIndexed { index, choice ->
                        val selected = selectedCode == choice.code
                        SegmentedTile(
                            isFirst = index == 0,
                            isLast = index == LanguageChoices.lastIndex,
                            title = stringResource(choice.labelRes),
                            onClick = {
                                if (!selected) {
                                    haptic.tap()
                                    onSelect(choice.code)
                                }
                            },
                            leading = {
                                Box(Modifier.width(56.dp)) {
                                    WavingSelectionWrapper(isSelected = selected) { isWaving ->
                                        DeformingFlagBox(isWaving = isWaving) {
                                            FlagFrame { choice.flag() }
                                        }
                                    }
                                }
                            },
                            trailing = {
                                Spacer(Modifier.width(10.dp))
                                MorphKnob(checked = selected, uncheckedIcon = null)
                            },
                        )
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
