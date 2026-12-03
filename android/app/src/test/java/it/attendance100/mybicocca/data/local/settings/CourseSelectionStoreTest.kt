package it.attendance100.mybicocca.data.local.settings

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStoreFile
import androidx.test.core.app.ApplicationProvider
import app.cash.turbine.test
import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.data.local.settings.CourseSelectionStore.StoredEdition
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.courseselection.AddedCourse
import it.attendance100.mybicocca.domain.model.courseselection.CourseEdition
import it.attendance100.mybicocca.domain.model.courseselection.CourseEditionKey
import it.attendance100.mybicocca.domain.model.courseselection.CoursePartition
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelection
import it.attendance100.mybicocca.domain.model.courseselection.SelectedCourse
import it.attendance100.mybicocca.domain.model.courseselection.SplitChoice
import it.attendance100.mybicocca.domain.model.courseselection.TeachingUnit
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.time.LocalDate

/** The saved selection per account and career, and the cached editions. */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33])
class CourseSelectionStoreTest {

    private val testScope = TestScope(UnconfinedTestDispatcher())
    private lateinit var dataStoreFile: File
    private lateinit var dataStore: DataStore<Preferences>
    private lateinit var store: CourseSelectionStore

    private val account = AccountId("acc-1")
    private val otherAccount = AccountId("acc-2")
    private val career = CareerId(7L)
    private val otherCareer = CareerId(8L)

    private val selection = CourseSelection(
        listOf(
            SelectedCourse("E3101Q130", SplitChoice(stream = "T1", exerciseGroup = "T1GEA", labGroup = "T1GLB")),
            SelectedCourse("E3101Q128"),
        ),
    )

    private val edition = StoredEdition(
        edition = CourseEdition(
            academicYear = 2025,
            partitions = listOf(
                CoursePartition(
                    code = "T1",
                    description = "T1 FRONTALE TURNO 1",
                    factorCode = "CLA",
                    periodCode = "S2",
                    activityLogId = 32529L,
                    areaId = 498586L,
                    units = listOf(TeachingUnit("E3101Q130", "E3101Q130M", master = true, programmeCode = "E3101Q")),
                    programmeCode = "E3101Q",
                    start = LocalDate.of(2026, 2, 23),
                    end = LocalDate.of(2026, 6, 6),
                ),
            ),
        ),
        ownPartitionCodes = listOf("T1"),
        fetchedAtMs = 1_000L,
    )

