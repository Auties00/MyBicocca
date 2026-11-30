package it.attendance100.mybicocca.ui.screen.onboarding.component

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.absoluteOffset
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentSize
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.CornerSize
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.PersonOutline
import androidx.compose.material.icons.outlined.PhotoCamera
import androidx.compose.material.icons.outlined.School
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ColorMatrix
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import dev.chrisbanes.haze.HazeState
import dev.chrisbanes.haze.hazeEffect
import dev.chrisbanes.haze.hazeSource
import dev.chrisbanes.haze.materials.ExperimentalHazeMaterialsApi
import dev.chrisbanes.haze.materials.HazeMaterials
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.LocalIsTestEnvironment
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.screen.onboarding.AccountSetupStage
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingMode
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingUiState
import it.attendance100.mybicocca.ui.screen.onboarding.ProfileCardDraft
import it.attendance100.mybicocca.ui.screen.onboarding.ProfileFieldSource
import it.attendance100.mybicocca.ui.screen.profile.component.CreditCardAspectRatio
import it.attendance100.mybicocca.ui.screen.profile.component.DitheredTexture
import it.attendance100.mybicocca.ui.theme.BadgeCardColorDark
import it.attendance100.mybicocca.ui.theme.BadgeCardColorLight
import it.attendance100.mybicocca.ui.theme.BadgeSignatureBoxColorRed
import it.attendance100.mybicocca.ui.theme.BadgeSignatureBoxColorRed2
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import it.attendance100.mybicocca.ui.theme.OnBackgroundColor
import java.util.Locale
import kotlin.math.cos
import kotlin.math.sin

private val ChromaticOverlayColors = listOf(
    Color.Magenta.copy(alpha = 0.12f),
    Color.Cyan.copy(alpha = 0.12f),
    Color.Yellow.copy(alpha = 0.12f),
    Color(0xFFFFC0CB).copy(alpha = 0.12f),
    Color.Transparent,
)

private val PartialChromaticOverlayColors = listOf(
    Color.Cyan.copy(alpha = 0.12f),
    Color.Transparent,
    Color.Magenta.copy(alpha = 0.12f),
)

private enum class CardFocusTarget {
    FirstName,
    LastName,
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun AccountSetupCardPage(
    state: OnboardingUiState,
    applySystemBarPadding: Boolean,
    onBack: (() -> Unit)?,
    leadingIsClose: Boolean,
    onSelectStage: (AccountSetupStage) -> Unit,
    onFirstNameSourceChange: (ProfileFieldSource) -> Unit,
    onCustomFirstNameChange: (String) -> Unit,
    onLastNameSourceChange: (ProfileFieldSource) -> Unit,
    onCustomLastNameChange: (String) -> Unit,
    onPhotoSourceChange: (ProfileFieldSource) -> Unit,
    onCustomPhotoPicked: (String?) -> Unit,
    onEmailChange: (String) -> Unit,
    onNext: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val stage = state.accountSetupStage
    val card = state.profileCard
    val haptic = rememberHapticManager()
    val focusManager = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current

    val firstNameFocus = remember { FocusRequester() }
    val lastNameFocus = remember { FocusRequester() }
    val emailFocus = remember { FocusRequester() }
    var pendingFocus by remember { mutableStateOf<CardFocusTarget?>(null) }

    val photoPicker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickVisualMedia(),
    ) { uri ->
        onCustomPhotoPicked(uri?.toString())
    }

