package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import it.attendance100.mybicocca.ui.component.button.TextButton
import it.attendance100.mybicocca.ui.component.modal.sheetBodyWeight
import it.attendance100.mybicocca.ui.component.modal.fillSheetPage
import it.attendance100.mybicocca.ui.component.card.ServiceAccountRow
import it.attendance100.mybicocca.ui.component.card.ServiceAccountCard
import androidx.compose.material.icons.outlined.Nfc
import androidx.compose.material.icons.outlined.CreditCard
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.outlined.AlternateEmail
import androidx.compose.material.icons.outlined.Badge
import androidx.compose.material.icons.outlined.Cake
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Phone
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSession
import it.attendance100.mybicocca.ui.component.modal.sheetScrollClip
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppHomeMessage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppTestTags
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppUiState
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

/**
 * The CoffeecApp account, laid out like the canteen's: who is signed in, one row per setting, and
 * sign-out pinned at the bottom with account deletion under it.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun CoffeecAppAccountPage(
    state: CoffeecAppUiState,
    onEditProfile: () -> Unit,
    onManagePayments: () -> Unit,
    onManageTag: () -> Unit,
    onChangePassword: () -> Unit,
    onDeleteAccount: () -> Unit,
    onDismissMessage: (CoffeecAppHomeMessage) -> Unit,
    onLogout: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val session = state.session
    val details = profileDetails(session)
    val name = session?.let { listOfNotNull(it.firstName, it.lastName).joinToString(" ").ifBlank { it.name } }

    Column(
        modifier = modifier
            .fillSheetPage()
            .padding(start = 20.dp, end = 20.dp, bottom = 24.dp)
            .testTag(CoffeecAppTestTags.ACCOUNT_PAGE),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(
            modifier = Modifier
                .sheetBodyWeight(this)
                .fillMaxWidth()
                .sheetScrollClip(aboveFooter = true)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            state.message?.let { CoffeecAppMessageBanner(message = it, onDismiss = onDismissMessage) }

            ServiceAccountCard(
                title = name ?: session?.phone.orEmpty(),
                details = listOfNotNull(session?.phone?.takeIf { name != null }, session?.email),
            )
            // Only the phone means CoffeecApp shared nothing else; say so rather than look broken.
            if (details.size == 1) {
                Text(
                    text = stringResource(R.string.coffeecapp_profile_missing),
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 8.dp),
                )
            }

            ServiceAccountRow(
                icon = Icons.Outlined.Person,
                title = stringResource(R.string.coffeecapp_edit_profile_title),
                value = listOfNotNull(name, details.firstOrNull { it.icon == Icons.Outlined.Cake }?.value).joinToString(" · "),
                onClick = onEditProfile,
                modifier = Modifier.testTag(CoffeecAppTestTags.ACCOUNT_EDIT_PROFILE),
            )
            ServiceAccountRow(
                icon = Icons.Outlined.Lock,
                title = stringResource(R.string.coffeecapp_change_password_title),
                value = "••••••••",
                onClick = onChangePassword,
                modifier = Modifier.testTag(CoffeecAppTestTags.ACCOUNT_CHANGE_PASSWORD),
            )
            ServiceAccountRow(
                icon = Icons.Outlined.CreditCard,
                title = stringResource(R.string.coffeecapp_payments_title),
                value = session?.cards?.firstOrNull()?.maskedNumber ?: stringResource(R.string.coffeecapp_payments_no_card),
                onClick = onManagePayments,
                modifier = Modifier.testTag(CoffeecAppTestTags.ACCOUNT_PAYMENT_METHODS),
            )
            ServiceAccountRow(
                icon = Icons.Outlined.Nfc,
                title = stringResource(R.string.coffeecapp_tag_manage),
                value = session?.tag?.displayUid ?: stringResource(R.string.coffeecapp_tag_none),
                onClick = onManageTag,
                modifier = Modifier.testTag(CoffeecAppTestTags.HOME_TAG),
            )
        }

        // Same as the canteen's and the library's sign-out, so the services read alike.
        FilledTonalButton(
            onClick = { haptic.tap(); onLogout() },
            shapes = ButtonDefaults.shapes(),
            modifier = Modifier
                .fillMaxWidth()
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

        TextButton(
            onClick = { haptic.tap(); onDeleteAccount() },
            modifier = Modifier
                .align(Alignment.CenterHorizontally)
                .testTag(CoffeecAppTestTags.ACCOUNT_DELETE),
        ) {
            Text(text = stringResource(R.string.coffeecapp_delete_account), color = scheme.error)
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
            onEditProfile = {},
            onManagePayments = {},
            onManageTag = {},
            onChangePassword = {},
            onDeleteAccount = {},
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
            onEditProfile = {},
            onManagePayments = {},
            onManageTag = {},
            onChangePassword = {},
            onDeleteAccount = {},
            onDismissMessage = {},
            onLogout = {},
        )
    }
}
