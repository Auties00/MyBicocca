package it.attendance100.mybicocca.ui.theme

import androidx.compose.ui.graphics.Color

/** The Bicocca brand red, primary of the default light scheme. */
internal val PrimaryLight = Color(0xFFD81648)

/**
 * Brand-fixed accent for the wordmark. It aliases [PrimaryLight] by design — both render the same
 * brand red — but they live as separate references because they have different theming contracts:
 * the scheme primaries are free to vary per palette and mode, while the wordmark keeps this exact
 * red everywhere so the brand asset never shifts.
 */
val BicoccaWordmarkAccent = PrimaryLight
internal val OnPrimaryLight = Color(0xFFFFFFFF)
internal val PrimaryContainerLight = Color(0xFFFFD9DF)
internal val OnPrimaryContainerLight = Color(0xFF400014)
internal val SecondaryLight = Color(0xFF7A4F56)
internal val OnSecondaryLight = Color(0xFFFFFFFF)
internal val TertiaryLight = Color(0xFF7B5A2E)
internal val OnTertiaryLight = Color(0xFFFFFFFF)
internal val SurfaceLight = Color(0xFFFFFBFB)
internal val OnSurfaceLight = Color(0xFF211A1B)
internal val SurfaceContainerLowestLight = Color(0xFFFFFFFF)
internal val SurfaceContainerLowLight = Color(0xFFFBF4F4)
internal val SurfaceContainerLight = Color(0xFFF6EEEF)
internal val SurfaceContainerHighLight = Color(0xFFF0E8E9)
internal val SurfaceContainerHighestLight = Color(0xFFEAE0E1)
internal val OnSurfaceVariantLight = Color(0xFF5C4B4E)
internal val OutlineLight = Color(0xFF8E7C7F)
internal val OutlineVariantLight = Color(0xFFDFCDCF)
internal val SecondaryContainerLight = Color(0xFFF8DCE0)
internal val OnSecondaryContainerLight = Color(0xFF5F3840)
internal val TertiaryContainerLight = Color(0xFFFFDDB3)
internal val OnTertiaryContainerLight = Color(0xFF5F4318)
internal val InverseSurfaceLight = Color(0xFF372E30)
internal val InverseOnSurfaceLight = Color(0xFFFBEEEF)
internal val InversePrimaryLight = Color(0xFFFFB2BE)

internal val PrimaryDark = Color(0xFFD81648)
internal val OnPrimaryDark = Color(0xff3d121a)
internal val PrimaryContainerDark = Color(0xFF7A1530)
internal val OnPrimaryContainerDark = Color(0xFFFFD9DF)
internal val SecondaryDark = Color(0xFFE5BCC2)
internal val OnSecondaryDark = Color(0xFF432229)
internal val TertiaryDark = Color(0xFFE9C28C)
internal val OnTertiaryDark = Color(0xFF412C04)
internal val SurfaceDark = Color(0xFF0B0808)
internal val OnSurfaceDark = Color(0xFFF3E7E9)
internal val SurfaceContainerLowestDark = Color(0xFF0F0606)
internal val SurfaceContainerLowDark = Color(0xFF140A0C)
internal val SurfaceContainerDark = Color(0xFF1A0D10)
internal val SurfaceContainerHighDark = Color(0xFF261317)
internal val SurfaceContainerHighestDark = Color(0xFF322028)
internal val OnSurfaceVariantDark = Color(0xFFB89398)
internal val OutlineDark = Color(0xFF7C5A60)
internal val OutlineVariantDark = Color(0xFF3A1B22)
internal val SecondaryContainerDark = Color(0xFF5C3A41)
internal val OnSecondaryContainerDark = Color(0xFFFFD9DF)
internal val TertiaryContainerDark = Color(0xFF5F4318)
internal val OnTertiaryContainerDark = Color(0xFFFFDDB3)
internal val InverseSurfaceDark = Color(0xFFF3E7E9)
internal val InverseOnSurfaceDark = Color(0xFF372E30)
internal val InversePrimaryDark = Color(0xFFBE0E3C)

/**
 * Face color of the profile ID-card badge, opening the badge palette below. The badge renders its
 * own art over a chromatic red face, so the whole group carries fixed colors independent of the
 * active Material scheme: a scheme primary that lightens toward pink in dark mode would wash the
 * badge out, so the face is pinned to a saturated red in both modes instead of reading
 * `colorScheme.primary`.
 */
val BadgeCardColorLight = Color(0xFFF01D59)
val BadgeCardColorDark = Color(0xFF9C0C35)
val OnBackgroundColor = Color(0xFFFFF8F7)
val BadgeWhiteDrawableColor = Color(0xFF551420)
val BadgeSignatureBoxColorRed = Color(0xFFA6A6A6).copy(alpha = 0.75f)
val BadgeSignatureBoxColorRed2 = Color(0xFFB8B8B8).copy(alpha = 0.75f)
val BadgeSignatureBoxColorWhite = Color(0xFFE3E3E3).copy(alpha = 0.95f)
val BadgeSignatureBoxColorWhite2 = Color(0xFFEEEEEE).copy(alpha = 0.95f)
