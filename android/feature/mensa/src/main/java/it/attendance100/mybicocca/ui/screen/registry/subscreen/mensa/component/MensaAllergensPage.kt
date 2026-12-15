package it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component

import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.tooling.preview.PreviewParameter
import androidx.compose.runtime.Composable
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.domain.model.mensa.MensaAllergenPreferences
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.domain.model.mensa.MensaAllergen
import it.attendance100.mybicocca.domain.model.mensa.MensaAllergenKind
import it.attendance100.mybicocca.ui.component.modal.fillSheetPage
import it.attendance100.mybicocca.ui.component.modal.sheetBodyWeight
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.cleanAllergenName
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.feedback.friendlyMessage
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.component.modal.SheetMessage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.MensaTestTags

/** Lets the user pick the allergens to flag in the menus. The selection never leaves the device. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun MensaAllergensPage(
    allergens: Loadable<List<MensaAllergen>>,
    status: SyncStatus,
    preferences: MensaAllergenPreferences,
    onToggleAllergen: (id: Int, selected: Boolean) -> Unit,
    onHideMatchingChange: (Boolean) -> Unit,
    onClear: () -> Unit,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val list = allergens.valueOrNull().orEmpty()

    when {
        list.isEmpty() && status is SyncStatus.Failed -> Column(
            modifier = modifier
                .fillSheetPage()
                .padding(horizontal = 20.dp)
                .padding(bottom = 24.dp)
                .testTag(MensaTestTags.ALLERGENS_PAGE),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            AllergensIntroCard()
            SheetMessage(
                icon = Icons.Outlined.CloudOff,
                title = stringResource(R.string.mensa_allergens_load_failed),
                body = stringResource(status.cause.friendlyMessage()),
                action = { RetryButton(onClick = onRetry) },
                modifier = Modifier.sheetBodyWeight(this).fillMaxWidth(),
            )
        }

        allergens is Loadable.NotYetLoaded -> Column(
            modifier = modifier
                .fillSheetPage()
                .padding(horizontal = 20.dp)
                .padding(bottom = 24.dp)
                .testTag(MensaTestTags.ALLERGENS_PAGE),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            AllergensIntroCard()
            SheetLoadingIndicator(
                label = stringResource(R.string.mensa_allergens_loading),
                modifier = Modifier.sheetBodyWeight(this).fillMaxWidth(),
            )
        }

        else -> Column(
            modifier = modifier
                .fillSheetPage()
                // The rounded top edge clips what scrolls under the header, like the other sheet lists.
                .clip(RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp))
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp)
                .padding(bottom = 24.dp)
                .testTag(MensaTestTags.ALLERGENS_PAGE),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            AllergensIntroCard()

            // The frozen-ingredients notice is not something to avoid, so it is not offered.
            val offered = list.filterNot { it.isFrozenNotice }
            val sections = listOf(
                R.string.mensa_allergens_section_allergens to offered.filter { it.kind == MensaAllergenKind.ALLERGEN },
                R.string.mensa_allergens_section_diet to offered.filter { it.kind == MensaAllergenKind.CONTENT },
            ).filter { it.second.isNotEmpty() }
            sections.forEach { (title, items) ->
                Text(
                    text = stringResource(title),
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                )
                AllergenBento(
                    allergens = items,
                    selectedIds = preferences.allergenIds,
                    onToggle = { allergen ->
                        haptic.tap()
                        onToggleAllergen(allergen.id, allergen.id !in preferences.allergenIds)
                    },
                )
            }

            Surface(shape = RoundedCornerShape(20.dp), color = scheme.surfaceContainerHigh) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = stringResource(R.string.mensa_allergens_hide_title),
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.SemiBold,
                        )
                        Text(
                            text = stringResource(R.string.mensa_allergens_hide_body),
                            style = MaterialTheme.typography.bodySmall,
                            color = scheme.onSurfaceVariant,
                        )
                    }
                    Switch(
                        checked = preferences.hideMatchingDishes,
                        onCheckedChange = { haptic.tap(); onHideMatchingChange(it) },
                        enabled = preferences.isActive,
                    )
                }
            }

            if (preferences.isActive) {
                TextButton(onClick = { haptic.tap(); onClear() }, modifier = Modifier.align(Alignment.End)) {
                    Text(stringResource(R.string.mensa_allergens_clear))
                }
            }

            Text(
                text = stringResource(R.string.mensa_allergens_disclaimer),
                style = MaterialTheme.typography.bodySmall,
                color = scheme.onSurfaceVariant,
            )
        }
    }
}

@Composable
private fun AllergensIntroCard() {
    val scheme = MaterialTheme.colorScheme
    Surface(shape = RoundedCornerShape(20.dp), color = scheme.surfaceContainerHigh) {
        Row(
            modifier = Modifier.padding(14.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.Top,
        ) {
            Icon(Icons.Outlined.Info, contentDescription = null, tint = scheme.primary, modifier = Modifier.size(22.dp))
            Text(
                text = stringResource(R.string.mensa_allergens_intro),
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.onSurfaceVariant,
            )
        }
    }
}

@Preview(name = "Allergens", widthDp = MENSA_PREVIEW_WIDTH, heightDp = 640)
@Composable
private fun AllergensPreview(@PreviewParameter(MensaPreviewThemeProvider::class) theme: MensaPreviewTheme) {
    MensaPreviewHost(theme) {
        MensaAllergensPage(
            allergens = Loadable.Loaded(MensaPreviewData.allergens),
            status = SyncStatus.Idle,
            preferences = MensaAllergenPreferences(allergenIds = setOf(37, 7)),
            onToggleAllergen = { _, _ -> },
            onHideMatchingChange = {},
            onClear = {},
            onRetry = {},
        )
    }
}
