package it.attendance100.mybicocca.domain.usecase.search

import it.attendance100.mybicocca.domain.model.search.SearchToggleId
import it.attendance100.mybicocca.domain.model.settings.AppTheme
import it.attendance100.mybicocca.domain.model.settings.PdfPagerOrientation
import it.attendance100.mybicocca.domain.model.settings.PdfThemeMode
import it.attendance100.mybicocca.domain.model.settings.ThemeMode
import it.attendance100.mybicocca.domain.repository.AccountRepository
import it.attendance100.mybicocca.domain.repository.AppLockRepository
import it.attendance100.mybicocca.domain.repository.AppearanceSettingsRepository
import it.attendance100.mybicocca.domain.repository.CareerInViewRepository
import it.attendance100.mybicocca.domain.repository.ExternalCalendarRepository
import it.attendance100.mybicocca.domain.repository.HapticSettingsRepository
import it.attendance100.mybicocca.domain.repository.NotificationSettingsRepository
import it.attendance100.mybicocca.domain.repository.PdfViewerSettingsRepository
import it.attendance100.mybicocca.domain.repository.PrivacySettingsRepository
import it.attendance100.mybicocca.domain.repository.SecuritySettingsRepository
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.career.CareerId
import javax.inject.Inject

/**
 * Applies inline preference toggles and direct in-place quick actions triggered from search rows
 * (switches, palette chips, account/career switching, lock now, notification read).
 */
class ToggleSearchPreferenceUseCase @Inject constructor(
    private val hapticSettings: HapticSettingsRepository,
    private val securitySettings: SecuritySettingsRepository,
    private val privacySettings: PrivacySettingsRepository,
    private val notificationSettings: NotificationSettingsRepository,
    private val appearanceSettings: AppearanceSettingsRepository,
    private val pdfViewerSettings: PdfViewerSettingsRepository,
    private val externalCalendarRepository: ExternalCalendarRepository,
    private val appLockRepository: AppLockRepository,
    private val accountRepository: AccountRepository,
    private val careerInViewRepository: CareerInViewRepository,
) {
    suspend operator fun invoke(toggleId: SearchToggleId, enabled: Boolean) {
        when (toggleId) {
            SearchToggleId.Haptics -> hapticSettings.setHapticsEnabled(enabled)
            SearchToggleId.PrivateScreen -> securitySettings.setSecureScreenEnabled(enabled)
            SearchToggleId.CrashReporting -> privacySettings.setCrashReportingEnabled(enabled)
            SearchToggleId.UsageData -> privacySettings.setUsageDataEnabled(enabled)
            SearchToggleId.LectureReminders -> notificationSettings.setLectureRemindersEnabled(enabled)
            is SearchToggleId.NotificationChannel ->
                notificationSettings.setChannelEnabled(toggleId.channel, enabled)
            SearchToggleId.DarkMode -> appearanceSettings.setThemeMode(
                if (enabled) ThemeMode.Dark else ThemeMode.Light,
            )
            SearchToggleId.PdfDarkMode -> pdfViewerSettings.setThemeMode(
                if (enabled) PdfThemeMode.Dark else PdfThemeMode.Light,
            )
            SearchToggleId.PdfHorizontalScroll -> pdfViewerSettings.setOrientation(
                if (enabled) PdfPagerOrientation.Horizontal else PdfPagerOrientation.Vertical,
            )
            is SearchToggleId.CalendarVisibility -> externalCalendarRepository.setVisible(
                accountId = toggleId.accountId,
                ids = listOf(toggleId.calendarId),
                visible = enabled,
            )
            is SearchToggleId.ExamCourseMute ->
                notificationSettings.setExamCourseIgnored(toggleId.courseKey, enabled)
            SearchToggleId.AppLock -> {
                // AppLock requires password confirmation via SettingsSecurityPage dialog.
            }
        }
    }

    suspend fun selectAppTheme(theme: AppTheme) {
        appearanceSettings.setAppTheme(theme)
    }

    fun lockAppNow() {
        appLockRepository.lockNow()
    }

    suspend fun switchAccount(accountId: AccountId) {
        accountRepository.switchAccount(accountId)
    }

    fun switchCareer(accountId: AccountId, careerId: CareerId) {
        careerInViewRepository.choose(accountId, careerId)
    }

    suspend fun markNotificationRead(historyId: Long) {
        notificationSettings.markNotificationRead(historyId)
    }
}
