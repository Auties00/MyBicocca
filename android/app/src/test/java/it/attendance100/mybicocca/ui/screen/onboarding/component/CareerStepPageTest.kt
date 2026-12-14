package it.attendance100.mybicocca.ui.screen.onboarding.component

import android.content.Context
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ApplicationProvider
import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import it.attendance100.mybicocca.domain.model.elearning.course.CourseLevel
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** What the careers step shows of each career, and how it groups and ticks them. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class CareerStepPageTest {

    @get:Rule
    val rule = createComposeRule()

    private val context: Context = ApplicationProvider.getApplicationContext()

    private fun string(id: Int, vararg args: Any) = context.getString(id, *args)

    private fun career(
        id: Long,
        status: CareerStatus,
        level: CourseLevel? = CourseLevel.Master,
        code: String? = "F1802Q",
        courseYear: Int? = 1,
    ) = Career(
        id = CareerId(id),
        enrollmentTraitId = id,
        programId = id,
        easyStaffProgramCode = code,
        academicYearEnrollmentId = 2026L,
        studentNumber = "91234$id",
        description = "PROGRAMME $id",
        academicYear = 2026,
        status = status,
        level = level,
        courseYear = courseYear,
    )

    private val picked = mutableListOf<CareerId>()

    private fun show(careers: List<Career>, followed: Set<Long> = careers.map { it.id.value }.toSet()) {
        rule.setContent {
            OnboardingPreviewTheme {
                CareerStepPage(
                    careers = careers,
                    followed = followed.map(::CareerId).toSet(),
                    applySystemBarPadding = false,
                    onToggle = { picked += it },
                    onContinue = {},
                )
            }
        }
    }

    private fun tile(id: Long) = rule.onNodeWithTag(OnboardingTestTags.career(id))

    /** The lines of a career's tile, top to bottom. */
    private fun lines(id: Long) = tile(id).fetchSemanticsNode().config[SemanticsProperties.Text].map { it.text }

    @Test
    fun `a career reads its programme, level, code, year of course, matricola and status`() {
        show(listOf(career(1, CareerStatus.ACTIVE), career(2, CareerStatus.GRADUATED, CourseLevel.Bachelor, "E3101Q", 3)))

        assertThat(lines(1)).containsExactly(
            "PROGRAMME 1",
            listOf(string(R.string.elearning_course_level_master), "F1802Q", string(R.string.course_selection_year_1, 1))
                .joinToString(" · "),
            string(R.string.account_matricola_year, "912341", 2026),
            string(R.string.enrollment_status_active),
        ).inOrder()
        assertThat(lines(2)).containsAtLeast(
            listOf(string(R.string.elearning_course_level_bachelor), "E3101Q", string(R.string.course_selection_year_3, 3))
                .joinToString(" · "),
            string(R.string.account_career_status_graduated),
        ).inOrder()
    }

    @Test
    fun `a career Esse3 says little about shows only what is known`() {
        show(listOf(career(1, CareerStatus.OTHER, level = null, code = " ", courseYear = 0)))

        assertThat(lines(1))
            .containsExactly("PROGRAMME 1", string(R.string.account_matricola_year, "912341", 2026))
            .inOrder()
    }

    @Test
    fun `open and closed careers get a title each only when the account has both`() {
        show(listOf(career(1, CareerStatus.GRADUATED), career(2, CareerStatus.ACTIVE), career(3, CareerStatus.SUSPENDED)), followed = setOf(2, 3))

        rule.onNodeWithText(string(R.string.onboarding_career_title)).assertExists()
        rule.onNodeWithText(string(R.string.onboarding_career_open)).assertExists()
        rule.onNodeWithText(string(R.string.onboarding_career_closed)).assertExists()
        // Open careers first; among careers that started the same year, the latest one first.
        val tops = listOf(3L, 2L, 1L).map { tile(it).fetchSemanticsNode().positionInRoot.y }
        assertThat(tops).isInStrictOrder()
    }

    @Test
    fun `careers of one kind are listed without titles`() {
        show(listOf(career(1, CareerStatus.ACTIVE), career(2, CareerStatus.PROVISIONAL)))

        rule.onNodeWithText(string(R.string.onboarding_career_open)).assertDoesNotExist()
        rule.onNodeWithText(string(R.string.onboarding_career_closed)).assertDoesNotExist()
    }

    @Test
    fun `followed careers are ticked and tapping one ticks or unticks it`() {
        show(listOf(career(1, CareerStatus.ACTIVE), career(2, CareerStatus.INTERRUPTED)), followed = setOf(1))

        tile(1).assertIsOn()
        tile(2).assertIsOff()
        tile(2).performScrollTo().performClick()
        tile(1).performScrollTo().performClick()
        assertThat(picked).containsExactly(CareerId(2), CareerId(1)).inOrder()
        rule.onNodeWithText(string(R.string.onboarding_career_hint)).assertExists()
    }
}
