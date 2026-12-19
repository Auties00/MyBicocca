package it.attendance100.mybicocca.domain.usecase.search

import androidx.annotation.StringRes
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.search.MatchInput
import it.attendance100.mybicocca.core.search.SearchMatcher
import it.attendance100.mybicocca.core.text.LocaleCachedCatalog
import it.attendance100.mybicocca.core.text.StringResolver
import it.attendance100.mybicocca.domain.model.search.SearchAction
import it.attendance100.mybicocca.domain.model.search.SearchResult
import javax.inject.Inject

/**
 * Scores the catalog of things a user can DO against the query — the command-palette half
 * of the unified search. Titles are imperative ("Prenota un esame", "Copia codice di supporto")
 * and aliases lean on the verbs and keywords students actually type.
 */
class SearchActionsUseCase @Inject constructor(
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

    operator fun invoke(query: String): List<SearchResult.Action> =
        catalog.get(stringResolver).mapNotNull { item ->
            val score = SearchMatcher.score(query, MatchInput(item.title, item.aliases))
                ?: return@mapNotNull null
            SearchResult.Action(
                action = item.entry.action,
                titleRes = item.entry.titleRes,
                subtitleRes = item.entry.subtitleRes,
                score = score,
            )
        }

    private data class Entry(
        val action: SearchAction,
        @StringRes val titleRes: Int,
        @StringRes val subtitleRes: Int?,
        val aliasResList: List<Int>,
        /** Extra synonyms in both languages, matched whatever the app language is. */
        val rawAliases: List<String> = emptyList(),
    )

    private companion object {
        val Entries = listOf(
            Entry(
                SearchAction.BookExam,
                R.string.search_action_book_exam_title,
                R.string.search_action_book_exam_subtitle,
                listOf(
                    R.string.search_action_book_exam_alias_1,
                    R.string.search_action_book_exam_alias_2,
                    R.string.search_action_book_exam_alias_3,
                    R.string.search_action_book_exam_alias_4,
                    R.string.search_action_book_exam_alias_5,
                ),
                rawAliases = listOf(
                    "esse3",
                    "prova orale",
                    "prova scritta",
                    "enrol test",
                    "reserve test",
                    "schedule test",
                ),
            ),
            Entry(
                SearchAction.MarkPresence,
                R.string.search_action_mark_presence_title,
                R.string.search_action_mark_presence_subtitle,
                listOf(
                    R.string.search_action_mark_presence_alias_1,
                    R.string.search_action_mark_presence_alias_2,
                    R.string.search_action_mark_presence_alias_3,
                    R.string.search_action_mark_presence_alias_4,
                    R.string.search_action_mark_presence_alias_5,
                    R.string.search_action_mark_presence_alias_6,
                ),
                rawAliases = listOf(
                    "frequenza aula",
                    "appello aula",
                    "sono qui",
                    "confirm presence",
                    "roll call",
                    "present",
                ),
            ),
            Entry(
                SearchAction.ReserveLibrarySeat,
                R.string.search_action_reserve_library_seat_title,
                R.string.search_action_reserve_library_seat_subtitle,
                listOf(
                    R.string.search_action_reserve_library_seat_alias_1,
                    R.string.search_action_reserve_library_seat_alias_2,
                    R.string.search_action_reserve_library_seat_alias_3,
                    R.string.search_action_reserve_library_seat_alias_4,
                ),
                rawAliases = listOf(
                    "affluences",
                    "scrivania",
                    "riserva tavolo",
                    "reserve desk",
                    "reading spot",
                    "quiet area",
                ),
            ),
            Entry(
                SearchAction.BookAppointment,
                R.string.search_action_book_appointment_title,
                R.string.search_action_book_appointment_subtitle,
                listOf(
                    R.string.search_action_book_appointment_alias_1,
                    R.string.search_action_book_appointment_alias_2,
                    R.string.search_action_book_appointment_alias_3,
                ),
                rawAliases = listOf(
                    "fissa colloquio",
                    "ricevimento",
                    "ufficio ateneo",
                    "schedule meeting",
                    "helpdesk",
                    "desk slot",
                ),
            ),
            Entry(
                SearchAction.AddCourse,
                R.string.search_action_add_course_title,
                R.string.search_action_add_course_subtitle,
                listOf(
                    R.string.search_action_add_course_alias_1,
                    R.string.search_action_add_course_alias_2,
                    R.string.search_action_add_course_alias_3,
                    R.string.search_action_add_course_alias_4,
                    R.string.search_action_add_course_alias_5,
                ),
                rawAliases = listOf(
                    "trova materia",
                    "segui insegnamento",
                    "catalogo didattico",
                    "join class",
                    "find subject",
                    "browse catalog",
                ),
            ),
            Entry(
                SearchAction.PayTaxes,
                R.string.search_action_pay_taxes_title,
                R.string.search_action_pay_taxes_subtitle,
                listOf(
                    R.string.search_action_pay_taxes_alias_1,
                    R.string.search_action_pay_taxes_alias_2,
                    R.string.search_action_pay_taxes_alias_3,
                    R.string.search_action_pay_taxes_alias_4,
                    R.string.search_action_pay_taxes_alias_5,
                ),
                rawAliases = listOf(
                    "retta",
                    "mav",
                    "fattura",
                    "tuition",
                    "invoice",
                    "bill",
                ),
            ),
            Entry(
                SearchAction.CompileQuestionnaire,
                R.string.search_action_compile_questionnaire_title,
                R.string.search_action_compile_questionnaire_subtitle,
                listOf(
                    R.string.search_action_compile_questionnaire_alias_1,
                    R.string.search_action_compile_questionnaire_alias_2,
                    R.string.search_action_compile_questionnaire_alias_3,
                ),
                rawAliases = listOf(
                    "sondaggio",
                    "opinione",
                    "giudizio docente",
                    "survey",
                    "feedback form",
                    "rate teacher",
                ),
            ),
            Entry(
                SearchAction.EditStudyPlan,
                R.string.search_action_edit_study_plan_title,
                R.string.search_action_edit_study_plan_subtitle,
                listOf(
                    R.string.search_action_edit_study_plan_alias_1,
                    R.string.search_action_edit_study_plan_alias_2,
                    R.string.search_action_edit_study_plan_alias_3,
                    R.string.search_action_edit_study_plan_alias_4,
                ),
                rawAliases = listOf(
                    "percorso formativo",
                    "materia opzionale",
                    "cambia indirizzo",
                    "pick elective",
                    "update curriculum",
                    "degree path",
                ),
            ),
            Entry(
                SearchAction.HypotheticalAverage,
                R.string.search_action_hypothetical_average_title,
                R.string.search_action_hypothetical_average_subtitle,
                listOf(
                    R.string.search_action_hypothetical_average_alias_1,
                    R.string.search_action_hypothetical_average_alias_2,
                    R.string.search_action_hypothetical_average_alias_3,
                    R.string.search_action_hypothetical_average_alias_4,
                    R.string.search_action_hypothetical_average_alias_5,
                    R.string.search_action_hypothetical_average_alias_6,
                ),
                rawAliases = listOf(
                    "simulatore",
                    "previsione punteggio",
                    "stima risultato",
                    "gpa estimator",
                    "predict score",
                    "target mark",
                ),
            ),
            Entry(
                SearchAction.ChangeTheme,
                R.string.search_action_change_theme_title,
                R.string.search_action_change_theme_subtitle,
                listOf(
                    R.string.search_action_change_theme_alias_1,
                    R.string.search_action_change_theme_alias_2,
                    R.string.search_action_change_theme_alias_3,
                    R.string.search_action_change_theme_alias_4,
                    R.string.search_action_change_theme_alias_5,
                ),
                rawAliases = listOf(
                    "aspetto",
                    "sfondo",
                    "palette",
                    "appearance",
                    "display style",
                    "tint",
                ),
            ),
            Entry(
                SearchAction.AddAccount,
                R.string.search_action_add_account_title,
                R.string.search_action_add_account_subtitle,
                listOf(
                    R.string.search_action_add_account_alias_1,
                    R.string.search_action_add_account_alias_2,
                    R.string.search_action_add_account_alias_3,
                    R.string.search_action_add_account_alias_4,
                ),
                rawAliases = listOf(
                    "collega profilo",
                    "altra carriera",
                    "utente extra",
                    "sign in",
                    "link profile",
                    "extra user",
                ),
            ),
            Entry(
                SearchAction.CopyMatricola,
                R.string.search_action_copy_matricola_title,
                R.string.search_action_copy_matricola_subtitle,
                listOf(
                    R.string.search_action_copy_matricola_alias_1,
                    R.string.search_action_copy_matricola_alias_2,
                    R.string.search_action_copy_matricola_alias_3,
                ),
                rawAliases = listOf(
                    "identificativo",
                    "codice tessera",
                    "codice personale",
                    "badge code",
                    "campus code",
                    "uni code",
                ),
            ),
            Entry(
                SearchAction.CopyInstitutionalEmail,
                R.string.search_action_copy_email_title,
                R.string.search_action_copy_email_subtitle,
                listOf(
                    R.string.search_action_copy_email_alias_1,
                    R.string.search_action_copy_email_alias_2,
                    R.string.search_action_copy_email_alias_3,
                ),
                rawAliases = listOf(
                    "casella unimib",
                    "recapito",
                    "student inbox",
                    "webmail",
                    "outlook",
                ),
            ),
            Entry(
                SearchAction.CopyFiscalCode,
                R.string.search_action_copy_fiscal_code_title,
                R.string.search_action_copy_fiscal_code_subtitle,
                listOf(
                    R.string.search_action_copy_fiscal_code_alias_1,
                    R.string.search_action_copy_fiscal_code_alias_2,
                ),
                rawAliases = listOf(
                    "tessera sanitaria",
                    "anagrafica",
                    "dato personale",
                    "national id",
                ),
            ),
            Entry(
                SearchAction.CheckAppUpdates,
                R.string.search_action_check_updates_title,
                R.string.search_action_check_updates_subtitle,
                listOf(
                    R.string.search_action_check_updates_alias_1,
                    R.string.search_action_check_updates_alias_2,
                    R.string.search_action_check_updates_alias_3,
                ),
                rawAliases = listOf(
                    "scarica apk",
                    "ultima release",
                    "cerca patch",
                    "upgrade",
                    "latest build",
                    "download release",
                ),
            ),
            Entry(
                SearchAction.ExportCalendar,
                R.string.search_action_export_calendar_title,
                R.string.search_action_export_calendar_subtitle,
                listOf(
                    R.string.search_action_export_calendar_alias_1,
                    R.string.search_action_export_calendar_alias_2,
                    R.string.search_action_export_calendar_alias_3,
                ),
                rawAliases = listOf(
                    "scarica orario",
                    "salva agenda",
                    "icloud",
                    "download schedule",
                    "ical",
                    "save timetable",
                ),
            ),
            Entry(
                SearchAction.ImportCalendar,
                R.string.search_action_import_calendar_title,
                R.string.search_action_import_calendar_subtitle,
                listOf(
                    R.string.search_action_import_calendar_alias_1,
                    R.string.search_action_import_calendar_alias_2,
                ),
                rawAliases = listOf(
                    "orario amico",
                    "incolla url",
                    "unisci agenda",
                    "friend schedule",
                    "paste url",
                    "merge timetable",
                ),
            ),
            Entry(
                SearchAction.FollowProgramme,
                R.string.search_action_follow_programme_title,
                R.string.search_action_follow_programme_subtitle,
                listOf(
                    R.string.search_action_follow_programme_alias_1,
                    R.string.search_action_follow_programme_alias_2,
                ),
                rawAliases = listOf(
                    "facolta",
                    "lezione esterna",
                    "laurea",
                    "track major",
                    "external schedule",
                    "watch curriculum",
                ),
            ),
            Entry(
                SearchAction.OrderCanteen,
                R.string.search_action_order_canteen_title,
                R.string.search_action_order_canteen_subtitle,
                listOf(
                    R.string.search_action_order_canteen_alias_1,
                    R.string.search_action_order_canteen_alias_2,
                    R.string.search_action_order_canteen_alias_3,
                ),
                rawAliases = listOf(
                    "pranzo",
                    "cena",
                    "ristocloud",
                    "lunch",
                    "dinner",
                    "food",
                ),
            ),
            Entry(
                SearchAction.EmulateNfcKeyFob,
                R.string.search_action_emulate_nfc_title,
                R.string.search_action_emulate_nfc_subtitle,
                listOf(
                    R.string.search_action_emulate_nfc_alias_1,
                    R.string.search_action_emulate_nfc_alias_2,
                    R.string.search_action_emulate_nfc_alias_3,
                    R.string.search_action_emulate_nfc_alias_4,
                ),
                rawAliases = listOf(
                    "coffeecapp",
                    "distributore",
                    "caffe",
                    "tap phone",
                    "contactless",
                    "dispenser",
                ),
            ),
            Entry(
                SearchAction.ScanDispenserQr,
                R.string.search_action_scan_dispenser_qr_title,
                R.string.search_action_scan_dispenser_qr_subtitle,
                listOf(
                    R.string.search_action_scan_dispenser_qr_alias_1,
                    R.string.search_action_scan_dispenser_qr_alias_2,
                    R.string.search_action_scan_dispenser_qr_alias_3,
                ),
                rawAliases = listOf(
                    "coffeecapp",
                    "inquadra tag",
                    "fotocamera",
                    "pair vending",
                    "camera",
                    "connect",
                ),
            ),
            Entry(
                SearchAction.TopUpCoffeecApp,
                R.string.search_action_topup_coffeecapp_title,
                R.string.search_action_topup_coffeecapp_subtitle,
                listOf(
                    R.string.search_action_topup_coffeecapp_alias_1,
                    R.string.search_action_topup_coffeecapp_alias_2,
                    R.string.search_action_topup_coffeecapp_alias_3,
                ),
                rawAliases = listOf(
                    "credito",
                    "borsellino",
                    "versa denaro",
                    "add credit",
                    "deposit",
                    "fund",
                ),
            ),
            Entry(
                SearchAction.LinkCoffeecAppTag,
                R.string.search_action_link_coffeecapp_tag_title,
                R.string.search_action_link_coffeecapp_tag_subtitle,
                listOf(
                    R.string.search_action_link_coffeecapp_tag_alias_1,
                    R.string.search_action_link_coffeecapp_tag_alias_2,
                ),
                rawAliases = listOf(
                    "abbina nfc",
                    "registra tessera",
                    "sensore",
                    "pair nfc",
                    "attach nfc",
                    "physical badge",
                ),
            ),
            Entry(
                SearchAction.CoffeecAppCards,
                R.string.search_action_coffeecapp_cards_title,
                R.string.search_action_coffeecapp_cards_subtitle,
                listOf(
                    R.string.search_action_coffeecapp_cards_alias_1,
                    R.string.search_action_coffeecapp_cards_alias_2,
                ),
                rawAliases = listOf(
                    "bancomat",
                    "postepay",
                    "portafoglio",
                    "debit",
                    "visa",
                    "billing",
                ),
            ),
            Entry(
                SearchAction.MensaAllergens,
                R.string.search_action_mensa_allergens_title,
                R.string.search_action_mensa_allergens_subtitle,
                listOf(
                    R.string.search_action_mensa_allergens_alias_1,
                    R.string.search_action_mensa_allergens_alias_2,
                    R.string.search_action_mensa_allergens_alias_3,
                ),
                rawAliases = listOf(
                    "lattosio",
                    "celiachia",
                    "dieta",
                    "lactose",
                    "dairy",
                    "dietary",
                ),
            ),
            Entry(
                SearchAction.MensaFavourites,
                R.string.search_action_mensa_favourites_title,
                R.string.search_action_mensa_favourites_subtitle,
                listOf(
                    R.string.search_action_mensa_favourites_alias_1,
                    R.string.search_action_mensa_favourites_alias_2,
                ),
                rawAliases = listOf(
                    "menu salvato",
                    "cibo amato",
                    "avviso pranzo",
                    "saved food",
                    "starred meal",
                    "menu alert",
                ),
            ),
            Entry(
                SearchAction.MensaActiveOrders,
                R.string.search_action_mensa_orders_title,
                R.string.search_action_mensa_orders_subtitle,
                listOf(
                    R.string.search_action_mensa_orders_alias_1,
                    R.string.search_action_mensa_orders_alias_2,
                    R.string.search_action_mensa_orders_alias_3,
                ),
                rawAliases = listOf(
                    "asporto",
                    "scontrino",
                    "pasto pronto",
                    "takeaway",
                    "receipt",
                    "food queue",
                ),
            ),
            Entry(
                SearchAction.VerifyLibraryPresence,
                R.string.search_action_verify_library_title,
                R.string.search_action_verify_library_subtitle,
                listOf(
                    R.string.search_action_verify_library_alias_1,
                    R.string.search_action_verify_library_alias_2,
                    R.string.search_action_verify_library_alias_3,
                ),
                rawAliases = listOf(
                    "affluences",
                    "scansiona tavolo",
                    "sala studio",
                    "scan desk",
                    "confirm spot",
                    "study room",
                ),
            ),
            Entry(
                SearchAction.QuickAttendanceCheckIn,
                R.string.search_action_quick_attendance_title,
                R.string.search_action_quick_attendance_subtitle,
                listOf(
                    R.string.search_action_quick_attendance_alias_1,
                    R.string.search_action_quick_attendance_alias_2,
                    R.string.search_action_quick_attendance_alias_3,
                ),
                rawAliases = listOf(
                    "timbra",
                    "frequenza rapida",
                    "scansiona aula",
                    "scan class",
                    "quick clock",
                    "record lecture",
                ),
            ),
            Entry(
                SearchAction.CalendarViewDay,
                R.string.search_action_calendar_day_title,
                R.string.search_action_calendar_day_subtitle,
                listOf(
                    R.string.search_action_calendar_day_alias_1,
                    R.string.search_action_calendar_day_alias_2,
                ),
                rawAliases = listOf(
                    "giornaliero",
                    "agenda",
                    "singola giornata",
                    "daily",
                    "hourly",
                    "today schedule",
                ),
            ),
            Entry(
                SearchAction.CalendarViewWeek,
                R.string.search_action_calendar_week_title,
                R.string.search_action_calendar_week_subtitle,
                listOf(
                    R.string.search_action_calendar_week_alias_1,
                    R.string.search_action_calendar_week_alias_2,
                ),
                rawAliases = listOf(
                    "settimanale",
                    "agenda intera",
                    "orario intero",
                    "weekly",
                    "seven day",
                    "planner",
                ),
            ),
            Entry(
                SearchAction.CalendarViewMonth,
                R.string.search_action_calendar_month_title,
                R.string.search_action_calendar_month_subtitle,
                listOf(
                    R.string.search_action_calendar_month_alias_1,
                    R.string.search_action_calendar_month_alias_2,
                ),
                rawAliases = listOf(
                    "mensile",
                    "griglia",
                    "panoramica",
                    "monthly",
                    "agenda",
                ),
            ),
            Entry(
                SearchAction.CalendarJumpToday,
                R.string.search_action_calendar_today_title,
                R.string.search_action_calendar_today_subtitle,
                listOf(
                    R.string.search_action_calendar_today_alias_1,
                    R.string.search_action_calendar_today_alias_2,
                ),
                rawAliases = listOf(
                    "giorno corrente",
                    "data odierna",
                    "torna adesso",
                    "current date",
                    "present day",
                    "back now",
                ),
            ),
            Entry(
                SearchAction.ScanCalendarQr,
                R.string.search_action_scan_calendar_qr_title,
                R.string.search_action_scan_calendar_qr_subtitle,
                listOf(
                    R.string.search_action_scan_calendar_qr_alias_1,
                    R.string.search_action_scan_calendar_qr_alias_2,
                ),
                rawAliases = listOf(
                    "inquadra orario",
                    "importa amico",
                    "fotocamera orario",
                    "import schedule",
                    "friend timetable",
                    "camera schedule",
                ),
            ),
            Entry(
                SearchAction.ShareCalendar,
                R.string.search_action_share_calendar_title,
                R.string.search_action_share_calendar_subtitle,
                listOf(
                    R.string.search_action_share_calendar_alias_1,
                    R.string.search_action_share_calendar_alias_2,
                ),
                rawAliases = listOf(
                    "invia agenda",
                    "genera link",
                    "copia qr",
                    "send timetable",
                    "export qr",
                    "copy link",
                ),
            ),
            Entry(
                SearchAction.LockAppNow,
                R.string.search_action_lock_app_now_title,
                R.string.search_action_lock_app_now_subtitle,
                listOf(
                    R.string.search_action_lock_app_now_alias_1,
                    R.string.search_action_lock_app_now_alias_2,
                ),
                rawAliases = listOf(
                    "proteggi",
                    "sicurezza",
                    "chiudi subito",
                    "secure",
                    "biometric",
                    "protect",
                ),
            ),
            Entry(
                SearchAction.ToggleDarkMode,
                R.string.search_action_toggle_dark_mode_title,
                R.string.search_action_toggle_dark_mode_subtitle,
                listOf(
                    R.string.search_action_toggle_dark_mode_alias_1,
                    R.string.search_action_toggle_dark_mode_alias_2,
                    R.string.search_action_toggle_dark_mode_alias_3,
                ),
                rawAliases = listOf(
                    "chiaro",
                    "nero",
                    "amoled",
                    "oled",
                ),
            ),
            Entry(
                SearchAction.PdfDarkMode,
                R.string.search_action_pdf_dark_mode_title,
                R.string.search_action_pdf_dark_mode_subtitle,
                listOf(
                    R.string.search_action_pdf_dark_mode_alias_1,
                    R.string.search_action_pdf_dark_mode_alias_2,
                ),
                rawAliases = listOf(
                    "inverti colore",
                    "lettura notturna",
                    "sfondo nero",
                    "invert color",
                    "night reading",
                    "black background",
                ),
            ),
            Entry(
                SearchAction.PdfScrollDirection,
                R.string.search_action_pdf_scroll_title,
                R.string.search_action_pdf_scroll_subtitle,
                listOf(
                    R.string.search_action_pdf_scroll_alias_1,
                    R.string.search_action_pdf_scroll_alias_2,
                ),
                rawAliases = listOf(
                    "sfoglia pagina",
                    "direzione lettura",
                    "scorri lato",
                    "swipe page",
                    "flip direction",
                    "reading layout",
                ),
            ),
        )
    }
}