    val launchPhotoPicker: () -> Unit = {
        focusManager.clearFocus()
        photoPicker.launch(
            PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly),
        )
    }

    LaunchedEffect(pendingFocus, stage, card.firstNameSource, card.lastNameSource) {
        when (pendingFocus) {
            CardFocusTarget.FirstName -> {
                if (stage == AccountSetupStage.Front && card.firstNameSource == ProfileFieldSource.Custom) {
                    firstNameFocus.requestFocus()
                    keyboard?.show()
                    pendingFocus = null
                }
            }
            CardFocusTarget.LastName -> {
                if (stage == AccountSetupStage.Front && card.lastNameSource == ProfileFieldSource.Custom) {
                    lastNameFocus.requestFocus()
                    keyboard?.show()
                    pendingFocus = null
                }
            }
            null -> Unit
        }
    }

    LaunchedEffect(stage) {
        focusManager.clearFocus()
        keyboard?.hide()
    }

    val cardHero: @Composable () -> Unit = {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 18.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            EditableBicoccaBadgeCard(
                stage = stage,
                card = card,
                emailInput = state.emailInput,
                emailError = state.emailError,
                firstNameFocus = firstNameFocus,
                lastNameFocus = lastNameFocus,
                emailFocus = emailFocus,
                onTapFirstNameEsse3 = {
                    haptic.tap()
                    pendingFocus = CardFocusTarget.FirstName
                    onFirstNameSourceChange(ProfileFieldSource.Custom)
                },
                onCustomFirstNameChange = onCustomFirstNameChange,
                onTapLastNameEsse3 = {
                    haptic.tap()
                    pendingFocus = CardFocusTarget.LastName
                    onLastNameSourceChange(ProfileFieldSource.Custom)
                },
                onCustomLastNameChange = onCustomLastNameChange,
                onPickPhoto = {
                    haptic.tap()
                    launchPhotoPicker()
                },
                onEmailChange = onEmailChange,
                onSubmitFront = onNext,
                onSubmitEmail = onNext,
                modifier = Modifier
                    .fillMaxWidth()
                    .widthIn(max = 380.dp),
            )

            FaceIndicatorPill(
                stage = stage,
                canSelectBack = card.isFrontValid,
                onSelectStage = { target ->
                    if (target != stage) {
                        haptic.tap()
                        onSelectStage(target)
                    }
                },
            )
        }
    }

    val stageCopyAndControls: @Composable () -> Unit = {
        AccountSetupStageControls(
            mode = state.mode,
            stage = stage,
            card = card,
            emailError = state.emailError,
            onFirstNameSourceChange = { source ->
                haptic.feather()
                if (source == ProfileFieldSource.Custom) {
                    pendingFocus = CardFocusTarget.FirstName
                } else {
                    focusManager.clearFocus()
                }
                onFirstNameSourceChange(source)
            },
            onLastNameSourceChange = { source ->
                haptic.feather()
                if (source == ProfileFieldSource.Custom) {
                    pendingFocus = CardFocusTarget.LastName
                } else {
                    focusManager.clearFocus()
                }
                onLastNameSourceChange(source)
            },
            onPhotoSelectEsse3 = {
                haptic.feather()
                onPhotoSourceChange(ProfileFieldSource.Esse3)
            },
            onPhotoSelectCustom = {
                haptic.feather()
                launchPhotoPicker()
            },
        )
    }

    val primaryEnabled = when (stage) {
        AccountSetupStage.Front -> card.isFrontValid
        AccountSetupStage.Back -> state.emailInput.isNotBlank()
    }

    val bottomDock: @Composable () -> Unit = {
        OnboardingBottomActionDock(
            applySystemBarPadding = applySystemBarPadding,
            modifier = Modifier.widthIn(max = 460.dp),
        ) {
            OnboardingSegmentedActionRow(
                primaryText = stringResource(R.string.onboarding_account_cta),
                primaryEnabled = primaryEnabled,
                primaryTestTag = OnboardingTestTags.ACCOUNT_CONTINUE,
                onPrimaryClick = {
                    focusManager.clearFocus()
                    keyboard?.hide()
                    onNext()
                },
                onBack = onBack,
                leadingIsClose = leadingIsClose,
            )
        }
    }

    // Single stable layout tree per viewport width so opening the IME never recreates inline fields.
    BoxWithConstraints(modifier = modifier.fillMaxSize()) {
        if (maxWidth >= 600.dp) {
            Row(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 28.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.spacedBy(28.dp),
            ) {
                OnboardingHeroCard(
                    modifier = Modifier
                        .weight(0.5f)
                        .fillMaxHeight()
                        .then(if (applySystemBarPadding) Modifier.navigationBarsPadding() else Modifier)
                        .padding(bottom = 12.dp),
                ) {
                    cardHero()
                }
                Column(
                    modifier = Modifier
                        .weight(0.5f)
                        .fillMaxHeight(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .fillMaxWidth()
                            .verticalScroll(rememberScrollState()),
                        contentAlignment = Alignment.Center,
                    ) {
                        Box(modifier = Modifier.widthIn(max = 420.dp)) {
                            stageCopyAndControls()
                        }
                    }
                    bottomDock()
                }
            }
        } else {
            Column(
                modifier = Modifier.fillMaxSize(),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Column(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxWidth()
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = 24.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Surface(
                        shape = HeroCardShape,
                        color = MaterialTheme.colorScheme.surfaceContainerLow,
                        modifier = Modifier
                            .padding(top = 4.dp)
                            .fillMaxWidth()
                            .widthIn(max = 440.dp),
                    ) {
                        cardHero()
                    }
                    Spacer(Modifier.height(22.dp))
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .widthIn(max = 420.dp),
                    ) {
                        stageCopyAndControls()
                    }
                    Spacer(Modifier.height(12.dp))
                }
                bottomDock()
            }
        }
    }
}

