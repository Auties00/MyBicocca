package it.attendance100.mybicocca.domain.model.search

/**
 * Lightweight domain view of a persisted notification history row for unified search,
 * keeping `:domain` and `:feature:search` decoupled from Room entities in `:core:database`.
 */
data class SearchNotificationItem(
    val historyId: Long,
    val channelId: String,
    val title: String,
    val text: String?,
    val bigText: String?,
    val routeKey: String?,
    val createdAtMs: Long,
    val readAtMs: Long?,
) {
    val isUnread: Boolean get() = readAtMs == null
}
