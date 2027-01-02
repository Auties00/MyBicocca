package it.attendance100.mybicocca.ui.screen.profile.component

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.account.AcademicIdentity
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.LearningIdentity
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import it.attendance100.mybicocca.domain.model.settings.BadgeCardTheme
import it.attendance100.mybicocca.ui.theme.BadgeWhiteDrawableColor
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.OnBackgroundColor
import it.attendance100.mybicocca.ui.theme.PreviewBgLowest
import java.io.File
import java.time.Instant

/**
 * Interactive student ID badge: a flippable [CreditCard] in the chromatic finish, with
 * [BadgeFront] (logo art, chip, holder name, matricola) and [BadgeBack] (magnetic stripe,
 * signature box, photo, institutional email) bound to its faces.
 *
 * Changes to [designKey] (defaulting to [theme]) sweep across the card face through
 * [BadgeWaveTransition] while keeping 3D tilt, parallax, Haze blur and chromatic sheen active.
 */
@Composable
fun StudentCard(
    account: Account?,
    career: Career?,
    photoFile: File?,
    modifier: Modifier = Modifier,
    theme: BadgeCardTheme = BadgeCardTheme.Default,
    designKey: Any = theme,
    isWhiteForKey: (Any) -> Boolean = { key ->
        (key as? BadgeCardTheme)?.let { it == BadgeCardTheme.White } ?: (theme == BadgeCardTheme.White)
    },
    waveSpec: WaveSpec? = null,
    waveOriginOverride: Offset? = null,
    waveReplayToken: Int = 0,
    previewFromKey: Any? = null,
    waveProgressOverride: Float? = null,
    initialBackFace: Boolean = false,
    accent: Color = MaterialTheme.colorScheme.primary,
    enabled: Boolean = true,
    nameModifier: Modifier = Modifier,
) {
    val debugSpec by BadgeWaveDebugState.specOverride.collectAsState()
    val effectiveSpec = waveSpec ?: debugSpec ?: WaveSpec.Default

    CreditCard(
        modifier = modifier,
        accentColor = accent,
        isChromatic = true,
        enabled = enabled,
        whiteBadge = theme == BadgeCardTheme.White,
        designKey = designKey,
        isWhiteForKey = isWhiteForKey,
        waveSpec = effectiveSpec,
        waveOriginOverride = waveOriginOverride,
        waveReplayToken = waveReplayToken,
        previewFromKey = previewFromKey,
        waveProgressOverride = waveProgressOverride,
        initialBackFace = initialBackFace,
        frontContent = { x, y, white, _ ->
            BadgeFront(
                account = account,
                career = career,
                textColor = if (white) BadgeWhiteDrawableColor else OnBackgroundColor,
                touchX = x,
                touchY = y,
                whiteBadge = white,
                nameModifier = nameModifier,
            )
        },
        backContent = { x, y, white, haze ->
            BadgeBack(
                account = account,
                photoFile = photoFile,
                textColor = if (white) BadgeWhiteDrawableColor else OnBackgroundColor,
                touchX = x,
                touchY = y,
                whiteBadge = white,
                hazeState = haze,
            )
        },
    )
}

/**
 * The badge's front as a still card: the same face, finish and colour-wave transition as
 * [StudentCard], without the flip, the tilt sensors or the parallax, for screens that move the card
 * around themselves.
 */
@Composable
fun StaticStudentCard(
    account: Account?,
    career: Career?,
    modifier: Modifier = Modifier,
    theme: BadgeCardTheme = BadgeCardTheme.Default,
    designKey: Any = theme,
    isWhiteForKey: (Any) -> Boolean = { key ->
        (key as? BadgeCardTheme)?.let { it == BadgeCardTheme.White } ?: (theme == BadgeCardTheme.White)
    },
    waveSpec: WaveSpec? = null,
    waveOriginOverride: Offset? = null,
    waveReplayToken: Int = 0,
    previewFromKey: Any? = null,
    waveProgressOverride: Float? = null,
) {
    val debugSpec by BadgeWaveDebugState.specOverride.collectAsState()
    val effectiveSpec = waveSpec ?: debugSpec ?: WaveSpec.Default

    CardFace(
        designKey = designKey,
        isWhiteForKey = isWhiteForKey,
        modifier = modifier,
        isChromatic = true,
        waveSpec = effectiveSpec,
        waveOriginOverride = waveOriginOverride,
        waveReplayToken = waveReplayToken,
        previewFromKey = previewFromKey,
        waveProgressOverride = waveProgressOverride,
    ) { _, _, white, _ ->
        BadgeFront(
            account = account,
            career = career,
            textColor = if (white) BadgeWhiteDrawableColor else OnBackgroundColor,
            whiteBadge = white,
            badgeParallax = false,
        )
    }
}

@Composable
private fun WavePreviewCard(progress: Float, backFace: Boolean = false) {
    val careerId = CareerId(123456L)
    val now = Instant.now(AppClock.clock)
    val account = Account(
        id = AccountId("user123"),
        username = "m.rossi@campus.unimib.it",
        displayName = "Mario Rossi",
        academic = AcademicIdentity(
            recordUserId = "record123",
            personId = 1L,
            fiscalCode = "RSSMRA80A01H501A",
            careers = emptyList(),
        ),
        learning = LearningIdentity(
            lmsUserId = 1,
            lmsUsername = "mrossi",
            locale = "it",
            isSiteAdmin = false,
            maxUploadFileSizeBytes = 1024L,
            storageQuotaBytes = 1024L,
        ),
        createdAt = now,
        lastUsedAt = now,
        lastSyncedAt = now,
    )
    val career = Career(
        id = careerId,
        enrollmentTraitId = 1L,
        programId = 1L,
        easyStaffProgramCode = null,
        academicYearEnrollmentId = 1L,
        studentNumber = "894512",
        description = "Informatica",
        academicYear = 2025,
        status = CareerStatus.ACTIVE,
    )
    BicoccaTheme(dark = true) {
        Box(modifier = Modifier.width(380.dp).padding(12.dp)) {
            StudentCard(
                account = account,
                career = career,
                photoFile = null,
                theme = BadgeCardTheme.White,
                previewFromKey = BadgeCardTheme.Default,
                waveProgressOverride = progress,
                initialBackFace = backFace,
                enabled = false,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}

@Preview(name = "Wave 25%", showBackground = true, backgroundColor = PreviewBgLowest)
@Composable
private fun StudentCardWave25Preview() {
    WavePreviewCard(progress = 0.25f)
}

@Preview(name = "Wave 50%", showBackground = true, backgroundColor = PreviewBgLowest)
@Composable
private fun StudentCardWave50Preview() {
    WavePreviewCard(progress = 0.50f)
}

@Preview(name = "Wave 75%", showBackground = true, backgroundColor = PreviewBgLowest)
@Composable
private fun StudentCardWave75Preview() {
    WavePreviewCard(progress = 0.75f)
}

@Preview(name = "Wave 50% Back (Haze)", showBackground = true, backgroundColor = PreviewBgLowest)
@Composable
private fun StudentCardWave50BackPreview() {
    WavePreviewCard(progress = 0.50f, backFace = true)
}
