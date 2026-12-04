package it.attendance100.mybicocca.domain.model.calendar

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.account.AccountId
import org.junit.Test
import java.time.Instant

class CalendarCatalogTest {

    private val account = AccountId("account")

    private fun calendar(id: String, kind: CalendarKind = CalendarKind.LOCAL, deleted: Boolean = false) = UserCalendar(
        accountId = account,
        id = CalendarId(id),
        kind = kind,
        name = id,
        description = null,
        ownerId = null,
        origin = null,
        createdAt = Instant.EPOCH,
        updatedAt = Instant.EPOCH,
        deletedAt = if (deleted) Instant.EPOCH else null,
    )

    private fun folder(id: String, deleted: Boolean = false) = CalendarFolder(
        accountId = account,
        id = id,
        name = id,
        sortOrder = 0,
        collapsed = false,
        createdAt = Instant.EPOCH,
        updatedAt = Instant.EPOCH,
        deletedAt = if (deleted) Instant.EPOCH else null,
    )

    private fun settings(id: CalendarId, visible: Boolean = true, folderId: String? = null, color: CalendarColorKey? = null) =
        CalendarSettings(account, id, colorKey = color, visible = visible, folderId = folderId)

    @Test
    fun `system calendars come first in their order, with defaults when nothing is stored`() {
        val catalog = CalendarCatalog.resolve(account, listOf(calendar("studio")), emptyList(), emptyList())
        assertThat(catalog.calendars.map { it.id.value }).containsExactly(
            "system:lesson", "system:exam", "system:deadline", "system:appointment", "system:library", "studio",
        ).inOrder()
        assertThat(catalog.anyHidden).isFalse()
        assertThat(catalog.unfiledSystem).hasSize(5)
        assertThat(catalog.unfiledUser.map { it.id.value }).containsExactly("studio")
    }

    @Test
    fun `exams keep their colour, other calendars take the chosen one`() {
        val catalog = CalendarCatalog.resolve(
            account,
            listOf(calendar("studio")),
            listOf(
                settings(SystemCalendar.EXAMS.id, color = CalendarColorKey.TEAL),
                settings(SystemCalendar.LIBRARY.id, color = CalendarColorKey.TEAL),
                settings(CalendarId("studio"), color = CalendarColorKey.PINK),
            ),
            emptyList(),
        )
        assertThat(catalog[SystemCalendar.EXAMS.id]?.colorKey).isNull()
        assertThat(catalog[SystemCalendar.LIBRARY.id]?.colorKey).isEqualTo(CalendarColorKey.TEAL)
        assertThat(catalog[CalendarId("studio")]?.colorKey).isEqualTo(CalendarColorKey.PINK)
    }

    @Test
    fun `a folder is all, some or none visible, and a deleted folder ungroups its calendars`() {
        val catalog = CalendarCatalog.resolve(
            account,
            listOf(calendar("a"), calendar("b"), calendar("c"), calendar("gone", deleted = true)),
            listOf(
                settings(CalendarId("a"), folderId = "f"),
                settings(CalendarId("b"), visible = false, folderId = "f"),
                settings(CalendarId("c"), visible = false, folderId = "old"),
            ),
            listOf(folder("f"), folder("old", deleted = true)),
        )
        assertThat(catalog.folders.map { it.id }).containsExactly("f")
        assertThat(catalog.visibility("f")).isEqualTo(FolderVisibility.SOME)
        assertThat(catalog.calendarsIn("f").map { it.id.value }).containsExactly("a", "b")
        assertThat(catalog.unfiledUser.map { it.id.value }).containsExactly("c")
        assertThat(catalog.hiddenIds.map { it.value }).containsExactly("b", "c")
        assertThat(catalog.isVisible(CalendarId("gone"))).isTrue()
        assertThat(catalog[CalendarId("gone")]).isNull()
    }

    @Test
    fun `a calendar of a kind this build does not know is read-only`() {
        val catalog = CalendarCatalog.resolve(
            account,
            listOf(calendar("mine"), calendar("group", kind = CalendarKind("STUDY_GROUP_V2"))),
            emptyList(),
            emptyList(),
        )
        assertThat(catalog.writable.map { it.id.value }).containsExactly("mine")
        assertThat(catalog[CalendarId("group")]?.isEditable).isFalse()
        assertThat(catalog[SystemCalendar.LESSONS.id]?.isEditable).isFalse()
    }
}
