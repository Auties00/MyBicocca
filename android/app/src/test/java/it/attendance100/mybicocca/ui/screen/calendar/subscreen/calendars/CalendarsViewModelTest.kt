package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars

import com.google.common.truth.Truth.assertThat
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.data.repository.RepositoryTestFixtures
import it.attendance100.mybicocca.domain.model.calendar.CalendarCatalog
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarFolder
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarKind
import it.attendance100.mybicocca.domain.model.calendar.CalendarSettings
import it.attendance100.mybicocca.domain.model.calendar.FolderVisibility
import it.attendance100.mybicocca.domain.model.calendar.SystemCalendar
import it.attendance100.mybicocca.domain.model.calendar.UserCalendar
import it.attendance100.mybicocca.domain.repository.UserCalendarRepository
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.DeleteCalendarFolderUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.DeleteUserCalendarUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObserveCalendarCatalogUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.SaveCalendarFolderUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.SaveUserCalendarUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.UpdateCalendarSettingsUseCase
import it.attendance100.mybicocca.testing.MainDispatcherRule
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test
import java.io.IOException
import java.time.Instant

@OptIn(ExperimentalCoroutinesApi::class)
class CalendarsViewModelTest {

    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    private val account = RepositoryTestFixtures.account()
    private val now = Instant.parse("2026-12-04T10:00:00Z")

    private val folder = CalendarFolder(account.id, "folder-1", "Personale", 0, false, now, now, null)
    private val study = calendar("cal-study", "Studio")
    private val gym = calendar("cal-gym", "Palestra")

    private fun calendar(id: String, name: String) =
        UserCalendar(account.id, CalendarId(id), CalendarKind.LOCAL, name, null, null, null, now, now, null)

    private fun catalogOf(
        calendars: List<UserCalendar> = listOf(study, gym),
        settings: List<CalendarSettings> = listOf(
            CalendarSettings(account.id, study.id, CalendarColorKey.ORANGE),
            CalendarSettings(account.id, gym.id, CalendarColorKey.GREEN, folderId = folder.id),
        ),
        folders: List<CalendarFolder> = listOf(folder),
    ) = CalendarCatalog.resolve(account.id, calendars, settings, folders)

    private val catalog = MutableStateFlow(catalogOf())
    private val repository: UserCalendarRepository = mockk(relaxed = true)

    private fun viewModel(): CalendarsViewModel {
        val observeActiveAccount: ObserveActiveAccountUseCase = mockk()
        every { observeActiveAccount() } returns flowOf(account)
        every { repository.observeCatalog(account.id) } returns catalog
        return CalendarsViewModel(
            observeActiveAccount = observeActiveAccount,
            observeCalendarCatalog = ObserveCalendarCatalogUseCase(repository),
            updateSettings = UpdateCalendarSettingsUseCase(repository),
            saveUserCalendar = SaveUserCalendarUseCase(repository),
            deleteUserCalendar = DeleteUserCalendarUseCase(repository),
            saveCalendarFolder = SaveCalendarFolderUseCase(repository),
            deleteCalendarFolder = DeleteCalendarFolderUseCase(repository),
        )
    }

    @Test
    fun `the university calendars come first, then the folders, then the calendars in none`() = runTest {
        val vm = viewModel()
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { vm.sections.collect {} }

        val sections = vm.sections.value!!

        assertThat(sections.map { it::class }).containsExactly(
            CalendarSection.University::class,
            CalendarSection.Folder::class,
            CalendarSection.Other::class,
        ).inOrder()
        assertThat(sections[0].calendars.map { it.id }).isEqualTo(SystemCalendar.entries.map { it.id })
        assertThat(sections[1].calendars.map { it.id }).containsExactly(gym.id)
        assertThat(sections[2].calendars.map { it.id }).containsExactly(study.id)
    }

    @Test
    fun `with no calendar of their own the student still sees where theirs will go`() {
        val sections = calendarSections(catalogOf(calendars = emptyList(), settings = emptyList(), folders = emptyList()))

        assertThat(sections.last()).isEqualTo(CalendarSection.Other(emptyList()))
    }

    @Test
    fun `a folder filed with a university calendar empties that section of it`() {
        val sections = calendarSections(
            catalogOf(
                settings = listOf(
                    CalendarSettings(account.id, SystemCalendar.LIBRARY.id, folderId = folder.id),
                    CalendarSettings(account.id, gym.id, folderId = folder.id),
                ),
            ),
        )

        val university = sections.filterIsInstance<CalendarSection.University>().single()
        val filed = sections.filterIsInstance<CalendarSection.Folder>().single()
        assertThat(university.calendars.map { it.id }).doesNotContain(SystemCalendar.LIBRARY.id)
        assertThat(filed.calendars.map { it.id }).containsExactly(SystemCalendar.LIBRARY.id, gym.id)
    }

