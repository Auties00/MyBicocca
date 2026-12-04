package it.attendance100.mybicocca.data.calendar.bundle

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarKind
import it.attendance100.mybicocca.domain.model.calendar.CalendarSettings
import it.attendance100.mybicocca.testing.Fixtures
import org.junit.Test
import java.time.Instant

class BundleImportPlannerTest {

    private val account = AccountId("account")
    private val now = Instant.parse("2026-12-04T12:00:00Z")
    private var ids = 0
    private val planner = BundleImportPlanner { "new-${++ids}" }

    private fun bundle(case: String) =
        (CalendarBundleCodec.decode(Fixtures.bytes("calendar/bundle/$case.mybicocca.json")) as BundleDecodeResult.Decoded).bundle

    private fun AccountCalendars.with(plan: BundleImport) = AccountCalendars(
        folders = folders.filterNot { f -> plan.folders.any { it.id == f.id } } + plan.folders,
        calendars = calendars.filterNot { c -> plan.calendars.any { it.id == c.id } } + plan.calendars,
        settings = settings.filterNot { s -> plan.settings.any { it.calendarId == s.calendarId } } + plan.settings,
        events = events.filterNot { e -> plan.events.any { it.id == e.id } } + plan.events,
    )

    @Test
    fun `a backup restores into an empty account, deletes included`() {
        val backup = bundle("v1-backup")
        val plan = planner.restore(account, backup, AccountCalendars(), applySystemSettings = true)
        assertThat(plan.calendars.map { it.id.value }).isEqualTo(backup.calendars.map { it.id })
        assertThat(plan.calendars.single { it.name == "Tirocinio" }.deletedAt).isNotNull()
        assertThat(plan.events).hasSize(backup.events.size)
        assertThat(plan.settings.map { it.calendarId.value }).contains("system:library")
        assertThat(plan.skipped).isEqualTo(0)
    }

    @Test
    fun `restoring the same backup twice writes nothing the second time`() {
        val backup = bundle("v1-backup")
        val first = planner.restore(account, backup, AccountCalendars(), applySystemSettings = true)
        val second = planner.restore(account, backup, AccountCalendars().with(first), applySystemSettings = true)
        assertThat(second.folders + second.calendars + second.settings + second.events).isEmpty()
    }

    @Test
    fun `a stored record changed later than the backup is kept`() {
        val backup = bundle("v1-backup")
        val stored = AccountCalendars().with(planner.restore(account, backup, AccountCalendars(), applySystemSettings = true))
        val edited = stored.copy(
            calendars = stored.calendars.map { if (it.name == "Studio") it.copy(name = "Studio nuovo", updatedAt = now) else it },
        )
        val plan = planner.restore(account, backup, edited, applySystemSettings = true)
        assertThat(plan.calendars).isEmpty()
    }

    @Test
    fun `university settings are left alone when the student says so`() {
        val plan = planner.restore(account, bundle("v1-backup"), AccountCalendars(), applySystemSettings = false)
        assertThat(plan.settings.none { it.calendarId.isSystem }).isTrue()
        assertThat(plan.skipped).isEqualTo(3)
    }

    @Test
    fun `a shared file is copied with fresh ids, reusing a folder and renaming a clashing calendar`() {
        val share = bundle("v1-share")
        val mine = AccountCalendars().with(planner.restore(account, bundle("v1-backup"), AccountCalendars(), applySystemSettings = true))
        val plan = planner.copy(account, share, mine, fileName = "palestra.mybicocca.json", now = now)

        val calendar = plan.calendars.single()
        assertThat(calendar.id.value).startsWith("new-")
        assertThat(calendar.name).isEqualTo("Palestra (2)")
        assertThat(calendar.kind).isEqualTo(CalendarKind.IMPORTED)
        assertThat(calendar.origin?.copiedFrom).isEqualTo("6e5d4c3b-2a1f-4e0d-9c8b-7a6f5e4d3c2b")
        assertThat(calendar.origin?.importedAt).isEqualTo(now)

        val folder = plan.folders.single()
        assertThat(folder.name).isEqualTo("Sport")
        assertThat(plan.settings.single().folderId).isEqualTo(folder.id)
        assertThat(plan.settings.single().calendarId).isEqualTo(calendar.id)

        val event = plan.events.single()
        assertThat(event.id).startsWith("new-")
        assertThat(event.calendarId).isEqualTo(calendar.id)
        assertThat(event.uid).isEqualTo("d4c3b2a1-f0e9-4d8c-b7a6-f5e4d3c2b1a0@mybicocca")
    }

    @Test
    fun `a copied backup reuses same-named folders and drops deletes and university settings`() {
        val backup = bundle("v1-backup")
        val mine = AccountCalendars().with(planner.restore(account, backup, AccountCalendars(), applySystemSettings = true))
        val plan = planner.copy(account, backup, mine, fileName = null, now = now)
        assertThat(plan.folders).isEmpty()
        assertThat(plan.calendars.map { it.name }).containsExactly("Studio (2)", "Palestra (2)", "Associazione Studenti (2)")
        assertThat(plan.settings.none { it.calendarId.isSystem }).isTrue()
        assertThat(plan.settings.map { it.folderId }.toSet()).containsExactly("5b0f7c1e-3d2a-4e8b-9f61-2a7c4d9e0b13", null)
        val copiedIds = plan.events.map { it.id }.toSet()
        val moved = plan.events.single { it.isOverride }
        assertThat(moved.seriesId).isIn(copiedIds)
        assertThat(plan.events.none { it.calendarId == CalendarId("2b1a0f9e-8d7c-4b6a-9f5e-4d3c2b1a0f9e") }).isTrue()
    }

    @Test
    fun `every copied calendar is visible, in a colour of its own, after the student's calendars`() {
        val share = bundle("v1-share").copy(settings = emptyList())
        val stored = AccountCalendars(
            settings = listOf(
                CalendarSettings(account, CalendarId("system:lesson"), CalendarColorKey.ORANGE, visible = false, folderId = null, sortOrder = 9, updatedAt = now),
                CalendarSettings(account, CalendarId("mine"), null, visible = true, folderId = null, sortOrder = 2, updatedAt = now),
            ),
        )
        val plan = planner.copy(account, share, stored, fileName = null, now = now)
        val colors = listOf(CalendarColorKey.AMBER, CalendarColorKey.YELLOW, CalendarColorKey.LIME)
        assertThat(plan.settings.map { Triple(it.colorKey, it.visible, it.sortOrder) })
            .isEqualTo(plan.calendars.indices.map { Triple(colors[it], true, 3 + it) })
    }

    @Test
    fun `a changed occurrence whose series stayed behind is not copied`() {
        val backup = bundle("v1-backup")
        val moved = backup.events.first { it.recurrenceDate != null }
        val plan = planner.copy(account, backup.copy(events = listOf(moved)), AccountCalendars(), fileName = null, now = now)
        assertThat(plan.events).isEmpty()
        assertThat(plan.skipped).isAtLeast(1)
    }

    @Test
    fun `a calendar under a system id is never restored`() {
        val backup = bundle("v1-backup")
        val forged = backup.calendars.first().copy(id = "system:future")
        val event = backup.events.first().copy(calendarId = "system:future")
        val plan = planner.restore(
            account,
            backup.copy(calendars = listOf(forged), events = listOf(event), settings = emptyList()),
            AccountCalendars(),
            applySystemSettings = true,
        )
        assertThat(plan.calendars).isEmpty()
        assertThat(plan.events).isEmpty()
    }
}
