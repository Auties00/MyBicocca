package it.attendance100.mybicocca.domain.model.search

import it.attendance100.mybicocca.core.notification.NotificationChannelId
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.settings.AppTheme
import it.attendance100.mybicocca.domain.model.settings.BadgeCardTheme
import it.attendance100.mybicocca.domain.model.settings.ThemeMode

/** Identifies a boolean preference that can be toggled inline from a dual-zone search row. */
sealed interface SearchToggleId {
    data object Haptics : SearchToggleId
    data object AppLock : SearchToggleId
    data object PrivateScreen : SearchToggleId
    data object CrashReporting : SearchToggleId
    data object UsageData : SearchToggleId
    data object LectureReminders : SearchToggleId
    data class NotificationChannel(val channel: NotificationChannelId) : SearchToggleId
    data object DarkMode : SearchToggleId
    data object PdfDarkMode : SearchToggleId
    data object PdfHorizontalScroll : SearchToggleId
    data class CalendarVisibility(val accountId: AccountId, val calendarId: CalendarId) : SearchToggleId
    data class ExamCourseMute(val courseKey: String) : SearchToggleId
}

/** Identity value a [SearchPreview.BadgeFieldCard] copies, and where it sits on the badge. */
enum class BadgeField { StudentNumber, Email, FiscalCode }

/** What an e-learning hit is, shown as an icon in a shape on the right of its row. */
enum class CourseMaterialKind {
    Pdf, Slides, Sheet, Document, Image, Video, Audio, Archive, Link, Folder, Text, Forum, Assignment, Quiz, Syllabus, Other;

    companion object {
        /** The kind of a file from its extension, or null when [extension] is unknown. */
        fun ofExtension(extension: String?): CourseMaterialKind? = when (extension?.lowercase()) {
            "pdf" -> Pdf
            "ppt", "pptx", "odp", "key" -> Slides
            "xls", "xlsx", "ods", "csv" -> Sheet
            "doc", "docx", "odt", "rtf" -> Document
            "png", "jpg", "jpeg", "gif", "webp", "svg", "bmp" -> Image
            "mp4", "mkv", "webm", "mov", "avi", "m4v" -> Video
            "mp3", "wav", "m4a", "ogg", "flac" -> Audio
            "zip", "rar", "7z", "tar", "gz", "tgz" -> Archive
            "txt", "md", "html", "htm" -> Text
            else -> null
        }
    }
}

/** Semantic Material 3 Expressive silhouette used for Tier-1 right-side stamps. */
enum class SearchStampShape {
    /** Celebratory / active shape (e.g., 30L cum laude). */
    Sunny,
    /** Organic 6-lobed cookie (numeric grades 18..30, active counts). */
    Cookie6,
    /** Architectural 4-lobed squircle (building codes U6/U14, file extensions). */
    Cookie4,
    /** Soft warning badge (missing prerequisites / attention). */
    Puffy,
    /** Neutral circular stamp (pending clock, language flag). */
    Circle,
}

/** Semantic tonal color role for Tier-1 stamps and Tier-2 pills. */
enum class SearchStampTone {
    Primary,
    Secondary,
    Tertiary,
    Attention,
    Neutral,
}

/** Semantic icon glyph for Tier-1 stamps when rendering an icon instead of short text. */
enum class SearchStampGlyph {
    Check,
    PendingClock,
    Warning,
    CanteenBag,
    Book,
    Menu,
}

/**
 * Rich informative preview attached to a [SearchResult], organized into three expressive tiers:
 * - **Tier 1** ([ShapeStamp], [ToggleSwitch]): compact right-inline M3E shape stamp or split-action switch.
 * - **Tier 2** ([Pill]): right-inline tonal pill for medium-length live values or copyable codes.
 * - **Tier 3** ([Tier3]): full-width below-text rich visual preview card, with a compact inline
 *   fallback text for smart density gating when sitting low in a broad multi-category result list.
 */
sealed interface SearchPreview {

    /** Tier 1A: Compact M3E organic/material shape on the right carrying a short code, grade, count, or state glyph. */
    data class ShapeStamp(
        val text: String? = null,
        val glyph: SearchStampGlyph? = null,
        val shape: SearchStampShape = SearchStampShape.Cookie6,
        val tone: SearchStampTone = SearchStampTone.Secondary,
    ) : SearchPreview

    /**
     * Tier 1B: Dual-zone split-action [Switch] on the right of a boolean setting hit.
     * When [requiresInteractivePrompt] is true (e.g., App Lock password verification, or Private
     * Screen while App Lock is off), tapping the switch delegates to navigation + prompt.
     */
    data class ToggleSwitch(
        val toggleId: SearchToggleId,
        val checked: Boolean,
        val enabled: Boolean = true,
        val requiresInteractivePrompt: Boolean = false,
    ) : SearchPreview

