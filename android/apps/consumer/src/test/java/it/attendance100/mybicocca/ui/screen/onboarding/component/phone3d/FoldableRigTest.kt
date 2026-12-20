package it.attendance100.mybicocca.ui.screen.onboarding.component.phone3d

import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.float
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Test
import java.io.File

/**
 * Checks [FoldGeometry] against matrices written by design/models/foldables/foldlib.py, which is what the model was
 * previewed with.
 */
class FoldableRigTest {
    private val presets = Json.parseToJsonElement(
        File("../../feature/onboarding/src/main/assets/models/foldable_presets.json").readText(),
    )
        .jsonArray
        .map { it.jsonObject }

    private val reference = Json.parseToJsonElement(
        checkNotNull(javaClass.getResource("/foldable_reference.json")).readText(),
    ).jsonObject

    private fun geometry(id: String) = FoldGeometry.from(presets.first { it["id"]!!.jsonPrimitive.content == id })

    private fun assertMatrix(label: String, actual: Mat4, expected: JsonElement) {
        expected.jsonArray.forEachIndexed { i, value ->
            assertWithMessage("$label [$i]").that(actual.m[i]).isWithin(1e-4f).of(value.jsonPrimitive.float)
        }
    }

    private fun assertWeights(label: String, actual: Map<String, Float>, expected: JsonElement) {
        assertWithMessage(label).that(actual.keys).containsExactlyElementsIn(expected.jsonObject.keys)
        expected.jsonObject.forEach { (name, value) ->
            assertWithMessage("$label $name").that(actual.getValue(name)).isWithin(1e-4f).of(value.jsonPrimitive.float)
        }
    }

    @Test
    fun `every preset parses and folds`() {
        presets.forEach { preset ->
            val geometry = FoldGeometry.from(preset)
            assertThat(geometry.panels.size).isEqualTo(geometry.hinges.size + 1)
            listOf(0f, 0.5f, 1f).forEach { assertThat(geometry.bounds(it).height).isGreaterThan(0f) }
        }
    }

    @Test
    fun `panels, spines and root match the reference`() {
        reference.forEach { (id, device) ->
            val geometry = geometry(id)
            device.jsonObject["states"]!!.jsonArray.map { it.jsonObject }.forEach { state ->
                val progress = state["progress"]!!.jsonPrimitive.float
                val label = "$id at $progress"
                assertMatrix("$label root", geometry.rootTransform(progress), state["root"]!!)
                val panels = geometry.panelTransforms(progress)
                state["panels"]!!.jsonArray.forEachIndexed { i, expected ->
                    assertMatrix("$label panel $i", panels[i], expected)
                }
                val spines = geometry.spines(progress)
                state["spines"]!!.jsonArray.map { it.jsonObject }.forEachIndexed { i, expected ->
                    assertThat(spines[i].node).isEqualTo(expected["node"]!!.jsonPrimitive.content)
                    assertMatrix("$label spine $i", spines[i].transform, expected["matrix"]!!)
                    assertWeights("$label spine $i", spines[i].weights, expected["weights"]!!)
                }
            }
        }
    }

    @Test
    fun `mounted parts match the reference`() {
        reference.forEach { (id, element) ->
            val device = element.jsonObject
            val geometry = geometry(id)
            device["panel_weights"]!!.jsonArray.forEachIndexed { i, expected ->
                assertWeights("$id panel $i", geometry.panelWeights(i), expected)
            }
            assertMatrix("$id back mount", geometry.backMount(geometry.cameraPanel, 7f, 11f), device["back_mount"]!!)
            assertMatrix("$id port", geometry.portMount().transform, device["port"]!!)
            val preset = presets.first { it["id"]!!.jsonPrimitive.content == id }
            val buttons = geometry.buttonMounts(preset["buttons"]!!.jsonArray.map { it.jsonObject })
            device["buttons"]!!.jsonArray.map { it.jsonObject }.forEachIndexed { i, expected ->
                assertThat(buttons[i].node).isEqualTo(expected["node"]!!.jsonPrimitive.content)
                assertThat(buttons[i].panelNode).isEqualTo(expected["panel"]!!.jsonPrimitive.content)
                assertMatrix("$id button $i", buttons[i].transform, expected["matrix"]!!)
                assertThat(buttons[i].weights.getValue("Button_Longer"))
                    .isWithin(1e-4f)
                    .of(expected["weight"]!!.jsonPrimitive.float)
            }
        }
    }

    @Test
    fun `hinge angle snaps at the ends`() {
        assertThat(hingeProgress(0f)).isEqualTo(0f)
        assertThat(hingeProgress(12f)).isEqualTo(0f)
        assertThat(hingeProgress(90f)).isEqualTo(0.5f)
        assertThat(hingeProgress(170f)).isEqualTo(1f)
    }

    private val start = Vec3(0f, 0f, 0f)
    private val end = Vec3(1f, -1f, 0f)

    /** The framing at [progress] of an opening from shut to flat, once it has caught up. */
    private fun FoldFraming.settle(progress: Float, target: Float = 1f): FoldFraming {
        repeat(60) { step(progress, target, end, 0.5f, 1f / 120f) }
        return this
    }

    @Test
    fun `framing moves across in step with the hinges and runs ahead in height and size`() {
        val framing = FoldFraming(start, 1f).settle(0f)
        assertThat(framing.centre.x).isWithin(1e-3f).of(0f)

        (1..10).forEach { i ->
            assertThat(framing.settle(i / 10f).centre.x).isWithin(1e-3f).of(i / 10f)
            if (i == 3) {
                assertThat(framing.centre.y).isLessThan(-0.5f)
                assertThat(framing.fit).isLessThan(0.75f)
            }
        }
        assertThat(framing.centre.y).isWithin(1e-3f).of(-1f)
        assertThat(framing.fit).isWithin(1e-3f).of(0.5f)
    }

    @Test
    fun `a sideways fold glides from its shut middle to the hinge`() {
        listOf("galaxy_z_fold7", "pixel_9_pro_fold", "galaxy_z_trifold").forEach { id ->
            val geometry = geometry(id)
            val shut = geometry.bounds(0f).centre
            val open = geometry.bounds(1f).centre
            val framing = FoldFraming(shut, 1f)
            (0..20).forEach { i ->
                val progress = i / 20f
                repeat(60) { framing.step(progress, 1f, open, 1f, 1f / 60f) }
                assertWithMessage("$id at $progress").that(framing.centre.x)
                    .isWithin(1e-3f).of(shut.x + (open.x - shut.x) * progress)
            }
        }
    }
    @Test
    fun `the half that stays put never moves while a sideways fold opens`() {
        listOf("galaxy_z_fold7", "pixel_9_pro_fold", "galaxy_z_trifold").forEach { id ->
            val geometry = geometry(id)
            val centre = geometry.bounds(1f).centre
            fun staying(progress: Float) =
                (geometry.rootTransform(progress, centre) * geometry.panelTransforms(progress)[geometry.base]).m
            (0..10).forEach { i ->
                assertThat(staying(i / 10f)).usingTolerance(1e-4).containsExactly(staying(1f)).inOrder()
            }
        }
    }

    @Test
    fun `framing turns back without jumping`() {
        val framing = FoldFraming(start, 1f).settle(0f).settle(0.4f)
        val before = framing.centre.x
        framing.step(0.4f, 0f, start, 1f, 1f / 120f)
        assertThat(framing.centre.x).isWithin(0.05f).of(before)
    }
}