    @Before
    fun setUp() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        dataStoreFile = context.preferencesDataStoreFile("test_course_selection_${System.nanoTime()}")
        dataStore = PreferenceDataStoreFactory.create(scope = testScope, produceFile = { dataStoreFile })
        store = CourseSelectionStore(dataStore)
    }

    @After
    fun tearDown() {
        dataStoreFile.delete()
    }

    @Test
    fun `an account that never saved has no selection`() = testScope.runTest {
        assertThat(store.selection(account, career)).isNull()
    }

    @Test
    fun `a selection round-trips with its splits, per account and career`() = testScope.runTest {
        store.saveSelection(account, career, selection)

        assertThat(store.selection(account, career)).isEqualTo(selection)
        assertThat(store.selection(account, otherCareer)).isNull()
        assertThat(store.selection(otherAccount, career)).isNull()
    }

    @Test
    fun `a course added from another programme round-trips with what it is`() = testScope.runTest {
        val added = AddedCourse("E4104B012", "BASI DI DATI", 2026, "E4104B", "STATISTICA E GESTIONE DELLE INFORMAZIONI")
        val withAdded = CourseSelection(
            selection.courses + SelectedCourse("E4104B012", SplitChoice(stream = "T2"), added) +
                SelectedCourse("X1", added = AddedCourse("X1", "SENZA CORSO DI LAUREA", 2025)),
        )
        store.saveSelection(account, career, withAdded)

        assertThat(store.selection(account, career)).isEqualTo(withAdded)
    }

    @Test
    fun `a selection saved before courses could be added still reads`() = testScope.runTest {
        dataStore.edit { prefs ->
            prefs[stringPreferencesKey("selection:acc-1:7")] =
                """{"courses":[{"adCod":"E3101Q130","stream":"T1","exerciseGroup":"T1GEA","labGroup":"T1GLB"},{"adCod":"E3101Q128"}]}"""
        }

        assertThat(store.selection(account, career)).isEqualTo(selection)
    }

    @Test
    fun `an empty selection is saved as chosen, not as never saved`() = testScope.runTest {
        store.saveSelection(account, career, CourseSelection.Empty)

        assertThat(store.selection(account, career)).isEqualTo(CourseSelection.Empty)
    }

    @Test
    fun `observeSelection emits the saved selection as it changes`() = testScope.runTest {
        store.observeSelection(account, career).test {
            assertThat(awaitItem()).isNull()
            store.saveSelection(account, career, selection)
            assertThat(awaitItem()).isEqualTo(selection)
            store.saveSelection(account, otherCareer, CourseSelection.Empty)
            expectNoEvents()
            cancelAndIgnoreRemainingEvents()
        }
    }

    @Test
    fun `editions round-trip and merge by course and year`() = testScope.runTest {
        val key = CourseEditionKey("E3101Q130", 2025)
        val later = CourseEditionKey("E3101Q130", 2026)
        store.putEditions(career, mapOf(key to edition))
        store.putEditions(career, mapOf(later to edition.copy(edition = CourseEdition(2026, emptyList()), fetchedAtMs = 2_000L)))

        val stored = store.editions(career)
        assertThat(stored.keys).containsExactly(key, later)
        assertThat(stored[key]).isEqualTo(edition)
        assertThat(stored[later]?.edition?.partitions).isEmpty()
        assertThat(store.editions(otherCareer)).isEmpty()
    }

    @Test
    fun `clearAccount forgets the account's selections and its careers' editions only`() = testScope.runTest {
        store.saveSelection(account, career, selection)
        store.saveSelection(otherAccount, otherCareer, selection)
        store.putEditions(career, mapOf(CourseEditionKey("E3101Q130", 2025) to edition))
        store.putEditions(otherCareer, mapOf(CourseEditionKey("E3101Q130", 2025) to edition))

        store.clearAccount(account)

        assertThat(store.selection(account, career)).isNull()
        assertThat(store.editions(career)).isEmpty()
        assertThat(store.selection(otherAccount, otherCareer)).isEqualTo(selection)
        assertThat(store.editions(otherCareer)).hasSize(1)
    }

    @Test
    fun `the year labels of a programme are kept per academic year, for as long as asked`() = testScope.runTest {
        assertThat(store.programmeYears(2026, "E3101Q", maxAgeMs = DAY_MS)).isNull()

        store.putProgrammeYears(2026, "E3101Q", listOf("GGG|1", "GGG|2"))
        store.putProgrammeYears(2023, "E3101Q", emptyList())

        assertThat(store.programmeYears(2026, "E3101Q", maxAgeMs = DAY_MS)).containsExactly("GGG|1", "GGG|2").inOrder()
        // No label is an answer too: EasyStaff has no timetable of the programme for that year.
        assertThat(store.programmeYears(2023, "E3101Q", maxAgeMs = DAY_MS)).isEmpty()
        assertThat(store.programmeYears(2026, "F1801Q", maxAgeMs = DAY_MS)).isNull()
        assertThat(store.programmeYears(2026, "E3101Q", maxAgeMs = -1L)).isNull()
    }

    @Test
    fun `saving the year labels again replaces them`() = testScope.runTest {
        store.putProgrammeYears(2026, "E3101Q", listOf("GGG|1"))
        store.putProgrammeYears(2026, "E3101Q", listOf("GGG|1", "GGG|2", "GGG|3"))

        assertThat(store.programmeYears(2026, "E3101Q", maxAgeMs = DAY_MS)).hasSize(3)
    }

    private companion object {
        const val DAY_MS = 24L * 60L * 60_000L
    }
}
