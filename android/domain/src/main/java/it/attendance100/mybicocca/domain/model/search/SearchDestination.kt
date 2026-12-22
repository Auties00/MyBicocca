package it.attendance100.mybicocca.domain.model.search

/**
 * Navigable in-app targets the unified search can land on. The UI layer maps these to
 * routes, tabs, modal sheets, and centered scroll + squiggle focus keys; domain stays
 * ignorant of navigation types.
 */
enum class SearchDestination {
    TabCalendar,
    TabElearning,
    TabMap,
    TabRegistry,
    Profile,
    AccountSwitcher,
    Settings,
    Taxes,
    ExamResults,
    BookedExams,
    StudyPlan,
    Attendance,
    Questionnaires,
    Appointments,
    Enrollments,
    Titles,
    Library,
    Refunds,
    Isee,

    // Previously unindexed Registry / Calendar / Profile modals
    Mensa,
    MensaMenu,
    CoffeecApp,
    Deadlines,
    Calendars,
    ManageCourses,
    PassedExams,
    StudentBadge,

    // Settings modals
    SettingsAppearance,
    SettingsSecurity,
    SettingsLanguage,
    SettingsHaptic,
    SettingsNotifications,
    SettingsNotificationHistory,
    SettingsFileAssociations,
    SettingsLicenses,
    SettingsAppInfo,
    SettingsWhatsNew,
    SettingsUpdateChannel,

    // Granular deep-linked Settings controls
    SettingAppLock,
    SettingLockTimeout,
    SettingPrivateScreen,
    SettingCrashReporting,
    SettingUsageData,
    SettingSupportCode,
    SettingThemePalette,

    SettingFilePdf,
    SettingFileImage,
    SettingFileVideo,
    SettingFileAudio,
    SettingFileHtml,
    SettingFileText,
    SettingFileZip,

    SettingNotifExamRegistration,
    SettingNotifExamResults,
    SettingNotifExamCalendar,
    SettingNotifPaymentDeadlines,
    SettingNotifAppUpdates,
    SettingNotifLectureReminders,
    SettingNotifRefreshInterval,
    SettingNotifIgnoredCourses,

    // Career & Profile stat targets
    CareerWeightedAverage,
    CareerArithmeticAverage,
    CareerGraduationBase,
    CareerCredits,
    CareerPassedExamsCount,
    CareerGradeTrend,
}
