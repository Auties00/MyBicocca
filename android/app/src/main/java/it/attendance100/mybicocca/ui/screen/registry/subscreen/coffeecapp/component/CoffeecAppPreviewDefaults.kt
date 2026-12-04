package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSession
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppTag
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppWallet
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppEmulationState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppUiState
import it.attendance100.mybicocca.ui.theme.BicoccaTheme

internal const val COFFEECAPP_PREVIEW_WIDTH = 400
internal const val COFFEECAPP_PREVIEW_HEIGHT = 780

@Composable
internal fun CoffeecAppPreviewHost(
    dark: Boolean = false,
    content: @Composable () -> Unit,
) {
    BicoccaTheme(dark = dark) {
        Surface(
            modifier = Modifier.fillMaxSize(),
            color = MaterialTheme.colorScheme.surfaceContainerLow,
            content = content,
        )
    }
}

internal object CoffeecAppPreviewData {
    val tag = CoffeecAppTag("04123456789ABC")
    val wallet = CoffeecAppWallet(totalBalanceMilliEuros = 2_850)
    val session = CoffeecAppSession(
        phone = "+39 333 123 4567",
        uid = "preview",
        wallet = wallet,
        tag = tag,
    )
    val homeState = CoffeecAppUiState(
        pages = listOf(CoffeecAppPage.Home),
        session = session,
        sessionLoading = false,
    )
    val lowBalanceState = homeState.copy(
        session = session.copy(wallet = wallet.copy(totalBalanceMilliEuros = 0)),
    )
    val emulatingState = homeState.copy(
        pages = listOf(CoffeecAppPage.Home, CoffeecAppPage.Emulator),
        emulation = CoffeecAppEmulationState(active = true),
    )
}