    /**
     * Tier 2: Right-inline tonal value pill (e.g., `"5 min"`, `"27.85 / 30"`, `"Apri in app"`).
     * When [copyPayload] is non-null, tapping the pill copies it immediately with haptic feedback.
     */
    data class Pill(
        val text: String,
        val monospace: Boolean = false,
        val tone: SearchStampTone = SearchStampTone.Neutral,
        val copyPayload: String? = null,
    ) : SearchPreview

    /** Tier 1C: Actual vector drawable artwork (e.g., Mensa dish illustration or takeaway bag). */
    data class DrawableBadge(
        val drawableRes: Int,
        val tintWithPrimary: Boolean = false,
    ) : SearchPreview

    /** Tier 1A: the [kind] of an e-learning hit; [highlighted] for one in progress. */
    data class CourseMaterial(
        val kind: CourseMaterialKind,
        val highlighted: Boolean = false,
    ) : SearchPreview

    /** Tier 1C: the flag of a language, with an "active" mark when the app runs in it. */
    data class LanguageFlag(
        val languageTag: String,
        val isActive: Boolean,
    ) : SearchPreview

    /** Tier 1C: White-and-red CoffeecApp NFC key fob with mapped MyBicocca logo. */
    data object CoffeecAppFob : SearchPreview

    /**
     * Tier 1D: Right-inline pill containing 3 slowly rotating M3E organic shapes colored in
     * [appTheme]'s palette. When [isActive] is true, the row also displays an inline "Attivo" pill
     * next to the title (Variant A).
     */
    data class PaletteShapesPill(
        val appTheme: AppTheme,
        val isActive: Boolean = false,
    ) : SearchPreview

    /**
     * Tier 1E: Right-inline miniature animated phone preview rendered in [appTheme] + [themeMode]
     * with a circular Moon/Sun/Auto corner badge on the bottom right.
     */
    data class InlineThemePhone(
        val appTheme: AppTheme,
        val themeMode: ThemeMode,
    ) : SearchPreview

    /** Marker for Tier-3 below-text full-width cards with smart-density compact fallback. */
    sealed interface Tier3 : SearchPreview {
        val compactFallbackText: String?
    }

    /** One unpaid tax installment shown inside [UnpaidTaxesCard]. */
    data class TaxReceiptItem(
        val title: String,
        val amountLabel: String,
        val code: String? = null,
        val overdue: Boolean = false,
    )

    /** Tier 1F: Right-inline zigzag receipt preview (matching TaxesPage) for unpaid tuition installments. */
    data class UnpaidTaxesCard(
        val receipts: List<TaxReceiptItem>,
        val compactFallbackText: String? = null,
    ) : SearchPreview

    /** Tier 3A: Live color-palette orbs + active theme & light/dark mode summary card. */
    data class ThemeCard(
        val appTheme: AppTheme,
        val themeMode: ThemeMode,
        override val compactFallbackText: String? = null,
    ) : Tier3

    /** Tier 3B: Readonly 2×5 OTP-style support code boxes (touch to copy with Sunny checkmark pop). */
    data class SupportCodeCard(
        val code: String,
        override val compactFallbackText: String? = code,
    ) : Tier3

    /** Tier 3C: Flat static student ID badge (`StaticStudentCard`) rendered full-width below the row. */
    data class StudentBadgeCard(
        val careerId: CareerId,
        val studentNumber: String,
        val degreeName: String,
        val badgeTheme: BadgeCardTheme = BadgeCardTheme.Default,
        override val compactFallbackText: String? = studentNumber,
    ) : Tier3

    /**
     * Tier 3C': a copyable identity value. The matricola and the email show as a thin strip of the
     * student badge centred on that line; the fiscal code, which the badge does not carry, shows
     * as code boxes. Tapping the row copies [value].
     */
    data class BadgeFieldCard(
        val careerId: CareerId,
        val field: BadgeField,
        val value: String,
        val badgeTheme: BadgeCardTheme = BadgeCardTheme.Default,
        override val compactFallbackText: String? = null,
    ) : Tier3

    /** Tier 3: the pickup barcode of the one active canteen order, which the row opens. */
    data class MensaOrderCard(
        val reservationId: Int,
        val barcodeValue: String,
        override val compactFallbackText: String? = null,
    ) : Tier3

    /** Tier 3: a professor's email under their row, copied on tap. */
    data class StaffContactCard(
        val email: String,
        override val compactFallbackText: String? = null,
    ) : Tier3

    /** Tier 3D: E-learning course file, link, text resource, or staff preview card. */
    data class CourseResourceCard(
        val kind: CourseMaterialKind,
        val fileName: String? = null,
        val sizeBytes: Long? = null,
        val courseName: String,
        val sectionName: String? = null,
        val isDirectOpen: Boolean = false,
        val snippet: String? = null,
        override val compactFallbackText: String? = null,
    ) : Tier3

    /** Tier 3E: Upcoming lesson or exam sub-card with time window, room chip, and teacher/course. */
    data class EventDetailCard(
        val dateLabel: String,
        val timeWindow: String?,
        val roomLabel: String?,
        val teacherOrCourse: String?,
        val isExam: Boolean,
        override val compactFallbackText: String? = roomLabel ?: timeWindow,
    ) : Tier3
}