    @Test
    fun `a calendar's switch shows or hides only that calendar`() = runTest {
        val vm = viewModel()

        vm.setVisible(SystemCalendar.LIBRARY.id, visible = false)

        coVerify { repository.setVisible(account.id, listOf(SystemCalendar.LIBRARY.id), false) }
    }

    @Test
    fun `a folder partly shown is shown in full by its switch, a folder fully shown is hidden`() = runTest {
        val other = calendar("cal-other", "Corsa")
        catalog.value = catalogOf(
            calendars = listOf(study, gym, other),
            settings = listOf(
                CalendarSettings(account.id, gym.id, folderId = folder.id),
                CalendarSettings(account.id, other.id, visible = false, folderId = folder.id),
            ),
        )
        val vm = viewModel()
        assertThat(catalog.value.visibility(folder.id)).isEqualTo(FolderVisibility.SOME)

        vm.toggleFolder(folder.id)
        coVerify { repository.setVisible(account.id, listOf(gym.id, other.id), true) }

        catalog.value = catalogOf()
        vm.toggleFolder(folder.id)
        coVerify { repository.setVisible(account.id, listOf(gym.id), false) }
    }

    @Test
    fun `folding a folder away is remembered`() = runTest {
        val vm = viewModel()

        vm.setCollapsed(folder.id, collapsed = true)

        coVerify { repository.setFolderCollapsed(account.id, folder.id, true) }
    }

    @Test
    fun `a new calendar starts with a colour no calendar uses and cannot be saved without a name`() = runTest {
        val vm = viewModel()

        vm.openCalendarEditor("page-1", calendarId = null, folderId = folder.id)

        val state = vm.calendarEditor.value!!
        assertThat(state.isNew).isTrue()
        assertThat(state.draft.colorKey).isEqualTo(CalendarColorKey.AMBER)
        assertThat(state.draft.folderId).isEqualTo(folder.id)
        assertThat(state.dirty).isFalse()
        assertThat(state.canSave).isFalse()
        vm.setCalendarName("   ")
        assertThat(vm.calendarEditor.value!!.nameProblem).isEqualTo(NameProblem.Required)
        vm.setCalendarName("x".repeat(CALENDAR_NAME_MAX + 1))
        assertThat(vm.calendarEditor.value!!.nameProblem).isEqualTo(NameProblem.TooLong)
    }

    @Test
    fun `creating a calendar stores its trimmed name, colour and folder`() = runTest {
        val vm = viewModel()
        vm.openCalendarEditor("page-1", calendarId = null)
        vm.setCalendarName("  Lavoro ")
        vm.setCalendarColor(CalendarColorKey.BLUE)
        vm.setCalendarFolder(folder.id)
        var saved = false

        vm.saveCalendar(onSaved = { saved = true })

        coVerify { repository.createCalendar(account.id, "Lavoro", CalendarColorKey.BLUE, folder.id) }
        assertThat(saved).isTrue()
        assertThat(vm.calendarEditor.value!!.dirty).isFalse()
    }

    @Test
    fun `saving a calendar writes only what changed`() = runTest {
        val vm = viewModel()
        vm.openCalendarEditor("page-1", study.id)
        vm.setCalendarFolder(folder.id)

        vm.saveCalendar(onSaved = {})

        coVerify { repository.setFolder(account.id, study.id, folder.id) }
        coVerify(exactly = 0) { repository.updateCalendar(any(), any(), any(), any()) }
        coVerify(exactly = 0) { repository.setColor(any(), any(), any()) }
    }

    @Test
    fun `a university calendar keeps its name, and exams keep their colour`() = runTest {
        val vm = viewModel()

        vm.openCalendarEditor("page-1", SystemCalendar.LESSONS.id)
        assertThat(vm.calendarEditor.value!!.nameEditable).isFalse()
        assertThat(vm.calendarEditor.value!!.recolorable).isTrue()
        assertThat(vm.calendarEditor.value!!.draft.colorKey).isNull()

        vm.openCalendarEditor("page-2", SystemCalendar.EXAMS.id)
        assertThat(vm.calendarEditor.value!!.recolorable).isFalse()
    }

