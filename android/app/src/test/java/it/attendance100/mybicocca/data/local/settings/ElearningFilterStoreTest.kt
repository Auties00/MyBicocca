package it.attendance100.mybicocca.data.local.settings

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.data.local.settings.ElearningFilterStore.Companion.deserialize
import it.attendance100.mybicocca.data.local.settings.ElearningFilterStore.Companion.serialize
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.elearning.course.CourseFilter
import org.junit.Test

/** The tokens the e-learning filter is kept as, including the ones older versions wrote. */
class ElearningFilterStoreTest {

    @Test
    fun `every filter reads back as itself`() {
        val filters = listOf(
            CourseFilter.All,
            CourseFilter.Favourites,
            CourseFilter.Others,
            CourseFilter.ByYear(CareerId(700001), 2),
            CourseFilter.ByExternalCalendar("3f2a-uuid"),
        )
        filters.forEach { assertThat(deserialize(serialize(it))).isEqualTo(it) }
        assertThat(serialize(CourseFilter.ByYear(CareerId(700001), 2))).isEqualTo("year:700001:2")
        assertThat(serialize(CourseFilter.ByExternalCalendar("3f2a-uuid"))).isEqualTo("folder:3f2a-uuid")
    }

    @Test
    fun `a bare year saved before careers had chips stands for no career in particular`() {
        assertThat(deserialize("year:2")).isEqualTo(CourseFilter.ByYear(null, 2))
    }

    @Test
    fun `tokens of filters that no longer exist, or malformed, read as nothing`() {
        listOf("career:42", "year:", "year:x:1", "year:1:2:3", "year:0", "folder:", "unknown").forEach {
            assertThat(deserialize(it)).isNull()
        }
    }
}
