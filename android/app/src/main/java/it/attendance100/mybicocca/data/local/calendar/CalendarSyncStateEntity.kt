package it.attendance100.mybicocca.data.local.calendar

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index

/**
 * Freshness stamp of one calendar sync unit, keyed by (folder scope, source, period). A row exists
 * only after the unit's first successful sync, so its absence doubles as the "month never
 * hydrated" signal.
 *
 * @property scope The folder's scope key: `career:<stuId>`, `folder:<uuid>` or `account`.
 * @property source Code of the synced feed, matching the domain source codes.
 * @property yearMonth Sync scope: an ISO year-month ("2026-06") for month-scoped sources
 *   (lessons), or the "*" marker for sources that refresh their whole data set at once
 *   (bookings, exam dates, appointments, library seats).
 * @property lastRefreshedAtMs Epoch milliseconds of the last successful sync, compared
 *   against the per-source TTL to decide staleness.
 */
@Entity(
    tableName = "calendar_sync_state",
    primaryKeys = ["scope", "source", "year_month"],
    indices = [Index("account_id")],
)
data class CalendarSyncStateEntity(
    @ColumnInfo(name = "account_id") val accountId: String,
    val scope: String,
    val source: String,
    @ColumnInfo(name = "year_month") val yearMonth: String,
    @ColumnInfo(name = "last_refreshed_at_ms") val lastRefreshedAtMs: Long,
)
