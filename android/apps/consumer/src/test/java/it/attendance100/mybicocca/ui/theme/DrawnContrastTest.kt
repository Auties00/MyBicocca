package it.attendance100.mybicocca.ui.theme

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.ViewRootForTest
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.createComposeRule
import com.google.common.truth.Truth.assertWithMessage
import io.mockk.mockk
import it.attendance100.mybicocca.core.os.LocalHapticManager
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.domain.model.settings.AppTheme
import it.attendance100.mybicocca.ui.screen.elearning.theme.CourseDetailTheme
import it.attendance100.mybicocca.ui.screen.elearning.theme.LightCourseAccentPalette
import it.attendance100.mybicocca.ui.screen.elearning.theme.ProvideCourseAccentPalette
import org.junit.Rule

/** Draws something in every palette, and as a course too, and measures the contrast of its texts. */
abstract class DrawnContrastTest {

    @get:Rule
    val compose = createComposeRule()

    protected var palette by mutableStateOf(AppTheme.Default to false)
    protected lateinit var scheme: ColorScheme
    private var course by mutableStateOf<CourseId?>(null)

    protected fun show(content: @Composable () -> Unit) = compose.setContent {
        CompositionLocalProvider(LocalHapticManager provides mockk(relaxed = true)) {
            key(palette, course) {
                BicoccaTheme(dark = palette.second, appTheme = palette.first) {
                    ProvideCourseAccentPalette {
                        InCourse(course) {
                            scheme = MaterialTheme.colorScheme
                            Surface(content = content)
                        }
                    }
                }
            }
        }
    }

    @Composable
    private fun InCourse(id: CourseId?, content: @Composable () -> Unit) =
        if (id == null) content() else CourseDetailTheme(id, content = content)

    protected fun inEveryPalette(check: (String) -> Unit) = AppTheme.entries.forEach { theme ->
        listOf(false, true).forEach { dark ->
            palette = theme to dark
            compose.waitForIdle()
            check("$theme ${if (dark) "dark" else "light"}")
        }
    }

    /** The pages of a course have the course's accents: here come all six of them. */
    protected fun inEveryCourse(check: (String) -> Unit) = LightCourseAccentPalette.accents.indices.forEach { id ->
        course = CourseId(id)
        inEveryPalette { check("$it, course $id") }
    }

    protected fun assertReadable(what: String, contrast: Float, atLeast: Float = 4.5f) =
        assertWithMessage("contrast of $what").that(contrast).isAtLeast(atLeast)

    protected fun nodes(text: String): List<SemanticsNode> =
        compose.onAllNodes(hasText(text), useUnmergedTree = true).fetchSemanticsNodes()

    protected fun draw(): Bitmap = compose.runOnUiThread {
        val view = (compose.onAllNodes(isRoot()).fetchSemanticsNodes().single().root as ViewRootForTest).view
        Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888).also { view.draw(Canvas(it)) }
    }

    /** The strongest contrast between the color around a text and the text's own pixels. */
    protected fun Bitmap.contrastOf(node: SemanticsNode): Float = contrastOf(node.boundsInRoot)

    protected fun Bitmap.contrastOf(box: Rect): Float {
        val pixels = (box.left.toInt() until box.right.toInt()).flatMap { x ->
            (box.top.toInt() until box.bottom.toInt()).map { y -> getPixel(x, y) }
        }
        val background = pixels.groupingBy { it }.eachCount().maxBy { it.value }.key
        return pixels.toSet().maxOf { contrast(Color(it), Color(background)) }
    }

    protected fun contrast(a: Color, b: Color): Float {
        val (dark, light) = listOf(a.luminance(), b.luminance()).sorted()
        return (light + 0.05f) / (dark + 0.05f)
    }
}
