package it.attendance100.mybicocca.data.notification

import it.attendance100.mybicocca.core.notification.NotificationRoute

/** Stable values kept in Room so an inbox row can reopen its original destination. */
internal object NotificationHistoryRoutes {
    fun keyOf(route: NotificationRoute): String = when (route) {
        NotificationRoute.UpdatePage -> "update_page"
        NotificationRoute.InstallApk -> "install_apk"
        NotificationRoute.Mensa -> "mensa"
        NotificationRoute.ExamResults -> "exam_results"
        NotificationRoute.ExamRegistration -> "exam_registration"
        NotificationRoute.Calendar -> "calendar"
        NotificationRoute.Taxes -> "taxes"
    }

    fun routeFor(key: String?): NotificationRoute? = when (key) {
        "update_page" -> NotificationRoute.UpdatePage
        "install_apk" -> NotificationRoute.InstallApk
        "mensa" -> NotificationRoute.Mensa
        "exam_results" -> NotificationRoute.ExamResults
        "exam_registration" -> NotificationRoute.ExamRegistration
        "calendar" -> NotificationRoute.Calendar
        "taxes" -> NotificationRoute.Taxes
        else -> null
    }
}