@Composable
private fun EditableBicoccaBadgeCard(
    stage: AccountSetupStage,
    card: ProfileCardDraft,
    emailInput: String,
    emailError: Boolean,
    firstNameFocus: FocusRequester,
    lastNameFocus: FocusRequester,
    emailFocus: FocusRequester,
    onTapFirstNameEsse3: () -> Unit,
    onCustomFirstNameChange: (String) -> Unit,
    onTapLastNameEsse3: () -> Unit,
    onCustomLastNameChange: (String) -> Unit,
    onPickPhoto: () -> Unit,
    onEmailChange: (String) -> Unit,
    onSubmitFront: () -> Unit,
    onSubmitEmail: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val density = LocalDensity.current
    val context = LocalContext.current
    val haptics = rememberHapticManager()
    val hazeState = remember { HazeState() }
    val dark = LocalDarkTheme.current
    val isTest = LocalIsTestEnvironment.current
    val isPreview = LocalInspectionMode.current

    val rotationY = remember { Animatable(if (stage == AccountSetupStage.Back) 180f else 0f) }

    LaunchedEffect(stage) {
        val target = if (stage == AccountSetupStage.Back) 180f else 0f
        if (rotationY.value == target) return@LaunchedEffect
        var crossedMidpoint = false
        val start = rotationY.value
        rotationY.animateTo(
            targetValue = target,
            animationSpec = tween(durationMillis = 540, easing = FastOutSlowInEasing),
        ) {
            if (!crossedMidpoint && ((start < 90f && value >= 90f) || (start > 90f && value <= 90f))) {
                crossedMidpoint = true
                haptics.feather()
            }
        }
    }

    var tiltX by remember { mutableFloatStateOf(0f) }
    var tiltY by remember { mutableFloatStateOf(0f) }

    if (!isTest && !isPreview) {
        DisposableEffect(Unit) {
            val sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
            val sensor = sensorManager.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)
            val listener = object : SensorEventListener {
                override fun onSensorChanged(event: SensorEvent) {
                    val rotationMatrix = FloatArray(9)
                    SensorManager.getRotationMatrixFromVector(rotationMatrix, event.values)
                    val orientation = FloatArray(3)
                    SensorManager.getOrientation(rotationMatrix, orientation)
                    val pitch = orientation[1]
                    val roll = orientation[2]
                    if (!pitch.isFinite() || !roll.isFinite()) return
                    tiltY = -(pitch / 2.5f).coerceIn(-1f, 1f)
                    tiltX = (roll / 2.5f).coerceIn(-1f, 1f)
                }

                override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
            }
            if (sensor != null) {
                sensorManager.registerListener(listener, sensor, SensorManager.SENSOR_DELAY_UI)
            }
            onDispose { sensorManager.unregisterListener(listener) }
        }
    }

    val isBack = rotationY.value > 90f
    val touchX = 0.5f + tiltX
    val touchY = 0.5f + tiltY
    val cardColor = if (dark) BadgeCardColorDark else BadgeCardColorLight
    val cardShape = RoundedCornerShape(20.dp)

    Box(
        modifier = modifier
            .graphicsLayer {
                this.rotationY = rotationY.value
                cameraDistance = 12f * density.density
            },
        contentAlignment = Alignment.Center,
    ) {
        Card(
            shape = cardShape,
            colors = CardDefaults.cardColors(containerColor = cardColor),
            elevation = CardDefaults.cardElevation(defaultElevation = 8.dp),
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(CreditCardAspectRatio)
                .then(if (isBack) Modifier.graphicsLayer { this.rotationY = 180f } else Modifier)
                .hazeSource(state = hazeState)
                .drawWithContent {
                    drawContent()
                    val gradient1 = Brush.linearGradient(
                        colors = ChromaticOverlayColors,
                        start = Offset.Zero,
                        end = Offset(x = size.width * 0.75f, y = size.height * 0.75f),
                    )
                    drawRect(brush = gradient1, size = size, blendMode = BlendMode.Multiply)

                    val angle = (touchX - 0.5f) * 3.14f * 2f
                    val gradient2 = Brush.linearGradient(
                        colors = PartialChromaticOverlayColors,
                        start = Offset(
                            x = size.width * touchX - cos(angle) * size.width * 0.5f,
                            y = size.height * touchY - sin(angle) * size.height * 0.5f,
                        ),
                        end = Offset(
                            x = size.width * touchX + cos(angle) * size.width * 0.5f,
                            y = size.height * touchY + sin(angle) * size.height * 0.5f,
                        ),
                    )
                    drawRect(brush = gradient2, size = size, blendMode = BlendMode.Multiply)
                },
        ) {
            if (isBack) {
                EditableBadgeBack(
                    card = card,
                    emailInput = emailInput,
                    emailError = emailError,
                    emailFocus = emailFocus,
                    touchX = touchX,
                    touchY = touchY,
                    hazeState = hazeState,
                    onPickPhoto = onPickPhoto,
                    onEmailChange = onEmailChange,
                    onSubmitEmail = onSubmitEmail,
                )
            } else {
                EditableBadgeFront(
                    card = card,
                    firstNameFocus = firstNameFocus,
                    lastNameFocus = lastNameFocus,
                    touchX = touchX,
                    touchY = touchY,
                    onTapFirstNameEsse3 = onTapFirstNameEsse3,
                    onCustomFirstNameChange = onCustomFirstNameChange,
                    onTapLastNameEsse3 = onTapLastNameEsse3,
                    onCustomLastNameChange = onCustomLastNameChange,
                    onSubmitFront = onSubmitFront,
                )
            }
        }
    }
}

