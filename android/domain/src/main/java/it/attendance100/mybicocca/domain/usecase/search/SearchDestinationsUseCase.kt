package it.attendance100.mybicocca.domain.usecase.search

import androidx.annotation.StringRes
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.search.MatchInput
import it.attendance100.mybicocca.core.search.SearchMatcher
import it.attendance100.mybicocca.core.text.LocaleCachedCatalog
import it.attendance100.mybicocca.core.text.StringResolver
import it.attendance100.mybicocca.domain.model.search.SearchDestination
import it.attendance100.mybicocca.domain.model.search.SearchResult
import javax.inject.Inject

/**
 * Scores the catalog of app sub-pages, modals, granular settings, and career statistics against
 * the query.
 */
class SearchDestinationsUseCase @Inject constructor(
    private val stringResolver: StringResolver
) {

    private data class ResolvedEntry(
        val entry: Entry,
        val title: String,
        val aliases: List<String>,
    )

    private val catalog = LocaleCachedCatalog(Entries) { entry, resolver ->
        ResolvedEntry(
            entry = entry,
            title = resolver.getString(entry.titleRes),
            aliases = entry.aliasResList.map { resolver.getString(it) } + entry.rawAliases,
        )
    }

    operator fun invoke(query: String): List<SearchResult.Destination> =
        catalog.get(stringResolver).mapNotNull { item ->
            val score = SearchMatcher.score(query, MatchInput(item.title, item.aliases))
                ?: return@mapNotNull null
            SearchResult.Destination(
                destination = item.entry.destination,
                titleRes = item.entry.titleRes,
                subtitleRes = item.entry.subtitleRes,
                score = score,
            )
        }

    private data class Entry(
        val destination: SearchDestination,
        @StringRes val titleRes: Int,
        @StringRes val subtitleRes: Int?,
        val aliasResList: List<Int> = emptyList(),
        val rawAliases: List<String> = emptyList(),
    )

    private companion object {
        val Entries = listOf(
            Entry(
                SearchDestination.TabCalendar,
                R.string.search_dest_calendar_title, null,
                listOf(
                    R.string.search_dest_calendar_alias_1,
                    R.string.search_dest_calendar_alias_2,
                    R.string.search_dest_calendar_alias_3,
                    R.string.search_dest_calendar_alias_4,
                ),
                rawAliases = listOf(
                    "giornata",
                    "impegno",
                    "pianificazione",
                    "schedule",
                    "planner",
                ),
            ),
            Entry(
                SearchDestination.TabElearning,
                R.string.search_dest_elearning_title, null,
                listOf(
                    R.string.search_dest_elearning_alias_1,
                    R.string.search_dest_elearning_alias_2,
                    R.string.search_dest_elearning_alias_3,
                    R.string.search_dest_elearning_alias_4,
                ),
                rawAliases = listOf(
                    "slide",
                    "dispensa",
                    "compito",
                    "assignment",
                    "quiz",
                    "syllabus",
                ),
            ),
            Entry(
                SearchDestination.TabMap,
                R.string.search_dest_map_title, null,
                listOf(
                    R.string.search_dest_map_alias_1,
                    R.string.search_dest_map_alias_2,
                    R.string.search_dest_map_alias_3,
                    R.string.search_dest_map_alias_4,
                    R.string.search_dest_map_alias_5,
                ),
                rawAliases = listOf(
                    "dove",
                    "posizione",
                    "location",
                    "navigation",
                    "classroom",
                ),
            ),
            Entry(
                SearchDestination.TabRegistry,
                R.string.search_dest_registry_title, null,
                listOf(
                    R.string.search_dest_registry_alias_1,
                    R.string.search_dest_registry_alias_2,
                    R.string.search_dest_registry_alias_3,
                ),
                rawAliases = listOf(
                    "esse3",
                    "pratica",
                    "amministrativo",
                    "student desk",
                ),
            ),
            Entry(
                SearchDestination.Profile,
                R.string.search_dest_profile_title, null,
                listOf(
                    R.string.search_dest_profile_alias_1,
                    R.string.search_dest_profile_alias_2,
                    R.string.search_dest_profile_alias_3,
                    R.string.search_dest_profile_alias_4,
                    R.string.search_dest_profile_alias_5,
                    R.string.search_dest_profile_alias_8,
                    R.string.search_dest_profile_alias_9,
                ),
                rawAliases = listOf(
                    "anagrafica",
                    "riepilogo voto",
                    "utente",
                    "gpa",
                    "personal info",
                    "user bio",
                ),
            ),
            Entry(
                SearchDestination.AccountSwitcher,
                R.string.search_dest_account_switcher_title, R.string.search_dest_account_switcher_subtitle,
                listOf(
                    R.string.search_dest_account_switcher_alias_1,
                    R.string.search_dest_account_switcher_alias_2,
                    R.string.search_dest_account_switcher_alias_3,
                    R.string.search_dest_account_switcher_alias_4,
                ),
                rawAliases = listOf(
                    "account",
                    "accounts",
                    "account switcher",
                    "logout",
                    "sign out",
                ),
            ),
            Entry(
                SearchDestination.Taxes,
                R.string.search_dest_taxes_title, R.string.search_dest_taxes_subtitle,
                listOf(
                    R.string.search_dest_taxes_alias_1,
                    R.string.search_dest_taxes_alias_2,
                    R.string.search_dest_taxes_alias_3,
                    R.string.search_dest_taxes_alias_4,
                    R.string.search_dest_taxes_alias_5,
                ),
                rawAliases = listOf(
                    "rata",
                    "mav",
                    "contributo",
                    "bill",
                    "instalment",
                    "charge",
                ),
            ),
            Entry(
                SearchDestination.ExamResults,
                R.string.search_dest_exam_results_title,
                R.string.search_dest_exam_results_subtitle,
                listOf(
                    R.string.search_dest_exam_results_alias_1,
                    R.string.search_dest_exam_results_alias_2,
                    R.string.search_dest_exam_results_alias_3,
                    R.string.search_dest_exam_results_alias_4,
                ),
                rawAliases = listOf(
                    "accetta",
                    "rifiuta",
                    "punteggio",
                    "score",
                    "accept",
                ),
            ),
            Entry(
                SearchDestination.BookedExams,
                R.string.search_dest_booked_exams_title,
                R.string.search_dest_booked_exams_subtitle,
                listOf(
                    R.string.search_dest_booked_exams_alias_1,
                    R.string.search_dest_booked_exams_alias_2,
                    R.string.search_dest_booked_exams_alias_3,
                    R.string.search_dest_booked_exams_alias_4,
                ),
                rawAliases = listOf(
                    "scritto",
                    "orale",
                    "test session",
                    "upcoming test",
                    "enrolled",
                ),
            ),
            Entry(
                SearchDestination.StudyPlan,
                R.string.search_dest_study_plan_title,
                R.string.search_dest_study_plan_subtitle,
                listOf(
                    R.string.search_dest_study_plan_alias_1,
                    R.string.search_dest_study_plan_alias_2,
                    R.string.search_dest_study_plan_alias_3,
                ),
                rawAliases = listOf(
                    "percorso",
                    "insegnamento",
                    "opzionale",
                    "curriculum",
                    "elective",
                    "subject list",
                ),
            ),
            Entry(
                SearchDestination.Attendance,
                R.string.search_dest_attendance_title,
                R.string.search_dest_attendance_subtitle,
                listOf(
                    R.string.search_dest_attendance_alias_1,
                    R.string.search_dest_attendance_alias_2,
                    R.string.search_dest_attendance_alias_3,
                ),
                rawAliases = listOf(
                    "easystaff",
                    "registro",
                    "assenza",
                    "check in",
                    "register",
                    "absent",
                ),
            ),
            Entry(
                SearchDestination.Questionnaires,
                R.string.search_dest_questionnaires_title,
                R.string.search_dest_questionnaires_subtitle,
                listOf(
                    R.string.search_dest_questionnaires_alias_1,
                    R.string.search_dest_questionnaires_alias_2,
                ),
                rawAliases = listOf(
                    "sondaggio",
                    "opinione",
                    "giudizio",
                    "survey",
                    "feedback",
                    "rating",
                ),
            ),
            Entry(
                SearchDestination.Appointments,
                R.string.search_dest_appointments_title,
                R.string.search_dest_appointments_subtitle,
                listOf(
                    R.string.search_dest_appointments_alias_1,
                    R.string.search_dest_appointments_alias_2,
                    R.string.search_dest_appointments_alias_3,
                    R.string.search_dest_appointments_alias_4,
                    R.string.search_dest_appointments_alias_5,
                ),
                rawAliases = listOf(
                    "segreteria",
                    "colloquio",
                    "ricevimento",
                    "registrar",
                    "meeting",
                    "desk",
                ),
            ),
            Entry(
                SearchDestination.Enrollments,
                R.string.search_dest_enrollments_title,
                R.string.search_dest_enrollments_subtitle,
                listOf(
                    R.string.search_dest_enrollments_alias_1,
                    R.string.search_dest_enrollments_alias_2,
                    R.string.search_dest_enrollments_alias_3,
                    R.string.search_dest_enrollments_alias_4,
                ),
                rawAliases = listOf(
                    "anno accademico",
                    "fuori corso",
                    "stato carriera",
                    "registration",
                    "academic year",
                    "admission",
                ),
            ),
            Entry(
                SearchDestination.Titles,
                R.string.search_dest_titles_title, R.string.search_dest_titles_subtitle,
                listOf(
                    R.string.search_dest_titles_alias_1,
                    R.string.search_dest_titles_alias_2,
                    R.string.search_dest_titles_alias_3,
                ),
                rawAliases = listOf(
                    "laurea",
                    "certificato",
                    "attestato",
                    "degree",
                    "certificate",
                    "credential",
                ),
            ),
            Entry(
                SearchDestination.Library,
                R.string.search_dest_library_title, R.string.search_dest_library_subtitle,
                listOf(
                    R.string.search_dest_library_alias_1,
                    R.string.search_dest_library_alias_2,
                    R.string.search_dest_library_alias_3,
                    R.string.search_dest_library_alias_4,
                    R.string.search_dest_library_alias_5,
                ),
                rawAliases = listOf(
                    "tavolo",
                    "scrivania",
                    "lettura",
                    "desk",
                    "reading",
                    "quiet",
                ),
            ),
            Entry(
                SearchDestination.Refunds,
                R.string.search_dest_refunds_title, R.string.search_dest_refunds_subtitle,
                listOf(
                    R.string.search_dest_refunds_alias_1,
                    R.string.search_dest_refunds_alias_2,
                ),
                rawAliases = listOf(
                    "mandato",
                    "iban",
                    "accredito",
                    "payout",
                    "money back",
                    "credit back",
                ),
            ),
            Entry(
                SearchDestination.Isee,
                R.string.search_dest_isee_title, R.string.search_dest_isee_subtitle,
                listOf(
                    R.string.search_dest_isee_alias_1,
                    R.string.search_dest_isee_alias_2,
                    R.string.search_dest_isee_alias_3,
                    R.string.search_dest_isee_alias_4,
                ),
                rawAliases = listOf(
                    "dichiarazione",
                    "caf",
                    "agevolazione",
                    "financial aid",
                    "bracket",
                    "tax relief",
                ),
            ),

            // Previously missing screens & modals
            Entry(
                SearchDestination.Mensa,
                R.string.search_dest_mensa_title, R.string.search_dest_mensa_subtitle,
                listOf(
                    R.string.search_dest_mensa_alias_1,
                    R.string.search_dest_mensa_alias_2,
                    R.string.search_dest_mensa_alias_4,
                    R.string.search_dest_mensa_alias_5,
                ),
                rawAliases = listOf(
                    "pasto",
                    "piatto",
                    "cibo",
                    "food",
                    "meal",
                    "cafeteria",
                ),
            ),
            Entry(
                SearchDestination.MensaMenu,
                R.string.mensa_hub_menu_title, R.string.search_dest_mensa_menu_subtitle,
                listOf(
                    R.string.search_dest_mensa_menu_alias_1,
                    R.string.search_dest_mensa_menu_alias_2,
                    R.string.search_dest_mensa_menu_alias_3,
                    R.string.search_dest_mensa_menu_alias_4,
                ),
            ),
            Entry(
                SearchDestination.CoffeecApp,
                R.string.search_dest_coffeecapp_title, R.string.search_dest_coffeecapp_subtitle,
                listOf(
                    R.string.search_dest_coffeecapp_alias_1,
                    R.string.search_dest_coffeecapp_alias_2,
                    R.string.search_dest_coffeecapp_alias_3,
                    R.string.search_dest_coffeecapp_alias_4,
                    R.string.search_dest_coffeecapp_alias_5,
                ),
                rawAliases = listOf(
                    "ricarica",
                    "bevanda",
                    "merendina",
                    "dispenser",
                    "wallet",
                    "drink",
                ),
            ),
            Entry(
                SearchDestination.Deadlines,
                R.string.search_dest_deadlines_title, R.string.search_dest_deadlines_subtitle,
                listOf(
                    R.string.search_dest_deadlines_alias_1,
                    R.string.search_dest_deadlines_alias_2,
                    R.string.search_dest_deadlines_alias_3,
                ),
                rawAliases = listOf(
                    "termine",
                    "imminente",
                    "avviso",
                    "reminder",
                    "upcoming",
                    "overdue",
                ),
            ),
            Entry(
                SearchDestination.Calendars,
                R.string.search_dest_calendars_title, R.string.search_dest_calendars_subtitle,
                listOf(
                    R.string.search_dest_calendars_alias_1,
                    R.string.search_dest_calendars_alias_2,
                    R.string.search_dest_calendars_alias_3,
                ),
                rawAliases = listOf(
                    "orario",
                    "importa",
                    "esporta",
                    "schedule",
                    "import",
                    "export",
                ),
            ),
            Entry(
                SearchDestination.ManageCourses,
                R.string.search_dest_manage_courses_title, R.string.search_dest_manage_courses_subtitle,
                listOf(
                    R.string.search_dest_manage_courses_alias_1,
                    R.string.search_dest_manage_courses_alias_2,
                    R.string.search_dest_manage_courses_alias_3,
                ),
                rawAliases = listOf(
                    "gruppo classe",
                    "canale",
                    "nascondi materia",
                    "hide class",
                    "visibility",
                ),
            ),
            Entry(
                SearchDestination.PassedExams,
                R.string.search_dest_passed_exams_title, R.string.search_dest_passed_exams_subtitle,
                listOf(
                    R.string.search_dest_passed_exams_alias_1,
                    R.string.search_dest_passed_exams_alias_2,
                    R.string.search_dest_passed_exams_alias_3,
                    R.string.search_dest_passed_exams_alias_4,
                ),
                rawAliases = listOf(
                    "storico",
                    "carriera",
                    "verbalizzato",
                    "academic record",
                    "career history",
                    "completed",
                ),
            ),
            Entry(
                SearchDestination.StudentBadge,
                R.string.search_dest_student_badge_title, R.string.search_dest_student_badge_subtitle,
                listOf(
                    R.string.search_dest_student_badge_alias_1,
                    R.string.search_dest_student_badge_alias_2,
                    R.string.search_dest_student_badge_alias_3,
                    R.string.search_dest_student_badge_alias_4,
                ),
                rawAliases = listOf(
                    "tessera",
                    "matricola",
                    "barcode",
                    "campus pass",
                    "qr",
                ),
            ),

            // Settings root & sub-sheets
            Entry(
                SearchDestination.Settings,
                R.string.search_dest_settings_title, null,
                listOf(
                    R.string.search_dest_settings_alias_1,
                    R.string.search_dest_settings_alias_2,
                    R.string.search_dest_settings_alias_3,
                    R.string.search_dest_settings_alias_4,
                ),
                rawAliases = listOf(
                    "personalizza",
                    "parametro",
                    "regola",
                    "customize",
                ),
            ),
            Entry(
                SearchDestination.SettingsAppearance,
                R.string.search_dest_settings_appearance_title,
                R.string.search_dest_settings_appearance_subtitle,
                listOf(
                    R.string.search_dest_settings_appearance_alias_1,
                    R.string.search_dest_settings_appearance_alias_2,
                    R.string.search_dest_settings_appearance_alias_3,
                    R.string.search_dest_settings_appearance_alias_4,
                    R.string.search_dest_settings_appearance_alias_5,
                    R.string.search_dest_settings_appearance_alias_6,
                ),
                rawAliases = listOf(
                    "notte",
                    "grafica",
                    "sfondo",
                    "palette",
                    "night",
                ),
            ),
            Entry(
                SearchDestination.SettingsSecurity,
                R.string.search_dest_settings_security_title,
                R.string.search_dest_settings_security_subtitle,
                listOf(
                    R.string.search_dest_settings_security_alias_1,
                    R.string.search_dest_settings_security_alias_2,
                    R.string.search_dest_settings_security_alias_3,
                    R.string.search_dest_settings_security_alias_4,
                    R.string.search_dest_settings_security_alias_5,
                    R.string.search_dest_settings_security_alias_6,
                    R.string.search_dest_settings_security_alias_7,
                    R.string.search_dest_settings_security_alias_8,
                    R.string.search_dest_settings_security_alias_9,
                ),
                rawAliases = listOf(
                    "protezione",
                    "telemetria",
                    "schermo",
                    "protection",
                    "audit",
                ),
            ),
            Entry(
                SearchDestination.SettingsLanguage,
                R.string.search_dest_settings_language_title,
                R.string.search_dest_settings_language_subtitle,
                listOf(
                    R.string.search_dest_settings_language_alias_1,
                    R.string.search_dest_settings_language_alias_2,
                    R.string.search_dest_settings_language_alias_3,
                    R.string.search_dest_settings_language_alias_4,
                ),
                rawAliases = listOf(
                    "inglese",
                    "idioma",
                    "paese",
                    "italian",
                    "locale",
                    "region",
                ),
            ),
            Entry(
                SearchDestination.SettingsHaptic,
                R.string.search_dest_settings_haptic_title,
                R.string.search_dest_settings_haptic_subtitle,
                listOf(
                    R.string.search_dest_settings_haptic_alias_1,
                    R.string.search_dest_settings_haptic_alias_2,
                    R.string.search_dest_settings_haptic_alias_3,
                ),
                rawAliases = listOf(
                    "tattile",
                    "risposta",
                    "rullo",
                    "tactile",
                    "buzz",
                ),
            ),
            Entry(
                SearchDestination.SettingsNotifications,
                R.string.search_dest_settings_notifications_title,
                R.string.search_dest_settings_notifications_subtitle,
                listOf(
                    R.string.search_dest_settings_notifications_alias_1,
                    R.string.search_dest_settings_notifications_alias_2,
                    R.string.search_dest_settings_notifications_alias_3,
                    R.string.search_dest_settings_notifications_alias_4,
                ),
                rawAliases = listOf(
                    "suoneria",
                    "silenzia",
                    "canale",
                    "mute",
                    "banner",
                ),
            ),
            Entry(
                SearchDestination.SettingsNotificationHistory,
                R.string.search_dest_settings_notification_history_title,
                R.string.search_dest_settings_notification_history_subtitle,
                listOf(
                    R.string.search_dest_settings_notification_history_alias_1,
                    R.string.search_dest_settings_notification_history_alias_2,
                ),
                rawAliases = listOf(
                    "storico avviso",
                    "registro",
                    "archivio",
                    "archive",
                    "recent alert",
                    "inbox",
                ),
            ),
            Entry(
                SearchDestination.SettingsFileAssociations,
                R.string.search_dest_settings_file_associations_title,
                R.string.search_dest_settings_file_associations_subtitle,
                listOf(
                    R.string.search_dest_settings_file_associations_alias_1,
                    R.string.search_dest_settings_file_associations_alias_2,
                    R.string.search_dest_settings_file_associations_alias_3,
                    R.string.search_dest_settings_file_associations_alias_4,
                ),
                rawAliases = listOf(
                    "apertura file",
                    "file opening",
                    "visualizzatore",
                    "programma",
                    "viewer",
                ),
            ),
            Entry(
                SearchDestination.SettingsLicenses,
                R.string.search_dest_settings_licenses_title,
                R.string.search_dest_settings_licenses_subtitle,
                listOf(
                    R.string.search_dest_settings_licenses_alias_1,
                    R.string.search_dest_settings_licenses_alias_2,
                    R.string.search_dest_settings_licenses_alias_3,
                ),
                rawAliases = listOf(
                    "nota legale",
                    "credito",
                    "terza parte",
                    "attribution",
                    "dependency",
                    "third party",
                ),
            ),
            Entry(
                SearchDestination.SettingsAppInfo,
                R.string.search_dest_settings_app_info_title,
                R.string.search_dest_settings_app_info_subtitle,
                listOf(
                    R.string.search_dest_settings_app_info_alias_1,
                    R.string.search_dest_settings_app_info_alias_2,
                    R.string.search_dest_settings_app_info_alias_3,
                    R.string.search_dest_settings_app_info_alias_4,
                ),
                rawAliases = listOf(
                    "sviluppatore",
                    "autore",
                    "codice sorgente",
                    "developer",
                    "release",
                    "credit",
                ),
            ),
            Entry(
                SearchDestination.SettingsWhatsNew,
                R.string.search_dest_settings_whats_new_title,
                R.string.search_dest_settings_whats_new_subtitle,
                listOf(
                    R.string.search_dest_settings_whats_new_alias_1,
                    R.string.search_dest_settings_whats_new_alias_2,
                    R.string.search_dest_settings_whats_new_alias_3,
                ),
                rawAliases = listOf(
                    "aggiornamento",
                    "miglioria",
                    "aggiunta",
                    "update",
                    "recent change",
                    "feature list",
                ),
            ),
            Entry(
                SearchDestination.SettingsUpdateChannel,
                R.string.search_dest_settings_update_channel_title,
                R.string.search_dest_settings_update_channel_subtitle,
                listOf(
                    R.string.search_dest_settings_update_channel_alias_1,
                    R.string.search_dest_settings_update_channel_alias_2,
                    R.string.search_dest_settings_update_channel_alias_3,
                ),
                rawAliases = listOf(
                    "stabile",
                    "anteprima",
                    "sperimentale",
                    "stable",
                    "preview",
                    "release track",
                ),
            ),

            // Granular Settings
            Entry(
                SearchDestination.SettingAppLock,
                R.string.search_setting_app_lock_title,
                R.string.search_setting_app_lock_subtitle,
                listOf(
                    R.string.search_setting_app_lock_alias_1,
                    R.string.search_setting_app_lock_alias_2,
                    R.string.search_setting_app_lock_alias_3,
                ),
                rawAliases = listOf(
                    "viso",
                    "protezione",
                    "sicurezza",
                    "face id",
                    "passcode",
                    "security",
                ),
            ),
            Entry(
                SearchDestination.SettingLockTimeout,
                R.string.search_setting_lock_timeout_title,
                R.string.search_setting_lock_timeout_subtitle,
                listOf(
                    R.string.search_setting_lock_timeout_alias_1,
                    R.string.search_setting_lock_timeout_alias_2,
                    R.string.search_setting_lock_timeout_alias_3,
                    R.string.search_setting_lock_timeout_alias_4,
                ),
                rawAliases = listOf(
                    "ritardo",
                    "minuto attesa",
                    "pausa schermo",
                    "delay",
                    "idle time",
                    "duration",
                ),
            ),
            Entry(
                SearchDestination.SettingPrivateScreen,
                R.string.search_setting_private_screen_title,
                R.string.search_setting_private_screen_subtitle,
                listOf(
                    R.string.search_setting_private_screen_alias_1,
                    R.string.search_setting_private_screen_alias_2,
                    R.string.search_setting_private_screen_alias_3,
                ),
                rawAliases = listOf(
                    "screenshot",
                    "cattura",
                    "sfocato",
                    "blur",
                    "hide content",
                ),
            ),
            Entry(
                SearchDestination.SettingCrashReporting,
                R.string.search_setting_crash_reporting_title,
                R.string.search_setting_crash_reporting_subtitle,
                listOf(
                    R.string.search_setting_crash_reporting_alias_1,
                    R.string.search_setting_crash_reporting_alias_2,
                    R.string.search_setting_crash_reporting_alias_3,
                ),
                rawAliases = listOf(
                    "chiusura improvvisa",
                    "problema tecnico",
                    "invio log",
                    "issue log",
                    "freeze",
                    "stacktrace",
                ),
            ),
            Entry(
                SearchDestination.SettingUsageData,
                R.string.search_setting_usage_data_title,
                R.string.search_setting_usage_data_subtitle,
                listOf(
                    R.string.search_setting_usage_data_alias_1,
                    R.string.search_setting_usage_data_alias_2,
                    R.string.search_setting_usage_data_alias_3,
                ),
                rawAliases = listOf(
                    "statistica",
                    "tracciamento",
                    "anonimo",
                    "tracking",
                    "metric",
                    "anonymous",
                ),
            ),
            Entry(
                SearchDestination.SettingSupportCode,
                R.string.search_setting_support_code_title,
                R.string.search_setting_support_code_subtitle,
                listOf(
                    R.string.search_setting_support_code_alias_1,
                    R.string.search_setting_support_code_alias_2,
                    R.string.search_setting_support_code_alias_3,
                    R.string.search_action_copy_support_code_alias_1,
                    R.string.search_action_copy_support_code_alias_2,
                    R.string.search_action_copy_support_code_alias_3,
                    R.string.search_action_copy_support_code_alias_4,
                ),
                rawAliases = listOf(
                    "assistenza",
                    "segnalazione",
                    "reference",
                ),
            ),
            Entry(
                SearchDestination.SettingThemePalette,
                R.string.search_setting_theme_palette_title,
                R.string.search_setting_theme_palette_subtitle,
                listOf(
                    R.string.search_setting_theme_palette_alias_1,
                    R.string.search_setting_theme_palette_alias_2,
                    R.string.search_setting_theme_palette_alias_3,
                ),
                rawAliases = listOf(
                    "tinta",
                    "sfumatura",
                    "monet",
                    "accent",
                    "swatch",
                    "wallpaper",
                ),
            ),

            // Per-kind File Opening
            Entry(
                SearchDestination.SettingFilePdf,
                R.string.search_setting_file_pdf_title,
                R.string.search_setting_file_common_subtitle,
                rawAliases = listOf(
                    "pdf",
                    "lettore pdf",
                    "documento pdf",
                    "dispensa",
                    "allegato",
                    "viewer",
                    "reader",
                ),
            ),
            Entry(
                SearchDestination.SettingFileImage,
                R.string.search_setting_file_image_title,
                R.string.search_setting_file_common_subtitle,
                rawAliases = listOf(
                    "png",
                    "jpg",
                    "jpeg",
                    "foto",
                    "images",
                    "galleria",
                    "grafica",
                    "photo",
                    "picture",
                ),
            ),
            Entry(
                SearchDestination.SettingFileVideo,
                R.string.search_setting_file_video_title,
                R.string.search_setting_file_common_subtitle,
                rawAliases = listOf(
                    "mp4",
                    "player video",
                    "registrazioni",
                    "filmato",
                    "lezione registrata",
                    "clip",
                    "recording",
                ),
            ),
            Entry(
                SearchDestination.SettingFileAudio,
                R.string.search_setting_file_audio_title,
                R.string.search_setting_file_common_subtitle,
                rawAliases = listOf(
                    "mp3",
                    "wav",
                    "suono",
                    "vocale",
                    "traccia",
                    "sound",
                    "podcast",
                ),
            ),
            Entry(
                SearchDestination.SettingFileHtml,
                R.string.search_setting_file_html_title,
                R.string.search_setting_file_common_subtitle,
                rawAliases = listOf(
                    "html",
                    "pagina web",
                    "collegamento",
                    "browser",
                ),
            ),
            Entry(
                SearchDestination.SettingFileText,
                R.string.search_setting_file_text_title,
                R.string.search_setting_file_common_subtitle,
                rawAliases = listOf(
                    "txt",
                    "codice sorgente",
                    "markdown",
                    "json",
                    "appunto",
                    "documento",
                ),
            ),
            Entry(
                SearchDestination.SettingFileZip,
                R.string.search_setting_file_zip_title,
                R.string.search_setting_file_common_subtitle,
                rawAliases = listOf(
                    "zip",
                    "archivio",
                    "compressi",
                    "cartella",
                    "pacchetto",
                    "compressed",
                ),
            ),

            // Granular Notification Channels & Controls
            Entry(
                SearchDestination.SettingNotifExamRegistration,
                R.string.search_setting_notif_exam_reg_title,
                R.string.search_setting_notif_common_subtitle,
                rawAliases = listOf(
                    "avviso appelli",
                    "apertura iscrizioni",
                    "prenotazione",
                    "finestra",
                    "booking alert",
                    "call open",
                ),
            ),
            Entry(
                SearchDestination.SettingNotifExamResults,
                R.string.search_setting_notif_exam_res_title,
                R.string.search_setting_notif_common_subtitle,
                rawAliases = listOf(
                    "notifica voto",
                    "pubblicazione esito",
                    "valutazione",
                    "libretto",
                    "grade alert",
                    "score",
                ),
            ),
            Entry(
                SearchDestination.SettingNotifExamCalendar,
                R.string.search_setting_notif_exam_cal_title,
                R.string.search_setting_notif_common_subtitle,
                rawAliases = listOf(
                    "promemoria esame",
                    "avviso prova",
                    "giorno scritto",
                    "test reminder",
                    "session alert",
                ),
            ),
            Entry(
                SearchDestination.SettingNotifPaymentDeadlines,
                R.string.search_setting_notif_payments_title,
                R.string.search_setting_notif_common_subtitle,
                rawAliases = listOf(
                    "promemoria tasse",
                    "rata",
                    "avviso bollettino",
                    "retta",
                    "payment reminder",
                    "tuition alert",
                ),
            ),
            Entry(
                SearchDestination.SettingNotifAppUpdates,
                R.string.search_setting_notif_updates_title,
                R.string.search_setting_notif_common_subtitle,
                rawAliases = listOf(
                    "avviso aggiornamento",
                    "nuova versione",
                    "rilascio",
                    "new release",
                    "version alert",
                ),
            ),
            Entry(
                SearchDestination.SettingNotifLectureReminders,
                R.string.search_setting_notif_lectures_title,
                R.string.search_setting_notif_common_subtitle,
                rawAliases = listOf(
                    "lecture reminders",
                    "avviso lezione",
                    "sveglia lezioni",
                    "orario aula",
                    "notifica corso",
                    "class alert",
                    "timetable alarm",
                ),
            ),
            Entry(
                SearchDestination.SettingNotifRefreshInterval,
                R.string.search_setting_notif_interval_title,
                R.string.search_setting_notif_common_subtitle,
                rawAliases = listOf(
                    "frequenza sincronizzazione",
                    "refresh interval",
                    "ogni quanto",
                    "aggiornamento sfondo",
                    "sync rate",
                    "polling",
                ),
            ),
            Entry(
                SearchDestination.SettingNotifIgnoredCourses,
                R.string.search_setting_notif_ignored_title,
                R.string.search_setting_notif_common_subtitle,
                rawAliases = listOf(
                    "silenzia corso",
                    "mute course",
                    "escludi esami",
                    "disattiva materia",
                    "nascondi avviso",
                    "block subject",
                    "hide alert",
                ),
            ),

            // Career & Profile Statistics
            Entry(
                SearchDestination.CareerWeightedAverage,
                R.string.search_career_weighted_avg_title,
                R.string.search_career_common_subtitle,
                listOf(
                    R.string.search_career_weighted_avg_alias_1,
                    R.string.search_career_weighted_avg_alias_2,
                ),
                rawAliases = listOf(
                    "calcolo cfu",
                    "punteggio",
                    "andamento",
                    "gpa",
                    "credit score",
                    "transcript",
                ),
            ),
            Entry(
                SearchDestination.CareerArithmeticAverage,
                R.string.search_career_arithmetic_avg_title,
                R.string.search_career_common_subtitle,
                listOf(R.string.search_career_arithmetic_avg_alias_1),
                rawAliases = listOf(
                    "voto semplice",
                    "senza credito",
                    "punteggio puro",
                    "simple mean",
                    "unweighted",
                    "raw gpa",
                ),
            ),
            Entry(
                SearchDestination.CareerGraduationBase,
                R.string.search_career_graduation_base_title,
                R.string.search_career_common_subtitle,
                listOf(
                    R.string.search_career_graduation_base_alias_1,
                    R.string.search_career_graduation_base_alias_2,
                ),
                rawAliases = listOf(
                    "partenza",
                    "punteggio finale",
                    "tesi",
                    "starting mark",
                    "final grade",
                    "thesis point",
                ),
            ),
            Entry(
                SearchDestination.CareerCredits,
                R.string.search_career_credits_title,
                R.string.search_career_common_subtitle,
                listOf(R.string.search_career_credits_alias_1),
                rawAliases = listOf(
                    "cfu",
                    "ects",
                    "totale punto",
                    "avanzamento",
                    "earned unit",
                    "degree progress",
                ),
            ),
            Entry(
                SearchDestination.CareerPassedExamsCount,
                R.string.search_career_passed_count_title,
                R.string.search_career_common_subtitle,
                listOf(R.string.search_career_passed_count_alias_1),
                rawAliases = listOf(
                    "prova completata",
                    "materia data",
                    "quanti",
                    "completed test",
                    "finished subject",
                    "how many",
                ),
            ),
            Entry(
                SearchDestination.CareerGradeTrend,
                R.string.search_career_grade_trend_title,
                R.string.search_career_common_subtitle,
                listOf(R.string.search_career_grade_trend_alias_1),
                rawAliases = listOf(
                    "curva",
                    "progresso",
                    "storico",
                    "progression",
                    "history",
                    "line plot",
                ),
            ),
        )
    }
}