    @Test
    fun `going back to the editor page keeps its draft, a new page starts over`() = runTest {
        val vm = viewModel()
        vm.openCalendarEditor("page-1", study.id)
        vm.setCalendarName("Studio matto")

        vm.openCalendarEditor("page-1", study.id)
        assertThat(vm.calendarEditor.value!!.draft.name).isEqualTo("Studio matto")
        assertThat(vm.calendarEditor.value!!.dirty).isTrue()

        vm.openCalendarEditor("page-2", study.id)
        assertThat(vm.calendarEditor.value!!.draft.name).isEqualTo("Studio")
        assertThat(vm.calendarEditor.value!!.dirty).isFalse()
    }

    @Test
    fun `an editor opened on a calendar that is gone stays empty`() = runTest {
        val vm = viewModel()

        vm.openCalendarEditor("page-1", CalendarId("missing"))

        assertThat(vm.calendarEditor.value).isNull()
    }

    @Test
    fun `a failed save keeps the edits and says so`() = runTest {
        coEvery { repository.updateCalendar(any(), any(), any(), any()) } throws IOException("disk")
        val vm = viewModel()
        vm.openCalendarEditor("page-1", study.id)
        vm.setCalendarName("Studio 2")
        var saved = false

        vm.saveCalendar(onSaved = { saved = true })

        val state = vm.calendarEditor.value!!
        assertThat(saved).isFalse()
        assertThat(state.saving).isFalse()
        assertThat(state.saveError).isInstanceOf(IOException::class.java)
        assertThat(state.dirty).isTrue()
        vm.setCalendarName("Studio 3")
        assertThat(vm.calendarEditor.value!!.saveError).isNull()
    }

    @Test
    fun `a new folder is created, then the calendars checked are moved into it`() = runTest {
        coEvery { repository.createFolder(account.id, "Sport") } returns folder.copy(id = "folder-2", name = "Sport")
        val vm = viewModel()
        vm.openFolderEditor("page-1", folderId = null)
        vm.setFolderName(" Sport")
        vm.toggleMember(gym.id)
        vm.toggleMember(SystemCalendar.LIBRARY.id)

        vm.saveFolder(onSaved = {})

        coVerify { repository.createFolder(account.id, "Sport") }
        coVerify { repository.setFolder(account.id, gym.id, "folder-2") }
        coVerify { repository.setFolder(account.id, SystemCalendar.LIBRARY.id, "folder-2") }
    }

    @Test
    fun `a new folder whose calendars failed to move is not created again on retry`() = runTest {
        coEvery { repository.createFolder(account.id, "Sport") } returns folder.copy(id = "folder-2", name = "Sport")
        coEvery { repository.setFolder(account.id, gym.id, "folder-2") } throws IOException("disk") andThen Unit
        val vm = viewModel()
        vm.openFolderEditor("page-1", folderId = null)
        vm.setFolderName("Sport")
        vm.toggleMember(gym.id)

        vm.saveFolder(onSaved = {})
        val failed = vm.folderEditor.value!!
        assertThat(failed.saveError).isInstanceOf(IOException::class.java)
        assertThat(failed.folderId).isEqualTo("folder-2")
        assertThat(failed.canSave).isTrue()
        var saved = false
        vm.saveFolder(onSaved = { saved = true })

        assertThat(saved).isTrue()
        coVerify(exactly = 1) { repository.createFolder(any(), any()) }
        coVerify(exactly = 2) { repository.setFolder(account.id, gym.id, "folder-2") }
    }

    @Test
    fun `editing a folder renames it and takes out the calendars unchecked`() = runTest {
        val vm = viewModel()
        vm.openFolderEditor("page-1", folder.id)
        assertThat(vm.folderEditor.value!!.draft.members).containsExactly(gym.id)
        vm.setFolderName("Tempo libero")
        vm.toggleMember(gym.id)
        vm.toggleMember(study.id)

        vm.saveFolder(onSaved = {})

        coVerify { repository.renameFolder(account.id, folder.id, "Tempo libero") }
        coVerify { repository.setFolder(account.id, study.id, folder.id) }
        coVerify { repository.setFolder(account.id, gym.id, null) }
        coVerify(exactly = 0) { repository.createFolder(any(), any()) }
    }

    @Test
    fun `deleting reports back once done, and the confirmation counts the events`() = runTest {
        coEvery { repository.eventCount(account.id, study.id) } returns 3
        val vm = viewModel()
        var calendarDeleted = false
        var folderDeleted = false

        assertThat(vm.eventCount(study.id)).isEqualTo(3)
        vm.deleteCalendar(study.id, onDeleted = { calendarDeleted = true })
        vm.deleteFolder(folder.id, onDeleted = { folderDeleted = true })

        coVerify { repository.deleteCalendar(account.id, study.id) }
        coVerify { repository.deleteFolder(account.id, folder.id) }
        assertThat(calendarDeleted).isTrue()
        assertThat(folderDeleted).isTrue()
    }
}
