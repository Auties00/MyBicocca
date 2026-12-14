package it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.theme

import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme

/**
 * pagoPA brand blue, scoped to the taxes feature: it anchors the pagoPA-branded surfaces
 * (receipt stroke, pay action) so they read as pagoPA rather than Bicocca.
 */
val PagoPaColor = Color(0xFF006DCA)
val PagoPaSecondaryColor = Color(0xFF61E7FF)
private val PagoPaBackgroundDark = Color(0xFF0B1520)
private val PagoPaBackgroundLight = Color(0xFFDCEEFF)
private val PagoPaOnBackgroundDark = Color(0xFFE6F2FF)
private val PagoPaOnBackgroundLight = Color(0xFF072B52)

/** Theme-aware wash behind the pagoPA receipt stub. */
@Composable
fun pagoPaBackgroundColor(): Color =
    if (LocalDarkTheme.current) PagoPaBackgroundDark else PagoPaBackgroundLight

/** High-contrast heading/logo accent over [pagoPaBackgroundColor]. */
@Composable
fun pagoPaAccentColor(): Color =
    if (LocalDarkTheme.current) PagoPaSecondaryColor else PagoPaColor

/** Theme-aware body copy color over [pagoPaBackgroundColor]. */
@Composable
fun pagoPaContentColor(): Color =
    if (LocalDarkTheme.current) PagoPaOnBackgroundDark else PagoPaOnBackgroundLight
