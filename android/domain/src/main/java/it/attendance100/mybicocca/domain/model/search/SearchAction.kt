package it.attendance100.mybicocca.domain.model.search

/**
 * Things a user can DO from the unified search, as opposed to places to land on. The UI
 * layer maps each action to a guided navigation plan (tab, then page, then sheet, animated
 * step by step, plus optional post-landing quick actions); domain stays ignorant of navigation types.
 */
enum class SearchAction {
    BookExam,
    MarkPresence,
    ReserveLibrarySeat,
    BookAppointment,
    AddCourse,
    PayTaxes,
    CompileQuestionnaire,
    EditStudyPlan,
    HypotheticalAverage,
    ChangeTheme,
    AddAccount,

    // Informative & delayed quick actions
    CopyMatricola,
    CopyInstitutionalEmail,
    CopyFiscalCode,
    CheckAppUpdates,
    ExportCalendar,
    ImportCalendar,
    FollowProgramme,
    OrderCanteen,

    // CoffeecApp
    EmulateNfcKeyFob,
    ScanDispenserQr,
    TopUpCoffeecApp,
    LinkCoffeecAppTag,
    CoffeecAppCards,

    // Mensa
    MensaAllergens,
    MensaFavourites,
    MensaActiveOrders,

    // Library & Attendance
    VerifyLibraryPresence,
    QuickAttendanceCheckIn,

    // Calendar controls
    CalendarViewDay,
    CalendarViewWeek,
    CalendarViewMonth,
    CalendarJumpToday,
    ScanCalendarQr,
    ShareCalendar,

    // Inline Settings / Security / PDF viewer
    LockAppNow,
    ToggleDarkMode,
    PdfDarkMode,
    PdfScrollDirection,
}
