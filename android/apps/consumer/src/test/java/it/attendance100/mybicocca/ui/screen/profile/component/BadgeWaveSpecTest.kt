package it.attendance100.mybicocca.ui.screen.profile.component

import androidx.compose.ui.geometry.Offset
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import org.junit.Test

class BadgeWaveSpecTest {

    @Test
    fun `every built-in tiling partitions the card interior with no gaps or overlaps`() {
        val width = 380f
        val height = 236f
        for (shape in TileShapes.All) {
            val tiles = shape.generate(width = width, height = height, columns = 14f)
            assertWithMessage(shape.id).that(tiles).isNotEmpty()

            // Sample irrational-offset interior points so none land directly on a shared polygon edge.
            for (iy in 0 until 14) {
                for (ix in 0 until 20) {
                    val px = 18.371f + ix * 17.613f
                    val py = 16.293f + iy * 15.179f
                    if (px >= width - 10f || py >= height - 10f) continue

                    val hits = tiles.count { containsPoint(it, px, py) }
                    assertWithMessage("${shape.id} at ($px, $py)")
                        .that(hits)
                        .isEqualTo(1)
                }
            }
        }
    }

    @Test
    fun `wave progress starts at zero and finishes at one across all front shapes and multi-step specs`() {
        val width = 380f
        val height = 236f
        val origin = WaveOrigin.Chip.resolvePx(width, height)
        val tiles = TileShapes.OctagonSquare488.generate(width, height, columns = 16f)
        val scratch = FloatArray(16)
        val active = ActiveWaveFront()

        val specs = listOf(
            WaveSpec.Default,
            WaveSpec(steps = listOf(WaveStep(WaveFrontShape.Circle))),
            WaveSpec(steps = listOf(WaveStep(WaveFrontShape.Ellipse(1.4f)))),
            WaveSpec(steps = listOf(WaveStep(WaveFrontShape.AngledLine(28f)))),
            WaveSpec(
                steps = listOf(
                    WaveStep(WaveFrontShape.Circle, weight = 0.4f),
                    WaveStep(WaveFrontShape.AngledLine(25f), weight = 0.6f),
                ),
            ),
        )

        for (spec in specs) {
            updateActiveFront(active, scratch, spec.steps, 0f)
            for (tile in tiles) {
                val p0 = computeTileProgress(
                    active, tile.centerX, tile.centerY,
                    origin.x, origin.y, width, height, 0f, spec.crestWidthFraction,
                )
                assertThat(p0).isEqualTo(0f)
            }

            updateActiveFront(active, scratch, spec.steps, 1f)
            for (tile in tiles) {
                val p1 = computeTileProgress(
                    active, tile.centerX, tile.centerY,
                    origin.x, origin.y, width, height, 1f, spec.crestWidthFraction,
                )
                assertThat(p1).isEqualTo(1f)
            }
        }
    }

    @Test
    fun `multi-step active front morphs smoothly from first step to second step`() {
        val steps = listOf(
            WaveStep(WaveFrontShape.Circle, weight = 1f),
            WaveStep(WaveFrontShape.AngledLine(30f), weight = 1f),
        )
        val active = ActiveWaveFront()
        val scratch = FloatArray(8)

        updateActiveFront(active, scratch, steps, 0.1f)
        assertThat(active.shapeA).isEqualTo(WaveFrontShape.Circle)
        assertThat(active.morph).isEqualTo(0f)

        updateActiveFront(active, scratch, steps, 0.5f)
        assertThat(active.shapeA).isEqualTo(WaveFrontShape.Circle)
        assertThat(active.shapeB).isEqualTo(WaveFrontShape.AngledLine(30f))
        assertThat(active.morph).isWithin(0.01f).of(0.5f)

        updateActiveFront(active, scratch, steps, 0.9f)
        assertThat(active.shapeB).isEqualTo(WaveFrontShape.AngledLine(30f))
        assertThat(active.morph).isEqualTo(0f)
    }

    @Test
    fun `caller origin override takes precedence and clamps to card bounds`() {
        val resolved = WaveOrigin.Chip.resolvePx(
            width = 300f,
            height = 200f,
            callerOverride = Offset(450f, -15f),
        )
        assertThat(resolved).isEqualTo(Offset(300f, 0f))

        val chip = WaveOrigin.Chip.resolvePx(width = 300f, height = 200f)
        assertThat(chip.x).isWithin(0.1f).of(51f)
        assertThat(chip.y).isWithin(0.1f).of(98f)
    }

    @Test
    fun `toKotlinCode emits valid WaveSpec fields`() {
        val code = WaveSpec.Default.toKotlinCode()
        assertThat(code).contains("TileShapes.OctagonSquare488")
        assertThat(code).contains("CrestReveal.ScaleFromCenter")
        assertThat(code).contains("WaveFrontShape.Wobbly")
    }

    /** Point-in-convex-polygon test tolerating either clockwise or counter-clockwise winding. */
    private fun containsPoint(tile: TilePolygon, px: Float, py: Float): Boolean {
        val v = tile.vertices
        val n = v.size / 2
        var pos = 0
        var neg = 0
        for (i in 0 until n) {
            val x1 = v[i * 2]
            val y1 = v[i * 2 + 1]
            val j = (i + 1) % n
            val x2 = v[j * 2]
            val y2 = v[j * 2 + 1]
            val cross = (x2 - x1) * (py - y1) - (y2 - y1) * (px - x1)
            if (cross > 0f) pos++ else if (cross < 0f) neg++
            if (pos > 0 && neg > 0) return false
        }
        return true
    }
}
