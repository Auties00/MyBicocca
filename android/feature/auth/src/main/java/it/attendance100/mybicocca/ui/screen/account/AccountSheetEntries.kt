package it.attendance100.mybicocca.ui.screen.account

import android.view.View
import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.navigation3.runtime.EntryProviderScope
import androidx.navigation3.runtime.NavKey
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.navigation.requireAppNavigator
import it.attendance100.mybicocca.ui.navigation.route.AppRoute
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute
import it.attendance100.mybicocca.ui.navigation.sheetHeader
import it.attendance100.mybicocca.ui.navigation.sheetStyle
import it.attendance100.mybicocca.ui.screen.account.subscreen.accountSwitcher.AccountSwitcherPage
import it.attendance100.mybicocca.ui.screen.account.subscreen.accountSwitcher.AccountSwitcherSettingsShortcut
import it.attendance100.mybicocca.ui.screen.account.subscreen.accountSwitcher.AccountSwitcherSheetStyle

/**
 * The account switcher, opened from the avatar in the top bar; it shares the shell's
 * [accountViewModel]. Tapping the active account expands the same modal sheet into
 * [SheetRoute.Profile] with a hero transition. [onAddAccount] runs once the sheet has been told to
 * close; [onSwitcherOpened] gets a view of the sheet's window as it opens.
 */
fun EntryProviderScope<NavKey>.accountSheetEntries(
    accountViewModel: AccountViewModel,
    onAddAccount: () -> Unit,
    onSwitcherOpened: (View) -> Unit = {},
) {
    entry<SheetRoute.AccountSwitcher>(
        metadata = sheetHeader<SheetRoute.AccountSwitcher> {
            val navigator = requireAppNavigator()
            SheetHeaderSpec(
                title = stringResource(R.string.account_switcher_title),
                subtitle = null,
                trailing = {
                    AccountSwitcherSettingsShortcut(
                        onClick = {
                            navigator.entries
                                .lastOrNull { it.route == SheetRoute.AccountSwitcher }
                                ?.id
                                ?.let(navigator::pop)
                            navigator.navigate(AppRoute.Settings)
                        },
                    )
                },
            )
        } + sheetStyle(AccountSwitcherSheetStyle),
    ) {
        val navigator = requireAppNavigator()
        val view = LocalView.current
        DisposableEffect(view) {
            onSwitcherOpened(view)
            onDispose { }
        }
        AccountSwitcherPage(
            onOpenProfile = { navigator.navigate(SheetRoute.Profile) },
            onOpenSettings = { navigator.navigate(AppRoute.Settings) },
            onAddAccount = onAddAccount,
            viewModel = accountViewModel,
            showHeader = false,
        )
    }
}
