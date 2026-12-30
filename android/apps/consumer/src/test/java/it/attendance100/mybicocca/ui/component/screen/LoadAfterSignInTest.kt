package it.attendance100.mybicocca.ui.component.screen

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.junit4.createComposeRule
import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.account.AccountService
import it.attendance100.mybicocca.domain.model.account.AccountService.ELEARNING
import it.attendance100.mybicocca.domain.model.account.AccountService.ESSE3
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class LoadAfterSignInTest {

    @get:Rule
    val compose = createComposeRule()

    private var signIns by mutableStateOf<Map<AccountService, Int>>(emptyMap())
    private var typing by mutableStateOf(false)
    private var loads = 0

    @Before
    fun setUp() = compose.setContent {
        CompositionLocalProvider(LocalSignIns provides signIns) {
            LoadAfterSignIn(ESSE3, unsent = typing) { loads++ }
        }
    }

    private fun loadsAfter(change: () -> Unit): Int {
        compose.runOnIdle(change)
        compose.waitForIdle()
        return loads
    }

    @Test
    fun the_open_page_loads_once_for_each_sign_in_to_its_service() {
        assertThat(loadsAfter {}).isEqualTo(0)
        assertThat(loadsAfter { signIns = mapOf(ELEARNING to 1) }).isEqualTo(0)
        assertThat(loadsAfter { signIns = mapOf(ELEARNING to 1, ESSE3 to 1) }).isEqualTo(1)
        assertThat(loadsAfter { signIns = mapOf(ELEARNING to 1, ESSE3 to 2) }).isEqualTo(2)
    }

    @Test
    fun something_typed_and_not_sent_stays_and_the_page_loads_afterwards() {
        loadsAfter { typing = true }
        assertThat(loadsAfter { signIns = mapOf(ESSE3 to 1) }).isEqualTo(0)
        assertThat(loadsAfter { typing = false }).isEqualTo(1)
        assertThat(loadsAfter { typing = true }).isEqualTo(1)
        assertThat(loadsAfter { typing = false }).isEqualTo(1)
    }
}
