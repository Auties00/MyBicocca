package it.attendance100.mybicocca.ui.screen.account

import androidx.navigation3.runtime.EntryProviderScope
import androidx.navigation3.runtime.NavKey
import it.attendance100.mybicocca.ui.navigation.requireAppNavigator
import it.attendance100.mybicocca.ui.navigation.route.AppRoute
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute
import it.attendance100.mybicocca.ui.navigation.sheetHeaderInPage
import it.attendance100.mybicocca.ui.navigation.sheetStyle
import it.attendance100.mybicocca.ui.screen.account.subscreen.accountSwitcher.AccountSheetLayer
import it.attendance100.mybicocca.ui.screen.account.subscreen.accountSwitcher.AccountSwitcherPage
import it.attendance100.mybicocca.ui.screen.account.subscreen.accountSwitcher.AccountSwitcherSheetStyle
import it.attendance100.mybicocca.ui.screen.profile.ProfileModalPage
import it.attendance100.mybicocca.ui.screen.profile.ProfileViewModel

/**
 * The account switcher, opened from the avatar in the top bar, with the Profile as a page of it;
 * it shares the shell's [accountViewModel] and [profileViewModel].
 */
fun EntryProviderScope<NavKey>.accountSheetEntries(
    accountViewModel: AccountViewModel,
    profileViewModel: ProfileViewModel,
) {
    entry<SheetRoute.AccountSwitcher>(
        metadata = sheetHeaderInPage() + sheetStyle(AccountSwitcherSheetStyle),
    ) { route ->
        val navigator = requireAppNavigator()
        AccountSwitcherPage(
            onOpenSettings = { navigator.navigate(AppRoute.Settings) },
            viewModel = accountViewModel,
            startOn = if (route.profile) AccountSheetLayer.Profile else AccountSheetLayer.Roster,
            profile = { onExit, exitMorph, exitArrow, modifier ->
                ProfileModalPage(
                    viewModel = profileViewModel,
                    onExit = onExit,
                    exitMorph = exitMorph,
                    exitArrow = exitArrow,
                    modifier = modifier,
                )
            },
        )
    }
}
