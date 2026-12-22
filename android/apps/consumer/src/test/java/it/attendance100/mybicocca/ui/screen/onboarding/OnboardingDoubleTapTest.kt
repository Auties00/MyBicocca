package it.attendance100.mybicocca.ui.screen.onboarding

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.click
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performTouchInput
import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingPreviewTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** A fast double tap on an onboarding button moves one page, not two. */
@RunWith(RobolectricTestRunner::class)
// The default graphics can't tell whether a tap is inside a shape with uneven corners.
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w411dp-h891dp-420dpi")
class OnboardingDoubleTapTest {

    @get:Rule
    val rule = createComposeRule()

    private var state by mutableStateOf(OnboardingUiState())
    private var moves = 0

    private fun show(step: OnboardingStep, protectionStage: ProtectionStage = ProtectionStage.AskLock) {
        state = state.copy(stepIndex = state.steps.indexOf(step), protectionStage = protectionStage)
        rule.setContent {
            OnboardingPreviewTheme {
                OnboardingContent(
                    state = state,
                    applySystemBarPadding = false,
                    callbacks = OnboardingCallbacks(
                        onSkipMensa = ::nextStep,
                        onSkipAffluences = ::nextStep,
                        onConfirmProtectionTimeout = {
                            moves++
                            state = state.copy(protectionStage = ProtectionStage.AskPrivateScreen)
                        },
                        onCompleteProtection = { moves++ },
                    ),
                )
            }
        }
        rule.waitForIdle()
    }

    private fun nextStep() {
        moves++
        state = state.copy(stepIndex = state.stepIndex + 1)
    }

    /** A point near the end of the button, which the button of the page after it covers too. */
    private fun pointOn(tag: String): Offset = rule.onNodeWithTag(tag).fetchSemanticsNode().boundsInRoot
        .let { Offset(it.left + it.width * 0.85f, it.center.y) }

    private fun tapAt(point: Offset) = rule.onNodeWithTag(OnboardingTestTags.ROOT).performTouchInput { click(point) }

    private fun doubleTap(tag: String, gapMs: Long) {
        val point = pointOn(tag)
        rule.mainClock.autoAdvance = false
        tapAt(point)
        rule.mainClock.advanceTimeBy(gapMs)
        tapAt(point)
        // Not waitForIdle: the Affluences page never stops animating.
        rule.mainClock.advanceTimeBy(100)
    }

    @Test
    fun `a double tap never presses the page sliding in`() {
        show(OnboardingStep.Mensa)
        doubleTap(OnboardingTestTags.MENSA_SKIP, gapMs = 300)
        assertThat(moves).isEqualTo(1)
        assertThat(state.currentStep).isEqualTo(OnboardingStep.Affluences)
    }

    @Test
    fun `a double tap answers one question of a step whose button stays in place`() {
        show(OnboardingStep.AccountProtection, ProtectionStage.AskTimeout)
        doubleTap(OnboardingTestTags.PROTECTION_TIMEOUT_CONTINUE, gapMs = 200)
        assertThat(moves).isEqualTo(1)
        assertThat(state.protectionStage).isEqualTo(ProtectionStage.AskPrivateScreen)
    }

    @Test
    fun `the next page takes taps once it has settled`() {
        show(OnboardingStep.Mensa)
        doubleTap(OnboardingTestTags.MENSA_SKIP, gapMs = 600)
        assertThat(moves).isEqualTo(2)
    }

    @Test
    fun `the next question takes taps once it has settled`() {
        show(OnboardingStep.AccountProtection, ProtectionStage.AskTimeout)
        doubleTap(OnboardingTestTags.PROTECTION_TIMEOUT_CONTINUE, gapMs = 600)
        assertThat(moves).isEqualTo(2)
    }
}