@Composable
private fun EditableBadgeFront(
    card: ProfileCardDraft,
    firstNameFocus: FocusRequester,
    lastNameFocus: FocusRequester,
    touchX: Float,
    touchY: Float,
    onTapFirstNameEsse3: () -> Unit,
    onCustomFirstNameChange: (String) -> Unit,
    onTapLastNameEsse3: () -> Unit,
    onCustomLastNameChange: (String) -> Unit,
    onSubmitFront: () -> Unit,
) {
    val keyboard = LocalSoftwareKeyboardController.current
    val movementCoeff = 26

    Box(modifier = Modifier.fillMaxSize()) {
        DitheredTexture()

        Image(
            painter = painterResource(R.drawable.logo_mono),
            contentDescription = null,
            modifier = Modifier
                .wrapContentSize()
                .size(600.dp)
                .scale(1.6f)
                .rotate(7.5f)
                .absoluteOffset(
                    x = (43 + (-touchX + 0.5f) * movementCoeff).dp,
                    y = (30 + (-touchY + 0.5f) * (movementCoeff / 2.5f)).dp,
                )
                .alpha(0.18f),
            colorFilter = ColorFilter.lighting(OnBackgroundColor, OnBackgroundColor),
        )

        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 22.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.End,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(
                    horizontalAlignment = Alignment.End,
                    verticalArrangement = Arrangement.spacedBy(1.dp),
                ) {
                    Text(
                        text = stringResource(R.string.badge_university),
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Medium,
                        color = OnBackgroundColor,
                    )
                    Image(
                        painter = painterResource(R.drawable.text),
                        contentDescription = null,
                        contentScale = ContentScale.Fit,
                        modifier = Modifier
                            .width(86.dp)
                            .height(17.dp),
                        colorFilter = ColorFilter.lighting(OnBackgroundColor, OnBackgroundColor),
                    )
                }
                Spacer(Modifier.width(4.dp))
                Image(
                    painter = painterResource(R.drawable.logo_mono),
                    contentDescription = null,
                    modifier = Modifier.size(66.dp),
                    colorFilter = ColorFilter.lighting(OnBackgroundColor, OnBackgroundColor),
                )
            }

            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Image(
                    painter = painterResource(R.drawable.chip1),
                    contentDescription = null,
                    modifier = Modifier
                        .width(46.dp)
                        .height(37.dp)
                        .clip(RoundedCornerShape(CornerSize(7.dp))),
                    colorFilter = ColorFilter.tint(Color(0xFFFFAD42), blendMode = BlendMode.Multiply),
                )
                Icon(
                    painter = painterResource(R.drawable.contactless),
                    contentDescription = null,
                    modifier = Modifier.size(24.dp),
                    tint = OnBackgroundColor,
                )
            }

            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    CardInlineNameSlot(
                        source = card.firstNameSource,
                        value = card.customFirstName,
                        esse3Label = stringResource(R.string.onboarding_account_card_first_name_esse3),
                        placeholder = stringResource(R.string.onboarding_account_card_first_name_placeholder),
                        focusRequester = firstNameFocus,
                        imeAction = if (card.lastNameSource == ProfileFieldSource.Custom) {
                            ImeAction.Next
                        } else {
                            ImeAction.Done
                        },
                        onImeAction = {
                            if (card.lastNameSource == ProfileFieldSource.Custom) {
                                lastNameFocus.requestFocus()
                            } else {
                                keyboard?.hide()
                                if (card.isFrontValid) onSubmitFront()
                            }
                        },
                        onTapEsse3 = onTapFirstNameEsse3,
                        onValueChange = onCustomFirstNameChange,
                        testTag = OnboardingTestTags.ACCOUNT_FIRST_NAME,
                        modifier = Modifier.weight(1f),
                    )
                    CardInlineNameSlot(
                        source = card.lastNameSource,
                        value = card.customLastName,
                        esse3Label = stringResource(R.string.onboarding_account_card_last_name_esse3),
                        placeholder = stringResource(R.string.onboarding_account_card_last_name_placeholder),
                        focusRequester = lastNameFocus,
                        imeAction = ImeAction.Done,
                        onImeAction = {
                            keyboard?.hide()
                            if (card.isFrontValid) onSubmitFront()
                        },
                        onTapEsse3 = onTapLastNameEsse3,
                        onValueChange = onCustomLastNameChange,
                        testTag = OnboardingTestTags.ACCOUNT_LAST_NAME,
                        modifier = Modifier.weight(1f),
                    )
                }

                Text(
                    text = stringResource(R.string.onboarding_account_card_matricola_esse3),
                    color = OnBackgroundColor.copy(alpha = 0.72f),
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Medium,
                    letterSpacing = 1.4.sp,
                )
            }
        }
    }
}

