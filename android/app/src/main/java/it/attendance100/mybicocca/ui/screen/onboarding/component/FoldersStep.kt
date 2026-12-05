package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.outlined.ContentPaste
import androidx.compose.material.icons.outlined.FolderShared
import androidx.compose.material.icons.outlined.QrCodeScanner
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.domain.model.calendar.FolderLinkCodec
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.component.modal.SheetPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.folderImport.FolderImportPage
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.folderImport.FolderImportState
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.folderImport.folderImportHeader
import it.attendance100.mybicocca.ui.screen.onboarding.FriendFolder
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import kotlinx.coroutines.launch
import it.attendance100.mybicocca.ui.screen.registry.subscreen.attendance.subscreen.rilevaPresenza.component.QrScannerScreen

/** What the Folders step asks of the view model. */
internal class FoldersStepActions(
    val onOpenLink: (String) -> Unit = {},
    val onPreviewNameChange: (String) -> Unit = {},
    val onAddPreview: () -> Unit = {},
    val onDismissPreview: () -> Unit = {},
    val onRemove: (Int) -> Unit = {},
    val onContinue: () -> Unit = {},
)

/**
 * The optional step that adds folders friends shared: a QR code scanned with the scanner the
 * attendance check-in uses, or a link pasted. Each opens the same preview as a link opened from
 * the calendar; the folders kept are added with the account. Nothing has to be added to go on.
 */
@Composable
internal fun FoldersStepPage(
    folders: List<FriendFolder>,
    preview: FolderImportState?,
    applySystemBarPadding: Boolean,
    actions: FoldersStepActions,
    modifier: Modifier = Modifier,
) {
    var scanning by rememberSaveable { mutableStateOf(false) }
    var link by rememberSaveable { mutableStateOf("") }
    var notAFolder by rememberSaveable { mutableStateOf(false) }
    val clipboard = LocalClipboard.current
    val scope = rememberCoroutineScope()
    val scheme = MaterialTheme.colorScheme

    fun open(raw: String) {
        if (raw.isBlank()) return
        actions.onOpenLink(raw.trim())
        link = ""
    }

    OnboardingListStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        title = stringResource(R.string.onboarding_folders_title),
        body = stringResource(R.string.onboarding_folders_body),
        modifier = modifier,
        bottomActions = {
            OnboardingSegmentedActionRow(
                primaryText = stringResource(if (folders.isEmpty()) R.string.onboarding_courses_skip else R.string.onboarding_continue),
                primaryLeadingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
                primaryTestTag = OnboardingTestTags.FOLDERS_CONTINUE,
                onPrimaryClick = actions.onContinue,
            )
        },
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp)
                .padding(bottom = 12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            FilledTonalButton(
                onClick = { notAFolder = false; scanning = true },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(56.dp)
                    .testTag(OnboardingTestTags.FOLDERS_SCAN),
            ) {
                Icon(Icons.Outlined.QrCodeScanner, contentDescription = null, modifier = Modifier.size(20.dp))
                Spacer(Modifier.size(8.dp))
                Text(stringResource(R.string.onboarding_folders_scan))
            }
            OutlinedTextField(
                value = link,
                onValueChange = { link = it; notAFolder = false },
                label = { Text(stringResource(R.string.onboarding_folders_link)) },
                placeholder = { Text(FolderLinkCodec.BASE, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                singleLine = true,
                isError = notAFolder,
                supportingText = if (notAFolder) {
                    { Text(stringResource(R.string.onboarding_folders_not_a_folder)) }
                } else {
                    null
                },
                trailingIcon = {
                    if (link.isBlank()) {
                        IconButton(
                            onClick = {
                                scope.launch {
                                    clipboard.getClipEntry()?.clipData?.takeIf { it.itemCount > 0 }
                                        ?.getItemAt(0)?.text?.toString()?.let(::open)
                                }
                            },
                        ) {
                            Icon(Icons.Outlined.ContentPaste, contentDescription = stringResource(R.string.onboarding_folders_paste))
                        }
                    } else {
                        TextButton(
                            onClick = { open(link) },
                            modifier = Modifier.testTag(OnboardingTestTags.FOLDERS_OPEN),
                        ) { Text(stringResource(R.string.onboarding_folders_open)) }
                    }
                },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go),
                keyboardActions = KeyboardActions(onGo = { open(link) }),
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag(OnboardingTestTags.FOLDERS_LINK),
            )
            if (folders.isNotEmpty()) {
                Text(
                    text = stringResource(R.string.onboarding_folders_added),
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = scheme.primary,
                    modifier = Modifier
                        .padding(start = 4.dp, top = 4.dp)
                        .semantics { heading() },
                )
                folders.forEachIndexed { index, folder ->
                    FriendFolderRow(
                        folder = folder,
                        onRemove = { actions.onRemove(index) },
                        modifier = Modifier.testTag(OnboardingTestTags.friendFolder(index)),
                    )
                }
            }
        }
    }

    if (scanning) {
        QrScannerScreen(
            onResult = { raw ->
                scanning = false
                if (FolderLinkCodec.isFolderLink(raw)) open(raw) else notAFolder = true
            },
            onClose = { scanning = false },
        )
    }

    if (preview != null) {
        PredictiveModalBottomSheet(onDismiss = actions.onDismissPreview) {
            SheetPage(header = folderImportHeader(preview).copy(showBack = false)) {
                FolderImportPage(
                    state = preview,
                    onNameChange = actions.onPreviewNameChange,
                    onAdd = actions.onAddPreview,
                    onCancel = actions.onDismissPreview,
                )
            }
        }
    }
}

/** A folder kept to be added: its name, its programme and how many courses it has. */
@Composable
private fun FriendFolderRow(folder: FriendFolder, onRemove: () -> Unit, modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    val definition = folder.definition
    Surface(
        shape = RoundedCornerShape(18.dp),
        color = scheme.surfaceContainerHigh,
        modifier = modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.padding(start = 16.dp, end = 4.dp, top = 12.dp, bottom = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Icon(Icons.Outlined.FolderShared, contentDescription = null, tint = scheme.primary)
            Column(Modifier.weight(1f)) {
                Text(
                    text = definition.name,
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = pluralStringResource(
                        R.plurals.onboarding_folders_courses,
                        definition.courses.size,
                        folder.programme?.name ?: definition.programmeCode,
                        definition.courses.size,
                    ),
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            IconButton(onClick = onRemove) {
                Icon(Icons.Rounded.Close, contentDescription = stringResource(R.string.onboarding_folders_remove, definition.name))
            }
        }
    }
}
