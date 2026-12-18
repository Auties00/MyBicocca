package it.attendance100.mybicocca.ui.screen.settings.subscreen.fileAssociations

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.HelpOutline
import androidx.compose.material.icons.automirrored.outlined.OpenInNew
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.OpenInFull
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.settings.FileOpenChoice
import it.attendance100.mybicocca.ui.component.file.FileKind
import it.attendance100.mybicocca.ui.component.file.openChooserIcon
import it.attendance100.mybicocca.ui.component.file.openChooserLabel
import it.attendance100.mybicocca.ui.component.modal.LocalFixedHeightSheet
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute

/**
 * The settings sibling of the file viewer's open chooser: a fileless page inside the "Apertura
 * file" sheet ([SheetRoute.FileAssociationChooser]) that sets the default for a whole file kind.
 * Same centered-hero language — the kind's icon in a nine-sided cookie on primary-container over
 * an explainer — but with three picks rather than two: a connected "In app" / "Altra app" button
 * pair plus a full-width "Chiedi ogni volta" button that clears the saved default. The current
 * default is shown filled; [current] == null means no default is saved yet. The kind's name and
 * its current default sit in the pinned header ([fileAssociationChooserHeader]).
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun FileAssociationChooserPage(
    kind: FileKind,
    current: FileOpenChoice?,
    onSelect: (FileOpenChoice?) -> Unit,
) {
    val haptic = rememberHapticManager()
    val fixedHeight = LocalFixedHeightSheet.current
    Column(modifier = if (fixedHeight) Modifier.fillMaxSize() else Modifier.fillMaxWidth()) {
        Box(
            modifier = Modifier
                .weight(1f, fill = fixedHeight)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState()),
            contentAlignment = Alignment.Center,
        ) {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 24.dp, vertical = 16.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(112.dp)
                        .clip(MaterialShapes.Cookie9Sided.toShape())
                        .background(MaterialTheme.colorScheme.primaryContainer),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = kind.openChooserIcon(),
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onPrimaryContainer,
                        modifier = Modifier.size(52.dp),
                    )
                }
                Spacer(Modifier.height(16.dp))
                Text(
                    text = stringResource(R.string.settings_file_association_choose_hint),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                )
            }
        }

        Spacer(Modifier.height(16.dp))

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            ChoiceButton(
                label = stringResource(R.string.settings_file_association_in_app),
                icon = Icons.Outlined.OpenInFull,
                selected = current == FileOpenChoice.InApp,
                shape = ButtonGroupDefaults.connectedLeadingButtonShape,
                onClick = { haptic.tap(); onSelect(FileOpenChoice.InApp) },
                modifier = Modifier.weight(1.4f),
            )
            ChoiceButton(
                label = stringResource(R.string.settings_file_association_external),
                icon = Icons.AutoMirrored.Outlined.OpenInNew,
                selected = current == FileOpenChoice.External,
                shape = ButtonGroupDefaults.connectedTrailingButtonShape,
                onClick = { haptic.tap(); onSelect(FileOpenChoice.External) },
                modifier = Modifier.weight(1f),
            )
        }

        Spacer(Modifier.height(8.dp))

        ChoiceButton(
            label = stringResource(R.string.settings_file_association_ask),
            icon = Icons.AutoMirrored.Outlined.HelpOutline,
            selected = current == null,
            shape = MaterialTheme.shapes.extraLarge,
            onClick = { haptic.tap(); onSelect(null) },
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 20.dp, end = 20.dp, bottom = 8.dp),
        )
    }
}

/**
 * Pinned header of the chooser page: the kind's name over its current default ("Attuale: Apri in
 * app"); a key that names no association kind falls back to the sheet's own title.
 */
@Composable
fun fileAssociationChooserHeader(kind: FileKind?, current: FileOpenChoice?): SheetHeaderSpec =
    if (kind == null) {
        SheetHeaderSpec(
            title = stringResource(R.string.settings_file_opening_title),
            subtitle = stringResource(R.string.settings_file_opening_subtitle),
        )
    } else {
        SheetHeaderSpec(
            title = stringResource(kind.openChooserLabel()),
            subtitle = stringResource(R.string.settings_file_association_current, current.associationLabel()),
        )
    }

/**
 * One pick. The active default is brand-filled (explicit white content) and swaps its icon for
 * a check; the rest are tonal.
 */
@Composable
private fun ChoiceButton(
    label: String,
    icon: ImageVector,
    selected: Boolean,
    shape: Shape,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = if (selected) {
        ButtonDefaults.buttonColors(
            containerColor = MaterialTheme.colorScheme.primary,
            contentColor = Color.White,
        )
    } else {
        ButtonDefaults.filledTonalButtonColors(
            containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
            contentColor = MaterialTheme.colorScheme.onSurface,
        )
    }
    Button(
        onClick = onClick,
        modifier = modifier.height(56.dp),
        shape = shape,
        colors = colors,
    ) {
        Icon(
            imageVector = if (selected) Icons.Outlined.Check else icon,
            contentDescription = null,
            modifier = Modifier.size(20.dp),
        )
        Spacer(Modifier.width(8.dp))
        Text(label, fontWeight = FontWeight.SemiBold)
    }
}
