package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.automirrored.outlined.OpenInNew
import androidx.compose.material.icons.outlined.AlternateEmail
import androidx.compose.material.icons.outlined.Badge
import androidx.compose.material.icons.outlined.Cake
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Phone
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSession
import it.attendance100.mybicocca.ui.component.directory.SegmentedIconChip
import it.attendance100.mybicocca.ui.component.directory.SegmentedTile
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppTestTags
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppUiState
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

/**
 * The CoffeecApp account, laid out like the canteen's and the library's: who is signed in, their
 * details, the balance, the key fob and sign-out. Neutral surfaces throughout, so the palette's
 * accent is left to the few things that act.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun CoffeecAppAccountPage(
    state: CoffeecAppUiState,
    onManageTag: () -> Unit,
    onDismissMessage: () -> Unit,
    onLogout: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val context = LocalContext.current
    val session = state.session

    Column(
        modifier = modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(start = 20.dp, end = 20.dp, bottom = 24.dp)
            .testTag(CoffeecAppTestTags.ACCOUNT_PAGE),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        state.homeMessage?.let { CoffeecAppMessageBanner(message = it, onDismiss = onDismissMessage) }

        val details = profileDetails(session)
        Text(
            text = stringResource(R.string.coffeecapp_profile_section),
            style = MaterialTheme.typography.labelLarge,
            color = scheme.onSurfaceVariant,
            modifier = Modifier.padding(start = 8.dp),
        )
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            details.forEachIndexed { index, detail ->
                SegmentedTile(
                    isFirst = index == 0,
                    isLast = index == details.lastIndex,
                    title = detail.value,
                    subtitle = stringResource(detail.label),
                    leading = {
                        SegmentedIconChip(
                            icon = detail.icon,
                            container = scheme.surfaceContainerHighest,
                            onContainer = scheme.onSurfaceVariant,
                            size = 40.dp,
                            cornerRadius = 12.dp,
                            iconSize = 20.dp,
                        )
                    },
                )
            }
        }
        // Only the phone means CoffeecApp shared nothing else; say so rather than look broken.
        if (details.size == 1) {
            Text(
                text = stringResource(R.string.coffeecapp_profile_missing),
                style = MaterialTheme.typography.bodySmall,
                color = scheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 8.dp),
            )
        }

        // The balance; topping it up happens in the official app.
        Surface(
            shape = RoundedCornerShape(24.dp),
            color = scheme.surfaceContainer,
            modifier = Modifier
                .fillMaxWidth()
                .testTag(CoffeecAppTestTags.HOME_BALANCE),
        ) {
            Row(
                modifier = Modifier.padding(start = 20.dp, end = 14.dp, top = 16.dp, bottom = 16.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = stringResource(R.string.coffeecapp_wallet_title),
                        style = MaterialTheme.typography.labelLarge,
                        color = scheme.onSurfaceVariant,
                    )
                    Text(
                        text = session?.wallet?.let { coffeecAppPrice(it.totalBalanceMilliEuros) }
                            ?: stringResource(R.string.coffeecapp_wallet_unknown),
                        style = MaterialTheme.typography.displaySmall,
                        fontWeight = FontWeight.Bold,
                    )
                }
                FilledTonalButton(
                    onClick = { haptic.tap(); openOfficialCoffeeApp(context) },
                    shapes = ButtonDefaults.shapes(),
                ) {
                    Icon(Icons.AutoMirrored.Outlined.OpenInNew, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(stringResource(R.string.coffeecapp_top_up))
                }
            }
        }

        TagTile(session = session, onClick = { haptic.tap(); onManageTag() })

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
}

/** The key fob, large, with its code: the way into the tag's own page. */
@Composable
private fun TagTile(session: CoffeecAppSession?, onClick: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val tag = session?.tag
    Surface(
        shape = RoundedCornerShape(28.dp),
        color = scheme.surfaceContainer,
        modifier = Modifier
            .fillMaxWidth()
            .testTag(CoffeecAppTestTags.HOME_TAG),
    ) {
        Row(
            modifier = Modifier
                .clickable(onClick = onClick)
                .padding(start = 6.dp, end = 16.dp, top = 10.dp, bottom = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            CoffeecAppFobArt(modifier = Modifier.coffeecAppSharedFob().height(TAG_TILE_FOB_HEIGHT))
            Column(modifier = Modifier.weight(1f).padding(start = 6.dp)) {
                Text(
                    text = stringResource(R.string.coffeecapp_tag_manage),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    text = tag?.displayUid ?: stringResource(R.string.coffeecapp_tag_none),
                    style = MaterialTheme.typography.bodyMedium,
                    color = scheme.onSurfaceVariant,
                )
            }
            Icon(Icons.Outlined.ChevronRight, contentDescription = null, tint = scheme.onSurfaceVariant)
        }
    }
}

private data class ProfileDetail(val label: Int, val value: String, val icon: ImageVector)

/** What CoffeecApp shared about the holder, in the official app's order; the phone always. */
@Composable
private fun profileDetails(session: CoffeecAppSession?): List<ProfileDetail> = buildList {
    session?.firstName?.let { add(ProfileDetail(R.string.coffeecapp_profile_first_name, it, Icons.Outlined.Person)) }
    session?.lastName?.let { add(ProfileDetail(R.string.coffeecapp_profile_last_name, it, Icons.Outlined.Badge)) }
    // A name that would not split into first and last still shows, whole.
    if (session?.firstName == null && session?.lastName == null) {
        session?.name?.let { add(ProfileDetail(R.string.coffeecapp_profile_first_name, it, Icons.Outlined.Person)) }
    }
    session?.email?.let { add(ProfileDetail(R.string.coffeecapp_profile_email, it, Icons.Outlined.AlternateEmail)) }
    session?.birthDate?.let {
        add(
            ProfileDetail(
                R.string.coffeecapp_profile_birth_date,
                it.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.LONG)),
                Icons.Outlined.Cake,
            ),
        )
    }
    session?.phone?.takeIf { it.isNotBlank() }?.let { add(ProfileDetail(R.string.coffeecapp_profile_phone, it, Icons.Outlined.Phone)) }
}

private val TAG_TILE_FOB_HEIGHT = 112.dp

@Preview(name = "CoffeecApp account", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 900)
@Composable
private fun CoffeecAppAccountPreview() {
    CoffeecAppPreviewHost {
        CoffeecAppAccountPage(
            state = CoffeecAppPreviewData.homeState.let {
                it.copy(
                    session = it.session?.copy(
                        name = "Nome Cognome",
                        firstName = "Nome",
                        lastName = "Cognome",
                        email = "nome.cognome@example.com",
                        birthDate = LocalDate.of(2004, 5, 19),
                    ),
                )
            },
            onManageTag = {},
            onDismissMessage = {},
            onLogout = {},
        )
    }
}

@Preview(name = "CoffeecApp account, dark, only the phone", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 760)
@Composable
private fun CoffeecAppAccountPhoneOnlyPreview() {
    CoffeecAppPreviewHost(dark = true) {
        CoffeecAppAccountPage(
            state = CoffeecAppPreviewData.homeState,
            onManageTag = {},
            onDismissMessage = {},
            onLogout = {},
        )
    }
}
