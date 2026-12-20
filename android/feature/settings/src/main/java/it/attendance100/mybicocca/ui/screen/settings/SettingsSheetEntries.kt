package it.attendance100.mybicocca.ui.screen.settings

import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation3.runtime.EntryProviderScope
import androidx.navigation3.runtime.NavKey
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetHeight
import it.attendance100.mybicocca.ui.navigation.FileOpenPreferences
import it.attendance100.mybicocca.ui.navigation.PopWhenMissing
import it.attendance100.mybicocca.ui.navigation.rememberPopSelf
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute
import it.attendance100.mybicocca.ui.navigation.sheetHeader
import it.attendance100.mybicocca.ui.navigation.sheetHeaderInPage
import it.attendance100.mybicocca.ui.navigation.sheetHeight
import it.attendance100.mybicocca.ui.navigation.staticSheetHeader
import it.attendance100.mybicocca.ui.screen.settings.subscreen.appInfo.AppInfoPage
import it.attendance100.mybicocca.ui.screen.settings.subscreen.badgeWaveDebug.BadgeWaveDebugPage
import it.attendance100.mybicocca.ui.screen.settings.subscreen.fileAssociations.FileAssociationChooserPage
import it.attendance100.mybicocca.ui.screen.settings.subscreen.fileAssociations.fileAssociationChooserHeader
import it.attendance100.mybicocca.ui.screen.settings.subscreen.fileAssociations.FileAssociationsPage
import it.attendance100.mybicocca.ui.screen.settings.subscreen.fileAssociations.fileAssociationKind
import it.attendance100.mybicocca.ui.screen.settings.subscreen.language.LanguagePage
import it.attendance100.mybicocca.ui.screen.settings.subscreen.notificationDebug.NotificationDebugPage
import it.attendance100.mybicocca.ui.screen.settings.subscreen.notifications.NotificationHistoryPage
import it.attendance100.mybicocca.ui.screen.settings.subscreen.notifications.NotificationsSettingsPage
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsAppearance.SettingsAppearancePage
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsHaptic.SettingsHapticPage
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsSecurity.SettingsSecurityPage

/**
 * The settings sheets, each under a pinned title/subtitle header; About ([SheetRoute.AppInfo])
 * pages internally and draws its own. [fileOpenViewModel] is the shell's file-open preference
 * store: the file-associations list and its chooser read and write the same, already-loaded
 * choices, so the chooser opens on the current default instead of flashing "ask every time".
 */
fun EntryProviderScope<NavKey>.settingsSheetEntries(
    fileOpenViewModel: FileOpenPreferences,
) {
    entry<SheetRoute.SettingsAppearance>(
        metadata = staticSheetHeader(
            R.string.settings_appearance_sheet_title,
            R.string.settings_appearance_sheet_subtitle,
        ) + sheetHeight(SheetHeight.WrapContent),
    ) { SettingsAppearancePage() }
    entry<SheetRoute.SettingsLanguage>(
        metadata = staticSheetHeader(
            R.string.settings_language_sheet_title,
            R.string.settings_language_sheet_subtitle,
        ) + sheetHeight(SheetHeight.WrapContent),
    ) { LanguagePage() }
    entry<SheetRoute.SettingsHaptic>(
        metadata = staticSheetHeader(
            R.string.settings_haptic_sheet_title,
            R.string.settings_haptic_sheet_subtitle,
        ) + sheetHeight(SheetHeight.WrapContent),
    ) { SettingsHapticPage() }
    entry<SheetRoute.SettingsSecurity>(
        metadata = staticSheetHeader(
            R.string.settings_security_sheet_title,
            R.string.settings_security_sheet_subtitle,
        ) + sheetHeight(SheetHeight.WrapContent),
    ) { SettingsSecurityPage() }
    entry<SheetRoute.NotificationSettings>(
        metadata = staticSheetHeader(
            R.string.notifications_settings_title,
            R.string.notifications_settings_subtitle,
        ) + sheetHeight(SheetHeight.FullScreen),
    ) { NotificationsSettingsPage() }
    entry<SheetRoute.NotificationHistory>(
        metadata = staticSheetHeader(
            R.string.notification_history_title,
            R.string.notification_history_subtitle,
        ) + sheetHeight(SheetHeight.WrapContent),
    ) { NotificationHistoryPage() }
    entry<SheetRoute.FileAssociations>(
        metadata = staticSheetHeader(
            R.string.settings_file_opening_title,
            R.string.settings_file_opening_subtitle,
        ) + sheetHeight(SheetHeight.WrapContent),
    ) { FileAssociationsPage(viewModel = fileOpenViewModel) }
    entry<SheetRoute.FileAssociationChooser>(
        metadata = sheetHeader<SheetRoute.FileAssociationChooser> { route ->
            val choices by fileOpenViewModel.choices.collectAsStateWithLifecycle()
            fileAssociationChooserHeader(
                kind = remember(route.preferenceKey) { fileAssociationKind(route.preferenceKey) },
                current = choices[route.preferenceKey],
            )
        } + sheetHeight(SheetHeight.WrapContent),
    ) { route ->
        val close = rememberPopSelf()
        val choices by fileOpenViewModel.choices.collectAsStateWithLifecycle()
        val kind = remember(route.preferenceKey) { fileAssociationKind(route.preferenceKey) }
        // A preference key from an older version that no longer names a file kind.
        PopWhenMissing(loaded = true, missing = kind == null)
        if (kind != null) {
            FileAssociationChooserPage(
                kind = kind,
                current = choices[route.preferenceKey],
                onSelect = { choice ->
                    if (choice == null) {
                        fileOpenViewModel.forget(route.preferenceKey)
                    } else {
                        fileOpenViewModel.remember(route.preferenceKey, choice)
                    }
                    close()
                },
            )
        }
    }
    entry<SheetRoute.AppInfo>(
        metadata = sheetHeaderInPage() + sheetHeight(SheetHeight.FullScreen),
    ) { AppInfoPage() }
    // Debug-only, so its copy is hardcoded rather than translated.
    entry<SheetRoute.NotificationDebug>(
        metadata = sheetHeader<SheetRoute.NotificationDebug> {
            SheetHeaderSpec(
                title = "Notifications debug",
                subtitle = "Fire one of every notification spec",
            )
        } + sheetHeight(SheetHeight.WrapContent),
    ) { NotificationDebugPage() }
    entry<SheetRoute.BadgeWaveDebug>(
        metadata = sheetHeader<SheetRoute.BadgeWaveDebug> {
            SheetHeaderSpec(
                title = "Badge wave tuner",
                subtitle = "Live-tune tiling, crest, contour and timing",
            )
        } + sheetHeight(SheetHeight.WrapContent),
    ) { BadgeWaveDebugPage() }
}
