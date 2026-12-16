package it.attendance100.mybicocca.ui.screen.onboarding

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.ext.junit.runners.AndroidJUnit4
import it.attendance100.mybicocca.testing.setBicoccaContent
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.LibraryTestTags
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.LibraryLoginPhase
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/**
 * UI coverage for the onboarding Affluences step: verifies that `LibraryNoReservationsException`
 * shows the friendly first-time "No bookings yet" page with Continue and "Use another email".
 */
@RunWith(AndroidJUnit4::class)
class OnboardingAffluencesTest {

    @get:Rule
    val compose = createComposeRule()

    @Test
    fun no_bookings_page_shows_continue_and_returns_to_editable_email() {
        var state by mutableStateOf(
            OnboardingUiState(
                mode = OnboardingMode.FirstLaunch,
                stepIndex = OnboardingUiState.FIRST_LAUNCH_STEPS.indexOf(OnboardingStep.Affluences),
                emailInput = "m.rossi@campus.unimib.it",
                affluencesPhase = LibraryLoginPhase.EnterEmail,
                affluencesNoBookingsEmail = "m.rossi@campus.unimib.it",
            ),
        )

        compose.setBicoccaContent {
            OnboardingContent(
                state = state,
                applySystemBarPadding = true,
                callbacks = OnboardingCallbacks(
                    onPrepareAffluences = {},
                    onAffluencesEmailChange = { state = state.copy(affluencesEmailInput = it) },
                    onUseAnotherAffluencesEmail = {
                        state = state.copy(
                            affluencesNoBookingsEmail = null,
                            affluencesEditingEmail = true,
                        )
                    },
                    onSkipAffluences = {
                        state = state.copy(
                            affluencesState = ServiceConnectionState.Skipped,
                            affluencesNoBookingsEmail = null,
                        )
                    },
                ),
            )
        }

        compose.onNodeWithTag(OnboardingTestTags.AFFLUENCES_OPEN_MODAL).performClick()
        compose.waitForIdle()

        compose.onNodeWithTag(OnboardingTestTags.AFFLUENCES_NO_BOOKINGS_PAGE).assertIsDisplayed()
        compose.onNodeWithTag(OnboardingTestTags.AFFLUENCES_NO_BOOKINGS_CONTINUE).assertIsDisplayed()
        compose.onNodeWithTag(OnboardingTestTags.AFFLUENCES_NO_BOOKINGS_OTHER_EMAIL).assertIsDisplayed()

        compose.onNodeWithTag(OnboardingTestTags.AFFLUENCES_NO_BOOKINGS_OTHER_EMAIL).performClick()
        compose.waitForIdle()

        compose.onNodeWithTag(LibraryTestTags.LOGIN_EMAIL_FIELD).performScrollTo().assertIsDisplayed()
    }

    @Test
    fun step_without_bookings_offers_only_continue_and_another_email() {
        var skipped = false
        var state by mutableStateOf(
            OnboardingUiState(
                mode = OnboardingMode.FirstLaunch,
                stepIndex = OnboardingUiState.FIRST_LAUNCH_STEPS.indexOf(OnboardingStep.Affluences),
                emailInput = "m.rossi@campus.unimib.it",
                affluencesBookings = AffluencesBookings.None,
            ),
        )

        compose.setBicoccaContent {
            OnboardingContent(
                state = state,
                applySystemBarPadding = true,
                callbacks = OnboardingCallbacks(
                    onUseAnotherAffluencesEmail = { state = state.copy(affluencesEditingEmail = true) },
                    onSkipAffluences = { skipped = true },
                ),
            )
        }

        compose.onNodeWithTag(OnboardingTestTags.AFFLUENCES_NOTHING_TO_LINK).assertIsDisplayed()
        compose.onNodeWithTag(OnboardingTestTags.AFFLUENCES_OPEN_MODAL).assertDoesNotExist()
        compose.onNodeWithTag(OnboardingTestTags.AFFLUENCES_STEP_CONTINUE).performClick()
        compose.waitForIdle()
        assertTrue(skipped)

        compose.onNodeWithTag(OnboardingTestTags.AFFLUENCES_STEP_OTHER_EMAIL).performClick()
        compose.waitForIdle()
        compose.onNodeWithTag(LibraryTestTags.LOGIN_EMAIL_FIELD).performScrollTo().assertIsDisplayed()
    }
}
