package it.attendance100.mybicocca.ui.screen.profile.component

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.LocalTextStyle
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.account.AcademicIdentity
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.LearningIdentity
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import it.attendance100.mybicocca.domain.model.search.BadgeField
import it.attendance100.mybicocca.domain.model.settings.BadgeCardTheme
import it.attendance100.mybicocca.ui.theme.BadgeWhiteDrawableColor
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.OnBackgroundColor
import it.attendance100.mybicocca.ui.theme.PreviewBgLowest
import java.time.Instant

/**
 * The student badge as search shows it. The badge lays out its art in fixed dp, so it is drawn at
 * the width it has on the profile and scaled to fit, keeping its proportions on narrow rows.
 *
 * With a [field], only a strip as tall as the parent is shown, centred on that line of the badge:
 * the matricola on the front, the institutional email on the back. The lines sit near the card's
 * left edge, so the strip zooms in just enough for that edge to stay out of view once centred.
 */
@Composable
fun SearchStudentBadge(
    account: Account?,
    career: Career?,
    theme: BadgeCardTheme,
    field: BadgeField?,
    modifier: Modifier = Modifier,
) {
    val cardHeight = ReferenceBadgeWidth / CreditCardAspectRatio
    BoxWithConstraints(modifier = modifier.fillMaxWidth()) {
        val measurer = rememberTextMeasurer()
        val density = LocalDensity.current
        val lineStyle = LocalTextStyle.current
        val lineX: Dp? = remember(field, account, career, lineStyle, density) {
            when (field) {
                null, BadgeField.FiscalCode -> null
                BadgeField.StudentNumber -> FrontLineStart to (
                    career?.studentNumber.orEmpty() to
                        lineStyle.merge(fontSize = 16.sp, fontWeight = FontWeight.Medium, letterSpacing = 1.5.sp)
                    )
                BadgeField.Email -> BackLineStart to (
                    account?.username.orEmpty().let { if ('@' in it) it else "$it@campus.unimib.it" } to
                        lineStyle.merge(fontSize = 12.sp, fontWeight = FontWeight.Medium)
                    )
            }?.let { (start, line) ->
                val width = measurer.measure(line.first, line.second, maxLines = 1).size.width
                start + with(density) { width.toDp() } / 2
            }
        }
        val fitScale = maxWidth / ReferenceBadgeWidth
        val scale = if (lineX == null) fitScale else maxOf(fitScale, maxWidth / (lineX * 2))
        val lineY: Dp? = when (field) {
            null -> null
            BadgeField.Email -> cardHeight - EmailLineFromBottom
            BadgeField.StudentNumber, BadgeField.FiscalCode -> StudentNumberLineY
        }
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .then(if (lineY == null) Modifier.height(cardHeight * scale) else Modifier.fillMaxSize()),
            contentAlignment = Alignment.Center,
        ) {
            Box(
                modifier = Modifier
                    .requiredSize(ReferenceBadgeWidth, cardHeight)
                    .graphicsLayer {
                        scaleX = scale
                        scaleY = scale
                        if (lineY != null) translationY = -(lineY - cardHeight / 2).toPx() * scale
                        if (lineX != null) translationX = -(lineX - ReferenceBadgeWidth / 2).toPx() * scale
                    },
            ) {
                if (field == BadgeField.Email) {
                    StaticStudentCardBack(account = account, theme = theme, modifier = Modifier.fillMaxSize())
                } else {
                    StaticStudentCard(account = account, career = career, theme = theme, modifier = Modifier.fillMaxSize())
                }
            }
        }
    }
}

/** The badge's back as a still card, for the email strip. */
@Composable
fun StaticStudentCardBack(
    account: Account?,
    modifier: Modifier = Modifier,
    theme: BadgeCardTheme = BadgeCardTheme.Default,
) {
    CardFace(
        designKey = theme,
        isWhiteForKey = { key -> (key as? BadgeCardTheme) == BadgeCardTheme.White },
        modifier = modifier,
        isChromatic = true,
    ) { _, _, white, haze ->
        BadgeBack(
            account = account,
            textColor = if (white) BadgeWhiteDrawableColor else OnBackgroundColor,
            whiteBadge = white,
            hazeState = haze,
            badgeParallax = false,
            showEmailLabel = false,
        )
    }
}

/** Width of the badge on the profile, which its fixed-dp art is laid out for. */
private val ReferenceBadgeWidth = 380.dp

/** Left edge of the front's text column, and of the back's email. */
private val FrontLineStart = 40.dp
private val BackLineStart = 24.dp

/** Centre of the matricola line on the front, from the top of the card. */
private val StudentNumberLineY = 198.dp

/** Centre of the email line on the back, from the bottom of the card. */
private val EmailLineFromBottom = 26.dp

private fun previewAccount(): Pair<Account, Career> {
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
        id = CareerId(123456L),
        enrollmentTraitId = 1L,
        programId = 1L,
        easyStaffProgramCode = null,
        academicYearEnrollmentId = 1L,
        studentNumber = "894512",
        description = "Informatica",
        academicYear = 2025,
        status = CareerStatus.ACTIVE,
    )
    return account to career
}

@Preview(name = "Search badge, full and strips", showBackground = true, backgroundColor = PreviewBgLowest)
@Composable
private fun SearchStudentBadgePreview() {
    val (account, career) = previewAccount()
    BicoccaTheme(dark = true) {
        Column(modifier = Modifier.width(330.dp).padding(12.dp)) {
            SearchStudentBadge(account, career, BadgeCardTheme.Default, field = null)
            Spacer(Modifier.height(12.dp))
            listOf(BadgeField.StudentNumber, BadgeField.Email).forEach { field ->
                Box(Modifier.fillMaxWidth().height(50.dp).clip(RoundedCornerShape(14.dp))) {
                    SearchStudentBadge(account, career, BadgeCardTheme.Default, field = field)
                }
                Spacer(Modifier.height(12.dp))
            }
        }
    }
}
