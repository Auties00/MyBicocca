package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.R
import java.time.format.FormatStyle
import java.time.format.DateTimeFormatter
import java.time.LocalDate
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSex
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppTestTags
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppUiState

/** The CoffeecApp account: who is signed in, the balance, the linked tag and sign-out. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun CoffeecAppAccountPage(
    state: CoffeecAppUiState,
    onLinkTag: () -> Unit,
    onRemoveTag: () -> Unit,
    onDismissMessage: () -> Unit,
    onLogout: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val context = LocalContext.current
    val session = state.session
    var confirmRemove by rememberSaveable { mutableStateOf(false) }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(start = 20.dp, end = 20.dp, bottom = 24.dp)
            .testTag(CoffeecAppTestTags.ACCOUNT_PAGE),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        state.homeMessage?.let { CoffeecAppMessageBanner(message = it, onDismiss = onDismissMessage) }

        // Who is signed in, laid out like the official app's personal area (profession left out:
        // everyone here is a student). Rows CoffeecApp does not share are left out.
        Surface(shape = RoundedCornerShape(28.dp), color = scheme.surfaceContainerHigh) {
            Column(modifier = Modifier.fillMaxWidth().padding(20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                    Surface(shape = CircleShape, color = scheme.primaryContainer, modifier = Modifier.size(56.dp)) {
                        Box(contentAlignment = Alignment.Center) {
                            val initials = session?.initials()
                            if (initials != null) {
                                Text(
                                    text = initials,
                                    style = MaterialTheme.typography.titleMedium,
                                    fontWeight = FontWeight.Bold,
                                    color = scheme.onPrimaryContainer,
                                )
                            } else {
                                Icon(Icons.Outlined.Person, contentDescription = null, tint = scheme.onPrimaryContainer, modifier = Modifier.size(28.dp))
                            }
                        }
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = session?.username ?: session?.name ?: session?.phone.orEmpty(),
                            style = MaterialTheme.typography.titleLarge,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        session?.name?.takeIf { session.username != null }?.let {
                            Text(text = it, style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    // Without a username or name the phone is already the title.
                    session?.phone?.takeIf { it.isNotBlank() && (session.username != null || session.name != null) }?.let {
                        ProfileRow(stringResource(R.string.coffeecapp_profile_phone), it)
                    }
                    session?.email?.let { ProfileRow(stringResource(R.string.coffeecapp_profile_email), it) }
                    session?.birthDate?.let {
                        ProfileRow(
                            stringResource(R.string.coffeecapp_profile_birth_date),
                            it.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.LONG)),
                        )
                    }
                    session?.sex?.let {
                        ProfileRow(
                            stringResource(R.string.coffeecapp_profile_sex),
                            stringResource(
                                when (it) {
                                    CoffeecAppSex.Male -> R.string.coffeecapp_profile_sex_male
                                    CoffeecAppSex.Female -> R.string.coffeecapp_profile_sex_female
                                    CoffeecAppSex.Other -> R.string.coffeecapp_profile_sex_other
                                },
                            ),
                        )
                    }
                }
            }
        }

        // The balance; topping it up happens in the official app.
        Surface(
            shape = RoundedCornerShape(24.dp),
            color = scheme.primaryContainer,
            contentColor = scheme.onPrimaryContainer,
            modifier = Modifier
                .fillMaxWidth()
                .testTag(CoffeecAppTestTags.HOME_BALANCE),
        ) {
            Row(
                modifier = Modifier.padding(start = 18.dp, end = 8.dp, top = 14.dp, bottom = 14.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(text = stringResource(R.string.coffeecapp_wallet_title), style = MaterialTheme.typography.labelLarge)
                    Text(
                        text = session?.wallet?.let { coffeecAppPrice(it.totalBalanceMilliEuros) }
                            ?: stringResource(R.string.coffeecapp_wallet_unknown),
                        fontSize = 32.sp,
                        lineHeight = 36.sp,
                        fontWeight = FontWeight.Bold,
                    )
                }
                TextButton(onClick = { haptic.tap(); openOfficialCoffeeApp(context) }) {
                    Text(stringResource(R.string.coffeecapp_top_up))
                }
            }
        }

        // The linked key fob and what can be done with it.
        Surface(
            shape = RoundedCornerShape(24.dp),
            color = scheme.surfaceContainerHigh,
            modifier = Modifier
                .fillMaxWidth()
                .testTag(CoffeecAppTestTags.HOME_TAG),
        ) {
            Row(
                modifier = Modifier.padding(start = 8.dp, end = 16.dp, top = 12.dp, bottom = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                CoffeecAppFobArt(modifier = Modifier.height(72.dp))
                Column(modifier = Modifier.weight(1f).padding(start = 8.dp)) {
                    Text(
                        text = stringResource(R.string.coffeecapp_tag_title),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Text(
                        text = session?.tag?.displayUid ?: stringResource(R.string.coffeecapp_tag_none),
                        style = MaterialTheme.typography.bodyMedium,
                        color = if (session?.tag != null) scheme.onSurface else scheme.onSurfaceVariant,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        TextButton(onClick = { haptic.tap(); onLinkTag() }) {
                            Text(
                                stringResource(
                                    if (session?.tag == null) R.string.coffeecapp_tag_link else R.string.coffeecapp_tag_change,
                                ),
                            )
                        }
                        if (session?.tag != null) {
                            TextButton(onClick = { haptic.tap(); confirmRemove = true }) {
                                Text(stringResource(R.string.coffeecapp_tag_remove), color = scheme.error)
                            }
                        }
                    }
                }
            }
        }

        // Same as the canteen's and the library's sign-out, so the services read alike.
        FilledTonalButton(
            onClick = { haptic.tap(); onLogout() },
            shapes = ButtonDefaults.shapes(),
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 8.dp)
                .heightIn(min = ButtonDefaults.MediumContainerHeight),
            contentPadding = ButtonDefaults.MediumContentPadding,
            colors = ButtonDefaults.filledTonalButtonColors(
                containerColor = scheme.errorContainer,
                contentColor = scheme.onErrorContainer,
            ),
        ) {
            Icon(Icons.AutoMirrored.Outlined.Logout, contentDescription = null, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(8.dp))
            Text(
                text = stringResource(R.string.coffeecapp_logout),
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
            )
        }
    }

    if (confirmRemove) {
        AlertDialog(
            onDismissRequest = { confirmRemove = false },
            icon = { Icon(Icons.Outlined.ErrorOutline, contentDescription = null) },
            title = { Text(stringResource(R.string.coffeecapp_tag_remove_title)) },
            text = { Text(stringResource(R.string.coffeecapp_tag_remove_body)) },
            confirmButton = {
                TextButton(
                    onClick = {
                        confirmRemove = false
                        onRemoveTag()
                    },
                ) { Text(stringResource(R.string.coffeecapp_tag_remove), color = scheme.error) }
            },
            dismissButton = {
                TextButton(onClick = { confirmRemove = false }) {
                    Text(stringResource(R.string.common_cancel))
                }
            },
        )
    }
}

/** One line of the profile table: the label in a fixed column, so the values line up. */
@Composable
private fun ProfileRow(label: String, value: String) {
    Row(verticalAlignment = Alignment.Top) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelLarge,
            fontWeight = FontWeight.SemiBold,
            color = MaterialTheme.colorScheme.primary,
            modifier = Modifier.width(112.dp).padding(top = 1.dp),
        )
        Text(text = value, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
    }
}

@Preview(name = "CoffeecApp account", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 640)
@Composable
private fun CoffeecAppAccountPreview() {
    CoffeecAppPreviewHost {
        CoffeecAppAccountPage(
            state = CoffeecAppPreviewData.homeState.let {
                it.copy(
                    session = it.session?.copy(
                        username = "nomecognome",
                        name = "Nome Cognome",
                        email = "nome.cognome@example.com",
                        birthDate = LocalDate.of(2004, 5, 19),
                        sex = CoffeecAppSex.Female,
                    ),
                )
            },
            onLinkTag = {},
            onRemoveTag = {},
            onDismissMessage = {},
            onLogout = {},
        )
    }
}

@Preview(name = "CoffeecApp account, dark, only the phone", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 640)
@Composable
private fun CoffeecAppAccountPhoneOnlyPreview() {
    CoffeecAppPreviewHost(dark = true) {
        CoffeecAppAccountPage(
            state = CoffeecAppPreviewData.homeState,
            onLinkTag = {},
            onRemoveTag = {},
            onDismissMessage = {},
            onLogout = {},
        )
    }
}