@Composable
private fun CardInlineNameSlot(
    source: ProfileFieldSource,
    value: String,
    esse3Label: String,
    placeholder: String,
    focusRequester: FocusRequester,
    imeAction: ImeAction,
    onImeAction: () -> Unit,
    onTapEsse3: () -> Unit,
    onValueChange: (String) -> Unit,
    testTag: String,
    modifier: Modifier = Modifier,
) {
    val keyboard = LocalSoftwareKeyboardController.current
    var focused by remember { mutableStateOf(false) }
    val slotShape = RoundedCornerShape(10.dp)
    val interactionSource = remember { MutableInteractionSource() }

    if (source == ProfileFieldSource.Esse3) {
        Row(
            modifier = modifier
                .clip(slotShape)
                .background(Color.White.copy(alpha = 0.14f))
                .border(1.dp, Color.White.copy(alpha = 0.28f), slotShape)
                .clickable(onClick = onTapEsse3)
                .padding(horizontal = 10.dp, vertical = 7.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            Icon(
                imageVector = Icons.Outlined.School,
                contentDescription = null,
                tint = OnBackgroundColor.copy(alpha = 0.85f),
                modifier = Modifier.size(13.dp),
            )
            Text(
                text = esse3Label,
                color = OnBackgroundColor.copy(alpha = 0.9f),
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold,
                letterSpacing = 0.8.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    } else {
        Box(
            modifier = modifier
                .clip(slotShape)
                .background(Color.White.copy(alpha = if (focused) 0.24f else 0.18f))
                .border(
                    width = if (focused) 1.5.dp else 1.dp,
                    color = if (focused) OnBackgroundColor else Color.White.copy(alpha = 0.45f),
                    shape = slotShape,
                )
                .clickable(
                    interactionSource = interactionSource,
                    indication = null,
                ) {
                    focusRequester.requestFocus()
                    keyboard?.show()
                }
                .padding(horizontal = 10.dp, vertical = 6.dp),
            contentAlignment = Alignment.CenterStart,
        ) {
            BasicTextField(
                value = value,
                onValueChange = onValueChange,
                singleLine = true,
                textStyle = TextStyle(
                    color = OnBackgroundColor,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = 1.2.sp,
                ),
                cursorBrush = SolidColor(OnBackgroundColor),
                keyboardOptions = KeyboardOptions(
                    capitalization = KeyboardCapitalization.Words,
                    imeAction = imeAction,
                ),
                keyboardActions = KeyboardActions(
                    onNext = { onImeAction() },
                    onDone = { onImeAction() },
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .focusRequester(focusRequester)
                    .onFocusChanged { focused = it.isFocused }
                    .testTag(testTag),
                decorationBox = { innerTextField ->
                    if (value.isEmpty()) {
                        Text(
                            text = placeholder,
                            color = OnBackgroundColor.copy(alpha = 0.55f),
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            letterSpacing = 1.sp,
                            maxLines = 1,
                        )
                    }
                    innerTextField()
                },
            )
        }
    }
}

@OptIn(ExperimentalHazeMaterialsApi::class)
@Composable
private fun EditableBadgeBack(
    card: ProfileCardDraft,
    emailInput: String,
    emailError: Boolean,
    emailFocus: FocusRequester,
    touchX: Float,
    touchY: Float,
    hazeState: HazeState,
    onPickPhoto: () -> Unit,
    onEmailChange: (String) -> Unit,
    onSubmitEmail: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val keyboard = LocalSoftwareKeyboardController.current
    val signatureFont = remember {
        FontFamily(Font(R.font.mrs_saint_delafield_regular, FontWeight.Medium))
    }
    val grayscale = remember { ColorMatrix().apply { setToSaturation(0f) } }
    val movementCoeff = 26
    var emailFocused by remember { mutableStateOf(false) }
    val emailInteraction = remember { MutableInteractionSource() }

    val signatureText = card.customDisplayName?.toBadgeTitleCase()
        ?: stringResource(R.string.onboarding_account_card_signature_placeholder)
    val signatureMuted = card.customDisplayName == null

    Box(modifier = Modifier.fillMaxSize()) {
        DitheredTexture()

        Image(
            painter = painterResource(R.drawable.logo_mono),
            contentDescription = null,
            modifier = Modifier
                .wrapContentSize()
                .size(180.dp)
                .rotate(-7.5f)
                .absoluteOffset(
                    x = (-50 + (-touchX + 0.5f) * (movementCoeff * 1.5f)).dp,
                    y = (76 + (-touchY + 0.5f) * (movementCoeff * 0.5f)).dp,
                )
                .alpha(0.18f),
            colorFilter = ColorFilter.lighting(OnBackgroundColor, OnBackgroundColor),
        )
        Image(
            painter = painterResource(R.drawable.logo_mono),
            contentDescription = null,
            modifier = Modifier
                .wrapContentSize()
                .size(64.dp)
                .absoluteOffset(
                    x = (103 + (-touchX + 0.5f) * (movementCoeff * 2.2f)).dp,
                    y = (118 + (-touchY + 0.5f) * movementCoeff).dp,
                )
                .rotate(20f)
                .alpha(0.12f),
            colorFilter = ColorFilter.lighting(OnBackgroundColor, OnBackgroundColor),
        )

        Column(
            modifier = Modifier.fillMaxSize(),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Box(
                modifier = Modifier
                    .padding(top = 16.dp)
                    .hazeEffect(state = hazeState, style = HazeMaterials.regular())
                    .fillMaxWidth()
                    .height(34.dp)
                    .background(Color.Black.copy(alpha = 0.92f)),
            )

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Column(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(3.dp),
                ) {
                    Text(
                        text = stringResource(R.string.badge_signature),
                        color = OnBackgroundColor.copy(alpha = 0.9f),
                        fontSize = 9.sp,
                        fontWeight = FontWeight.Medium,
                    )
                    Box(
                        contentAlignment = Alignment.CenterStart,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(34.dp)
                            .hazeEffect(state = hazeState, style = HazeMaterials.regular())
                            .background(BadgeSignatureBoxColorRed),
                    ) {
                        Column(
                            modifier = Modifier
                                .fillMaxSize()
                                .padding(vertical = 4.dp),
                            verticalArrangement = Arrangement.SpaceBetween,
                        ) {
                            repeat(3) {
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(6.dp)
                                        .background(BadgeSignatureBoxColorRed2),
                                )
                            }
                        }
                        BasicText(
                            modifier = Modifier
                                .offset(y = 1.dp)
                                .padding(horizontal = 8.dp),
                            text = signatureText,
                            style = LocalTextStyle.current.copy(
                                fontSize = 24.sp,
                                color = Color.Black.copy(alpha = if (signatureMuted) 0.45f else 0.92f),
                                lineHeight = 14.sp,
                                fontFamily = signatureFont,
                            ),
                            softWrap = false,
                            maxLines = 1,
                            autoSize = TextAutoSize.StepBased(
                                stepSize = 0.5.sp,
                                maxFontSize = 30.sp,
                                minFontSize = 14.sp,
                            ),
                        )
                    }
                }

                val photoShape = RoundedCornerShape(8.dp)
                val showCustomPhoto = card.photoSource == ProfileFieldSource.Custom && card.customPhotoUri != null
                Box(
                    modifier = Modifier
                        .height(64.dp)
                        .aspectRatio(3f / 4f)
                        .clip(photoShape)
                        .background(Color.Black.copy(alpha = 0.28f))
                        .border(1.dp, Color.White.copy(alpha = 0.48f), photoShape)
                        .clickable(onClick = onPickPhoto)
                        .testTag(OnboardingTestTags.ACCOUNT_PHOTO),
                    contentAlignment = Alignment.Center,
                ) {
                    if (showCustomPhoto) {
                        AsyncImage(
                            model = card.customPhotoUri,
                            contentDescription = stringResource(R.string.badge_photo),
                            contentScale = ContentScale.Crop,
                            colorFilter = ColorFilter.colorMatrix(grayscale),
                            modifier = Modifier.fillMaxSize(),
                        )
                    } else {
                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(2.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.PersonOutline,
                                contentDescription = stringResource(R.string.badge_photo),
                                tint = OnBackgroundColor.copy(alpha = 0.85f),
                                modifier = Modifier.size(20.dp),
                            )
                            Text(
                                text = stringResource(R.string.onboarding_account_card_photo_esse3),
                                color = OnBackgroundColor.copy(alpha = 0.85f),
                                fontSize = 8.sp,
                                fontWeight = FontWeight.Bold,
                                letterSpacing = 0.6.sp,
                            )
                        }
                    }

                    Box(
                        modifier = Modifier
                            .align(Alignment.BottomEnd)
                            .padding(3.dp)
                            .size(18.dp)
                            .clip(CircleShape)
                            .background(scheme.surface),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.PhotoCamera,
                            contentDescription = null,
                            tint = scheme.primary,
                            modifier = Modifier.size(11.dp),
                        )
                    }
                }
            }

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(start = 16.dp, end = 16.dp, bottom = 12.dp),
                verticalArrangement = Arrangement.spacedBy(3.dp),
            ) {
                Text(
                    text = stringResource(R.string.badge_email),
                    color = OnBackgroundColor.copy(alpha = 0.9f),
                    fontSize = 9.sp,
                    fontWeight = FontWeight.Medium,
                )

                val emailShape = RoundedCornerShape(10.dp)
                val borderColor = when {
                    emailError -> scheme.errorContainer
                    emailFocused -> OnBackgroundColor
                    else -> Color.White.copy(alpha = 0.38f)
                }

                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(emailShape)
                        .background(Color.White.copy(alpha = if (emailFocused) 0.24f else 0.16f))
                        .border(
                            width = if (emailFocused || emailError) 1.5.dp else 1.dp,
                            color = borderColor,
                            shape = emailShape,
                        )
                        .clickable(
                            interactionSource = emailInteraction,
                            indication = null,
                        ) {
                            emailFocus.requestFocus()
                            keyboard?.show()
                        }
                        .padding(horizontal = 10.dp, vertical = 7.dp),
                    contentAlignment = Alignment.CenterStart,
                ) {
                    BasicTextField(
                        value = emailInput,
                        onValueChange = onEmailChange,
                        singleLine = true,
                        textStyle = TextStyle(
                            color = OnBackgroundColor,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                        ),
                        cursorBrush = SolidColor(OnBackgroundColor),
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.Email,
                            imeAction = ImeAction.Done,
                        ),
                        keyboardActions = KeyboardActions(
                            onDone = {
                                keyboard?.hide()
                                onSubmitEmail()
                            },
                        ),
                        modifier = Modifier
                            .fillMaxWidth()
                            .focusRequester(emailFocus)
                            .onFocusChanged { emailFocused = it.isFocused }
                            .testTag(OnboardingTestTags.ACCOUNT_EMAIL)
                            .semantics { contentType = ContentType.EmailAddress },
                        decorationBox = { innerTextField ->
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Box(
                                    modifier = Modifier.weight(1f, fill = false),
                                    contentAlignment = Alignment.CenterStart,
                                ) {
                                    if (emailInput.isEmpty()) {
                                        Text(
                                            text = stringResource(R.string.onboarding_account_email_placeholder),
                                            color = OnBackgroundColor.copy(alpha = 0.55f),
                                            fontSize = 13.sp,
                                            fontWeight = FontWeight.Medium,
                                            maxLines = 1,
                                        )
                                    }
                                    innerTextField()
                                }
                                if ('@' !in emailInput) {
                                    Text(
                                        text = "@${OnboardingUiState.CAMPUS_DOMAIN}",
                                        color = OnBackgroundColor.copy(alpha = 0.85f),
                                        fontSize = 13.sp,
                                        fontWeight = FontWeight.Medium,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                            }
                        },
                    )
                }
            }
        }
    }
}

@Composable
private fun FaceIndicatorPill(
    stage: AccountSetupStage,
    canSelectBack: Boolean,
    onSelectStage: (AccountSetupStage) -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = Modifier
            .clip(CircleShape)
            .background(scheme.surfaceContainerHigh)
            .padding(3.dp),
        horizontalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        SourceSegmentChip(
            text = stringResource(R.string.onboarding_account_face_front),
            selected = stage == AccountSetupStage.Front,
            onClick = { onSelectStage(AccountSetupStage.Front) },
        )
        SourceSegmentChip(
            text = stringResource(R.string.onboarding_account_face_back),
            selected = stage == AccountSetupStage.Back,
            enabled = canSelectBack || stage == AccountSetupStage.Back,
            onClick = { onSelectStage(AccountSetupStage.Back) },
        )
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun AccountSetupStageControls(
    mode: OnboardingMode,
    stage: AccountSetupStage,
    card: ProfileCardDraft,
    emailError: Boolean,
    onFirstNameSourceChange: (ProfileFieldSource) -> Unit,
    onLastNameSourceChange: (ProfileFieldSource) -> Unit,
    onPhotoSelectEsse3: () -> Unit,
    onPhotoSelectCustom: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme

    AnimatedContent(
        targetState = stage,
        transitionSpec = { fadeIn(tween(240)) togetherWith fadeOut(tween(180)) },
        label = "account_stage_controls",
    ) { currentStage ->
        Column(
            modifier = Modifier.fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(
                    text = when {
                        currentStage == AccountSetupStage.Back ->
                            stringResource(R.string.onboarding_account_back_title)
                        mode == OnboardingMode.AddAccount ->
                            stringResource(R.string.onboarding_account_title_add)
                        else ->
                            stringResource(R.string.onboarding_account_title)
                    },
                    style = MaterialTheme.typography.headlineSmallEmphasized,
                    fontWeight = FontWeight.Bold,
                    color = scheme.onSurface,
                    textAlign = TextAlign.Center,
                )
                Text(
                    text = if (currentStage == AccountSetupStage.Front) {
                        stringResource(R.string.onboarding_account_body)
                    } else {
                        stringResource(R.string.onboarding_account_back_body)
                    },
                    style = MaterialTheme.typography.bodyMedium,
                    color = scheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.widthIn(max = 360.dp),
                )
            }

            if (currentStage == AccountSetupStage.Front) {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    CardSourceToggleRow(
                        label = stringResource(R.string.onboarding_account_field_first_name),
                        esse3Label = stringResource(R.string.onboarding_account_source_esse3),
                        customLabel = stringResource(R.string.onboarding_account_source_custom),
                        selected = card.firstNameSource,
                        onSelectEsse3 = { onFirstNameSourceChange(ProfileFieldSource.Esse3) },
                        onSelectCustom = { onFirstNameSourceChange(ProfileFieldSource.Custom) },
                    )
                    CardSourceToggleRow(
                        label = stringResource(R.string.onboarding_account_field_last_name),
                        esse3Label = stringResource(R.string.onboarding_account_source_esse3),
                        customLabel = stringResource(R.string.onboarding_account_source_custom),
                        selected = card.lastNameSource,
                        onSelectEsse3 = { onLastNameSourceChange(ProfileFieldSource.Esse3) },
                        onSelectCustom = { onLastNameSourceChange(ProfileFieldSource.Custom) },
                    )
                }
            } else {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    CardSourceToggleRow(
                        label = stringResource(R.string.onboarding_account_field_photo),
                        esse3Label = stringResource(R.string.onboarding_account_source_esse3),
                        customLabel = if (card.customPhotoUri != null) {
                            stringResource(R.string.onboarding_account_photo_change)
                        } else {
                            stringResource(R.string.onboarding_account_photo_pick)
                        },
                        selected = card.photoSource,
                        onSelectEsse3 = onPhotoSelectEsse3,
                        onSelectCustom = onPhotoSelectCustom,
                    )

                    if (emailError) {
                        Surface(
                            shape = CircleShape,
                            color = scheme.errorContainer,
                        ) {
                            Text(
                                text = stringResource(R.string.onboarding_account_email_error),
                                style = MaterialTheme.typography.labelMedium,
                                fontWeight = FontWeight.Medium,
                                color = scheme.onErrorContainer,
                                modifier = Modifier.padding(horizontal = 14.dp, vertical = 7.dp),
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CardSourceToggleRow(
    label: String,
    esse3Label: String,
    customLabel: String,
    selected: ProfileFieldSource,
    onSelectEsse3: () -> Unit,
    onSelectCustom: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = RoundedCornerShape(20.dp),
        color = scheme.surfaceContainerLow,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 16.dp, end = 8.dp, top = 8.dp, bottom = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(
                text = label,
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.SemiBold,
                color = scheme.onSurface,
                modifier = Modifier.weight(1f),
            )
            Row(
                modifier = Modifier
                    .clip(CircleShape)
                    .background(scheme.surfaceContainerHigh)
                    .padding(3.dp),
                horizontalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                SourceSegmentChip(
                    text = esse3Label,
                    selected = selected == ProfileFieldSource.Esse3,
                    onClick = onSelectEsse3,
                )
                SourceSegmentChip(
                    text = customLabel,
                    selected = selected == ProfileFieldSource.Custom,
                    onClick = onSelectCustom,
                )
            }
        }
    }
}

@Composable
private fun SourceSegmentChip(
    text: String,
    selected: Boolean,
    onClick: () -> Unit,
    enabled: Boolean = true,
) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val selectedBg = if (dark) scheme.primaryContainer else scheme.primary
    val selectedFg = if (dark) scheme.onPrimaryContainer else scheme.onPrimary

    val background by animateColorAsState(
        targetValue = if (selected) selectedBg else Color.Transparent,
        label = "source_chip_bg",
    )
    val contentColor by animateColorAsState(
        targetValue = when {
            selected -> selectedFg
            enabled -> scheme.onSurfaceVariant
            else -> scheme.onSurfaceVariant.copy(alpha = 0.4f)
        },
        label = "source_chip_fg",
    )

    Box(
        modifier = Modifier
            .clip(CircleShape)
            .background(background)
            .clickable(enabled = enabled, onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 7.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = text,
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.SemiBold,
            color = contentColor,
            maxLines = 1,
        )
    }
}

private fun String.toBadgeTitleCase(): String {
    if (isEmpty()) return ""
    return split("\\s+".toRegex()).joinToString(" ") { word ->
        if (word.isEmpty()) "" else word.take(1).uppercase(Locale.ROOT) + word.substring(1).lowercase(Locale.ROOT)
    }
}
