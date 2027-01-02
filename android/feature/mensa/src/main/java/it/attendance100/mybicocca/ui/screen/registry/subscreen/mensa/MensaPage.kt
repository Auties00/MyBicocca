package it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa

import it.attendance100.mybicocca.ui.component.modal.fillSheetPage
import it.attendance100.mybicocca.ui.component.modal.fillSheetState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MENSA_BAG_RETURN_MS
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.LocalMensaBagStage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.LocalMensaMenuCardStage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaMenuCardStage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaBagStage
import androidx.compose.runtime.State
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.LocalMensaDishAvailability
import it.attendance100.mybicocca.domain.model.mensa.availabilityAt
import it.attendance100.mybicocca.domain.model.mensa.isUpcoming
import it.attendance100.mybicocca.domain.model.mensa.mensaPickupBuilding
import it.attendance100.mybicocca.domain.model.mensa.MensaDishAvailability
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.SwapHoriz
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.SharedTransitionLayout
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.Composable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import it.attendance100.mybicocca.ui.component.modal.holdSheetFromContent
import androidx.compose.runtime.SideEffect
import androidx.compose.material3.Text
import it.attendance100.mybicocca.core.state.Loadable
import androidx.compose.material3.FilledTonalButton
import it.attendance100.mybicocca.ui.component.modal.SheetMessage
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import androidx.compose.material.icons.outlined.EventBusy
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import it.attendance100.mybicocca.ui.component.credentials.offerToSavePassword
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.core.os.currentLocale
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.time.AppClock
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.domain.model.mensa.MensaDish
import it.attendance100.mybicocca.domain.model.mensa.MensaMenuIdentity
import it.attendance100.mybicocca.domain.model.mensa.MensaMenuKind
import it.attendance100.mybicocca.domain.model.mensa.MensaPlace
import it.attendance100.mybicocca.domain.model.mensa.identity
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.artwork.MENSA_MENU_CARD_ASPECT
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.artwork.mensaMenuCardArt
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.artwork.mensaMenuCardShadow
import it.attendance100.mybicocca.domain.model.mensa.MensaReservation
import it.attendance100.mybicocca.domain.repository.MensaServerMessageException
import it.attendance100.mybicocca.ui.component.modal.LocalSheetDismissControl
import it.attendance100.mybicocca.ui.component.modal.SheetConfirmPage
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetOutcome
import it.attendance100.mybicocca.ui.component.modal.SheetPager
import it.attendance100.mybicocca.ui.component.screen.FullScreenBrightness
import it.attendance100.mybicocca.ui.component.modal.SheetResultPage
import it.attendance100.mybicocca.ui.component.modal.rememberLastNonNull
import it.attendance100.mybicocca.ui.navigation.DisposableEffectOnPop
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaAccountAction
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaAccountEditPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaAccountPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaAllergensPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.LocalMensaShared
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaAccountDeletePage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaDishPagerPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaMenuPickerPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaPlacePickerPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaMenuSetupPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaSharedScopes
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.toDishDisplayName
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaFoodCatalogPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaHubPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaForgotPasswordHeaderAction
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaLoginPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaPasswordResetRoute
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaSignUpRoute
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaMenuPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaOrderSummaryPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaReservationDetailPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaReservationsPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaTakeawayPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.state.MensaAccountField
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.state.MensaEvent
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.state.MensaSubPage
import androidx.compose.foundation.pager.rememberPagerState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaPersonalizePage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaPersonalizeTab
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaOrdersTab
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaFavouritesPage
import androidx.compose.foundation.rememberScrollState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaNewPasswordPage

/**
 * Full Mensa experience — daily/weekly canteen menus, dish allergens & nutrition, RistoCloud account
 * wallet, and take-away meal ordering/reservations — hosted inside a single morphing [SheetPager].
 */
@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
fun MensaPage(
    viewModel: MensaViewModel,
    onShowPickupBuilding: (building: String) -> Unit = {},
) {
    val strLoginFailed = stringResource(R.string.mensa_login_failed)
    val strOrderSubmittedTitle = stringResource(R.string.mensa_takeaway_submitted_title)
    val strOrderSubmittedBody = stringResource(R.string.mensa_takeaway_submitted_body)
    val strOrderSubmittedNoCode = stringResource(R.string.mensa_takeaway_submitted_body_no_code)
    val strOrderFailed = stringResource(R.string.mensa_takeaway_failed)
    val strTakeawayTitle = stringResource(R.string.mensa_takeaway_title)
    val strOrderUnclearTitle = stringResource(R.string.mensa_takeaway_unclear_title)
    val strOrderUnclearBody = stringResource(R.string.mensa_takeaway_unclear_body)
    val strOrderCancelledTitle = stringResource(R.string.mensa_order_cancelled_title)
    val strOrderCancelledBody = stringResource(R.string.mensa_order_cancelled_body)
    val strOrderCancelFailed = stringResource(R.string.mensa_order_cancel_failed)
    val strServicesFailed = stringResource(R.string.mensa_services_load_failed)
    val strAccountUpdatedTitle = stringResource(R.string.mensa_account_updated_title)
    val strAccountUpdatedBody = stringResource(R.string.mensa_account_updated_body)
    val strAccountFailed = stringResource(R.string.mensa_account_update_failed)
    val strDeletionTitle = stringResource(R.string.mensa_delete_requested_title)
    val strDeletionBody = stringResource(R.string.mensa_delete_requested_body)
    val strDeletionFailed = stringResource(R.string.mensa_delete_failed)
    val strSignUpActivatedTitle = stringResource(R.string.mensa_signup_activated_title)
    val strSignUpActivatedBody = stringResource(R.string.mensa_signup_activated_body)
    val todayLabel = stringResource(R.string.mensa_today)
    val tomorrowLabel = stringResource(R.string.mensa_tomorrow)
    val locale = currentLocale()
    val context = LocalContext.current
    val haptic = rememberHapticManager()

    DisposableEffectOnPop { viewModel.resetNavigation() }

    // Owned here, not by the menu page, which leaves the composition while the carousel is open.
    val menuListState = rememberLazyListState()
    val catalogScroll = rememberScrollState()

    var outcome by remember { mutableStateOf<SheetOutcome?>(null) }
    var outcomeTitle by remember { mutableStateOf("") }
    var pendingCancel by remember { mutableStateOf<MensaReservation?>(null) }

    val backStack by viewModel.backStack.collectAsStateWithLifecycle()
    val session by viewModel.session.collectAsStateWithLifecycle()
    val menus by viewModel.menus.collectAsStateWithLifecycle()
    val hubTray by viewModel.hubTray.collectAsStateWithLifecycle()
    val today by viewModel.today.collectAsStateWithLifecycle()
    val pickupPoints by viewModel.pickupPoints.collectAsStateWithLifecycle()
    val menusStatus by viewModel.menusStatus.collectAsStateWithLifecycle()
    val selectedPlace by viewModel.selectedPlace.collectAsStateWithLifecycle()
    val orderAvailability by viewModel.orderAvailability.collectAsStateWithLifecycle()
    val signInHintDismissed by viewModel.signInHintDismissed.collectAsStateWithLifecycle()
    val cartPricingError by viewModel.cartPricingError.collectAsStateWithLifecycle()
    val onePerCourse by viewModel.onePerCourse.collectAsStateWithLifecycle()
    val favourites by viewModel.favourites.collectAsStateWithLifecycle()
    val favouriteSettings by viewModel.favouriteSettings.collectAsStateWithLifecycle()
    val favouriteIds = remember(favourites) { favourites.map { it.dishId }.toSet() }
    // Owned here so the sheet header can follow which Personalize page is showing.
    val personalizePager = rememberPagerState { MensaPersonalizeTab.entries.size }
    val onFavourites = personalizePager.targetPage == MensaPersonalizeTab.FAVOURITES.ordinal
    val ordersPager = rememberPagerState { MensaOrdersTab.entries.size }
    val onPastOrders = ordersPager.targetPage == MensaOrdersTab.HISTORY.ordinal
    val bookableDates by viewModel.bookableDates.collectAsStateWithLifecycle()
    val selectedMenuId by viewModel.selectedMenuId.collectAsStateWithLifecycle()
    val selectedDate by viewModel.selectedDate.collectAsStateWithLifecycle()
    val selectedMealTypeId by viewModel.selectedMealTypeId.collectAsStateWithLifecycle()
    val schedule by viewModel.currentSchedule.collectAsStateWithLifecycle()
    val scheduleStatus by viewModel.scheduleStatus.collectAsStateWithLifecycle()
    val pager by viewModel.pager.collectAsStateWithLifecycle()
    val dishDetails by viewModel.dishDetails.collectAsStateWithLifecycle()
    val deletionCheck by viewModel.deletionCheck.collectAsStateWithLifecycle()
    val loginSubmitting by viewModel.loginSubmitting.collectAsStateWithLifecycle()
    val takeawayServices by viewModel.takeawayServices.collectAsStateWithLifecycle()
    val takeawayStatus by viewModel.takeawayStatus.collectAsStateWithLifecycle()
    val selectedPickupLocationId by viewModel.selectedPickupLocationId.collectAsStateWithLifecycle()
    val selectedTimeSlotId by viewModel.selectedTimeSlotId.collectAsStateWithLifecycle()
    val orderNote by viewModel.orderNote.collectAsStateWithLifecycle()
    val cartDishes by viewModel.cartDishes.collectAsStateWithLifecycle()
    val cartPricing by viewModel.cartPricing.collectAsStateWithLifecycle()
    val submittingOrder by viewModel.submittingOrder.collectAsStateWithLifecycle()
    val reservations by viewModel.reservations.collectAsStateWithLifecycle()
    val reservationsStatus by viewModel.reservationsStatus.collectAsStateWithLifecycle()
    val cancellingId by viewModel.cancellingId.collectAsStateWithLifecycle()
    val allergenPreferences by viewModel.allergenPreferences.collectAsStateWithLifecycle()
    val allergens by viewModel.allergens.collectAsStateWithLifecycle()
    val allergensStatus by viewModel.allergensStatus.collectAsStateWithLifecycle()
    val catalog by viewModel.catalog.collectAsStateWithLifecycle()
    val catalogStatus by viewModel.catalogStatus.collectAsStateWithLifecycle()
    val eligibility by viewModel.eligibility.collectAsStateWithLifecycle()
    val accountBusy by viewModel.accountBusy.collectAsStateWithLifecycle()
    val pendingFocusDishId by viewModel.pendingFocusDishId.collectAsStateWithLifecycle()
    val pendingOrdersTab by viewModel.pendingOrdersTab.collectAsStateWithLifecycle()
    val pendingPersonalizeTab by viewModel.pendingPersonalizeTab.collectAsStateWithLifecycle()
    val loginPrefillEmail by viewModel.loginPrefillEmail.collectAsStateWithLifecycle()
    val forgotPasswordHighlightKey by viewModel.forgotPasswordHighlightKey.collectAsStateWithLifecycle()
    var typedLoginEmail by rememberSaveable(loginPrefillEmail) { mutableStateOf(loginPrefillEmail.orEmpty()) }

    LaunchedEffect(Unit) {
        viewModel.events.collect { event ->
            when (event) {
                is MensaEvent.LoginSucceeded ->
                    if (event.offerSave) offerToSavePassword(context, id = event.email, password = event.password)
                // Signed in already: the only thing left is to let the password manager keep the
                // password, for this app, so the next sign-in fills itself.
                is MensaEvent.SignedUp -> offerToSavePassword(context, id = event.email, password = event.password)
                is MensaEvent.OfferSavePassword -> offerToSavePassword(context, id = event.email, password = event.password)
                MensaEvent.SignUpNeedsLogin -> {
                    outcomeTitle = strSignUpActivatedTitle
                    outcome = SheetOutcome.Success(strSignUpActivatedTitle, strSignUpActivatedBody)
                }
                is MensaEvent.LoginFailed -> {
                    outcomeTitle = strLoginFailed
                    outcome = SheetOutcome.Error(strLoginFailed, event.cause)
                }
                is MensaEvent.AccountUpdated -> {
                    outcomeTitle = strAccountUpdatedTitle
                    outcome = SheetOutcome.Success(strAccountUpdatedTitle, strAccountUpdatedBody)
                }
                is MensaEvent.AccountUpdateFailed -> {
                    outcomeTitle = strAccountFailed
                    outcome = SheetOutcome.Error(strAccountFailed, event.cause, (event.cause as? MensaServerMessageException)?.serverMessage)
                }
                is MensaEvent.AccountDeletionRequested -> {
                    outcomeTitle = strDeletionTitle
                    outcome = SheetOutcome.Success(strDeletionTitle, event.message ?: strDeletionBody)
                }
                is MensaEvent.AccountDeletionFailed -> {
                    outcomeTitle = strDeletionFailed
                    outcome = SheetOutcome.Error(strDeletionFailed, event.cause, (event.cause as? MensaServerMessageException)?.serverMessage)
                }
                is MensaEvent.OrderSubmitted -> {
                    outcomeTitle = strOrderSubmittedTitle
                    outcome = SheetOutcome.Success(
                        title = strOrderSubmittedTitle,
                        body = event.reservationCode?.let { strOrderSubmittedBody.format(it) } ?: strOrderSubmittedNoCode,
                    )
                    // In the same frame as the success page, so the emptied order page never shows.
                    viewModel.showPlacedOrder(event.reservationId)
                }
                is MensaEvent.OrderFailed -> {
                    outcomeTitle = strOrderFailed
                    outcome = SheetOutcome.Error(strOrderFailed, event.cause, (event.cause as? MensaServerMessageException)?.serverMessage)
                }
                MensaEvent.OrderCancelled -> {
                    outcomeTitle = strOrderCancelledTitle
                    outcome = SheetOutcome.Success(strOrderCancelledTitle, strOrderCancelledBody)
                }
                is MensaEvent.CancelFailed -> {
                    outcomeTitle = strOrderCancelFailed
                    outcome = SheetOutcome.Error(strOrderCancelFailed, event.cause)
                }
                is MensaEvent.SyncFailed -> {
                    outcomeTitle = strServicesFailed
                    outcome = SheetOutcome.Error(strServicesFailed, event.cause)
                }
            }
        }
    }

    // Also from before the app was closed. It goes before every other outcome, which waits under it
    // until this one is acknowledged: whoever misses it orders twice.
    val unclearOrder by viewModel.unclearOrder.collectAsStateWithLifecycle()
    val shownOutcome = if (unclearOrder) SheetOutcome.Unclear(strOrderUnclearTitle, strOrderUnclearBody) else outcome
    val closeOutcome: () -> Unit = {
        if (unclearOrder) {
            viewModel.unclearOrderTold()
        } else {
            outcome = null
        }
    }

    val current = backStack.last()
    val depth = backStack.lastIndex
    val busy = loginSubmitting || submittingOrder || accountBusy
    val reservationList = reservations.valueOrNull().orEmpty()
    // The next booking still to be picked up, which the home shows while there is one.
    val upcomingBooking = remember(reservationList) {
        val today = LocalDate.now(AppClock.clock)
        reservationList
            .filter { it.isUpcoming(today) }
            .minByOrNull { it.date!! }
    }
    // Each visit to the bookings starts on what is still to pick up, or on the history when nothing is.
    val inOrders = MensaSubPage.Reservations in backStack
    val hasUpcoming = upcomingBooking != null
    // Waits for the bookings, or opening them before they load would always land on the history.
    val reservationsLoaded = reservations is Loadable.Loaded
    var explicitOrdersTabApplied by remember { mutableStateOf(false) }
    LaunchedEffect(inOrders, reservationsLoaded, pendingOrdersTab) {
        if (!inOrders) {
            explicitOrdersTabApplied = false
            return@LaunchedEffect
        }
        val requested = pendingOrdersTab
        if (requested != null) {
            ordersPager.scrollToPage(requested.ordinal)
            explicitOrdersTabApplied = true
            viewModel.clearPendingOrdersTab()
        } else if (reservationsLoaded && !explicitOrdersTabApplied) {
            ordersPager.scrollToPage(if (hasUpcoming) MensaOrdersTab.ACTIVE.ordinal else MensaOrdersTab.HISTORY.ordinal)
        }
    }
    val inPersonalize = MensaSubPage.Allergens in backStack
    LaunchedEffect(inPersonalize, pendingPersonalizeTab) {
        val requested = pendingPersonalizeTab
        if (inPersonalize && requested != null) {
            personalizePager.scrollToPage(requested.ordinal)
            viewModel.clearPendingPersonalizeTab()
        }
    }
    val selectedMenuIdentity = remember(menus, selectedMenuId) {
        menus.valueOrNull()?.firstOrNull { it.id == selectedMenuId }?.identity()
    }
    val menuContext = remember(menus, selectedPlace, selectedMenuIdentity, selectedDate, selectedMealTypeId, schedule, todayLabel, tomorrowLabel, locale) {
        val today = LocalDate.now(AppClock.clock)
        // A canteen's usual menu goes without saying; the place and a variant of it are worth showing.
        val canteen = listOfNotNull(
            selectedPlace?.displayName,
            selectedMenuIdentity?.displayName?.takeIf { selectedPlace == null || selectedMenuIdentity.kind == MensaMenuKind.GLUTEN_FREE },
        ).distinct().joinToString(" · ").ifBlank { null }
        val day = selectedDate?.let {
            when (it) {
                today -> todayLabel
                today.plusDays(1) -> tomorrowLabel
                else -> it.format(DateTimeFormatter.ofPattern("EEE d MMM", locale)).replaceFirstChar { c -> c.titlecase(locale) }
            }
        }
        val meal = selectedDate?.let { schedule.valueOrNull()?.get(it) }
            ?.mealTypes?.firstOrNull { it.id == selectedMealTypeId }?.name
        listOfNotNull(canteen, day, meal).joinToString(" · ").ifBlank { null }
    }

    // The sign-up form asks before it is left with something typed in it, by back or by closing the sheet.
    var signUpDirty by remember { mutableStateOf(false) }
    var leaveSignUp by remember { mutableStateOf<SignUpLeave?>(null) }
    // Signing out asks first: getting back in takes the account's password.
    var confirmSignOut by remember { mutableStateOf(false) }
    val guardSignUp = current == MensaSubPage.Register && signUpDirty && !busy
    // The temporary-password prompt is left only by its buttons or back, which both offer to save.
    val replacingPassword = current == MensaSubPage.ReplaceTemporaryPassword
    val dismissControl = LocalSheetDismissControl.current
    SideEffect {
        // Material does not take a veto while a drag settles (the sheet would end hidden but open), so
        // a sheet that would ask first is not draggable at all; back and the scrim still ask.
        dismissControl?.gesturesEnabled = !busy && !guardSignUp && !replacingPassword
        dismissControl?.confirmDismiss = {
            when {
                busy || replacingPassword -> false
                guardSignUp -> {
                    leaveSignUp = SignUpLeave.CloseSheet
                    false
                }
                else -> true
            }
        }
    }

    // A different canteen, day or meal is a different list, so it starts from the top.
    LaunchedEffect(selectedMenuId, selectedDate, selectedMealTypeId) { menuListState.requestScrollToItem(0) }

    // A dish opened from the menu is the menu page with its carousel up, not a page of its own, so
    // the header and the course strip stay where they are while the content underneath changes.
    val carouselHost = backStack.getOrNull(depth - 1)
        ?.takeIf { current == MensaSubPage.DishPager && (it == MensaSubPage.Menu || it == MensaSubPage.FoodCatalog) }
    val currentDisplay = MensaDisplay.Page(current, depth, carouselHost)

    val display: MensaDisplay = when {
        shownOutcome != null -> MensaDisplay.Outcome
        pendingCancel != null -> MensaDisplay.ConfirmCancel
        leaveSignUp != null -> MensaDisplay.ConfirmLeaveSignUp
        confirmSignOut -> MensaDisplay.ConfirmSignOut
        else -> currentDisplay
    }

    val backTo: MensaDisplay? = when (display) {
        MensaDisplay.Outcome -> if (pendingCancel != null) MensaDisplay.ConfirmCancel else currentDisplay
        MensaDisplay.ConfirmCancel -> currentDisplay
        MensaDisplay.ConfirmLeaveSignUp -> currentDisplay
        MensaDisplay.ConfirmSignOut -> currentDisplay
        is MensaDisplay.Page if guardSignUp -> MensaDisplay.ConfirmLeaveSignUp
        // The carousel closes through its own back handler, which scrubs the transition inside the page.
        is MensaDisplay.Page -> if (depth > 0 && !busy && !display.inMenu) MensaDisplay.Page(backStack[depth - 1], depth - 1) else null
    }
    val shownCancel = rememberLastNonNull(pendingCancel)
    // Kept while the confirmation slides away after signing out, when the session is gone.
    val shownSignOutEmail = rememberLastNonNull(session?.email)
    val bagStage = remember { MensaBagStage() }
    val menuCardStage = remember { MensaMenuCardStage() }

    SharedTransitionLayout(modifier = Modifier.fillSheetPage()) {
    val sharedScope = this
    SheetPager(
        page = display,
        depth = { displayDepth(it) },
        backTo = backTo,
        onBack = {
            when (display) {
                MensaDisplay.Outcome -> closeOutcome()
                MensaDisplay.ConfirmCancel -> pendingCancel = null
                MensaDisplay.ConfirmLeaveSignUp -> leaveSignUp = null
                MensaDisplay.ConfirmSignOut -> confirmSignOut = false
                is MensaDisplay.Page -> if (guardSignUp) leaveSignUp = SignUpLeave.Back else viewModel.back()
            }
        },
        modifier = Modifier.testTag(MensaTestTags.ROOT),
        key = { displayKey(it) },
        // Leaving a booking, the page waits for its bag to take the dishes back before moving.
        holdMillis = { from, to ->
            val leaving = ((from as? MensaDisplay.Page)?.page as? MensaSubPage.ReservationDetail)?.reservationId
            val hasDishes = leaving != null && reservationList.any { it.id == leaving && it.dishes.isNotEmpty() }
            if (hasDishes && displayDepth(to) < displayDepth(from)) MENSA_BAG_RETURN_MS else 0
        },
        header = { target ->
            val isMenuPage = (target as? MensaDisplay.Page)?.let { it.page == MensaSubPage.Menu && !it.inMenu } == true
            SheetHeaderSpec(
                title = when (target) {
                    MensaDisplay.Outcome -> (if (unclearOrder) strTakeawayTitle else outcomeTitle).ifBlank { stringResource(R.string.mensa_title) }
                    MensaDisplay.ConfirmCancel -> stringResource(R.string.mensa_order_cancel_confirmation)
                    MensaDisplay.ConfirmLeaveSignUp -> stringResource(R.string.mensa_signup_leave_title)
                    MensaDisplay.ConfirmSignOut -> stringResource(R.string.mensa_signout_title)
                    is MensaDisplay.Page -> when (val page = target.host ?: target.page) {
                        MensaSubPage.Home -> stringResource(R.string.mensa_title)
                        MensaSubPage.PlacePicker -> stringResource(R.string.mensa_menu_title)
                        MensaSubPage.MenuPicker -> stringResource(R.string.mensa_menu_title)
                        MensaSubPage.Menu -> stringResource(R.string.mensa_menu_title)
                        MensaSubPage.FoodCatalog -> stringResource(R.string.mensa_catalog_title)
                        MensaSubPage.Allergens -> stringResource(if (onFavourites) R.string.mensa_favourites_title else R.string.mensa_allergens_title)
                        MensaSubPage.Account -> stringResource(R.string.mensa_account_title)
                        is MensaSubPage.AccountEdit -> when (page.field) {
                            MensaAccountField.PROFILE -> stringResource(R.string.mensa_account_edit_profile)
                            MensaAccountField.EMAIL -> stringResource(R.string.mensa_account_change_email)
                            MensaAccountField.PASSWORD -> stringResource(R.string.mensa_account_change_password)
                        }
                        MensaSubPage.MenuSetup -> stringResource(R.string.mensa_menu_title)
                        MensaSubPage.DishPager -> stringResource(R.string.mensa_menu_title)
                        MensaSubPage.AccountDelete -> stringResource(R.string.mensa_delete_action)
                        MensaSubPage.ReplaceTemporaryPassword -> stringResource(R.string.mensa_temporary_password_title)
                        MensaSubPage.Login -> stringResource(R.string.mensa_login_title)
                        MensaSubPage.Register -> stringResource(R.string.mensa_register_title)
                        MensaSubPage.PasswordReset -> stringResource(R.string.mensa_reset_title)
                        MensaSubPage.OrderSummary -> stringResource(R.string.mensa_summary_title)
                        MensaSubPage.TakeawayOrder -> stringResource(R.string.mensa_takeaway_title)
                        MensaSubPage.Reservations -> stringResource(R.string.mensa_orders_title)
                        is MensaSubPage.ReservationDetail -> stringResource(R.string.mensa_order_detail_title)
                    }
                },
                subtitle = when (target) {
                    MensaDisplay.Outcome -> stringResource(R.string.mensa_title)
                    MensaDisplay.ConfirmCancel -> shownCancel?.canteenName ?: shownCancel?.code
                    MensaDisplay.ConfirmLeaveSignUp -> stringResource(R.string.mensa_register_subtitle)
                    MensaDisplay.ConfirmSignOut -> shownSignOutEmail
                    is MensaDisplay.Page -> when (val page = target.host ?: target.page) {
                        // No balance: Bicocca's canteen does not take payments through the wallet.
                        MensaSubPage.Home -> stringResource(R.string.registry_mensa_desc)
                        MensaSubPage.PlacePicker -> stringResource(R.string.mensa_place_picker_subtitle)
                        MensaSubPage.MenuPicker -> stringResource(R.string.mensa_picker_subtitle)
                        MensaSubPage.Menu -> menuContext ?: stringResource(R.string.mensa_menu_subtitle)
                        MensaSubPage.MenuSetup -> stringResource(R.string.mensa_setup_subtitle)
                        MensaSubPage.DishPager -> menuContext ?: stringResource(R.string.mensa_catalog_title)
                        MensaSubPage.AccountDelete -> session?.email
                        MensaSubPage.FoodCatalog -> stringResource(R.string.mensa_catalog_subtitle)
                        MensaSubPage.Allergens -> stringResource(if (onFavourites) R.string.mensa_favourites_subtitle else R.string.mensa_allergens_subtitle)
                        MensaSubPage.Account -> session?.email
                        is MensaSubPage.AccountEdit -> session?.email
                        MensaSubPage.ReplaceTemporaryPassword -> session?.email
                        MensaSubPage.Login -> stringResource(R.string.mensa_register_subtitle)
                        MensaSubPage.Register -> stringResource(R.string.mensa_register_subtitle)
                        MensaSubPage.PasswordReset -> stringResource(R.string.mensa_register_subtitle)
                        MensaSubPage.OrderSummary -> stringResource(R.string.mensa_summary_subtitle)
                        MensaSubPage.TakeawayOrder -> stringResource(R.string.mensa_takeaway_subtitle)
                        MensaSubPage.Reservations -> stringResource(if (onPastOrders) R.string.mensa_orders_history_subtitle else R.string.mensa_orders_active_subtitle)
                        is MensaSubPage.ReservationDetail -> reservationList
                            .firstOrNull { it.id == page.reservationId }
                            ?.statusDescription
                            ?.takeIf { it.isNotBlank() }
                            ?.replaceFirstChar { it.titlecase(locale) }
                            ?: stringResource(R.string.mensa_orders_title)
                    }
                },
                onSubtitleClick = if (isMenuPage) viewModel::openMenuSetup else null,
                subtitleChip = isMenuPage,
                showBack = when (target) {
                    MensaDisplay.Outcome -> false
                    MensaDisplay.ConfirmCancel -> true
                    MensaDisplay.ConfirmLeaveSignUp -> true
                    MensaDisplay.ConfirmSignOut -> true
                    is MensaDisplay.Page -> !busy && depth > 0
                },
                trailing = when ((target as? MensaDisplay.Page)?.takeUnless { it.inMenu }?.page) {
                    MensaSubPage.Home -> {
                        {
                            MensaAccountAction(
                                session = session,
                                onLogin = viewModel::openLogin,
                                onOpenAccount = viewModel::openAccount,
                            )
                        }
                    }
                    MensaSubPage.Menu -> {
                        {
                            val cardIdentity = selectedMenuIdentity ?: MensaMenuIdentity(
                                kind = if (selectedPlace?.isCanteen == false) MensaMenuKind.BAR else MensaMenuKind.CANTEEN,
                                displayName = selectedPlace?.displayName.orEmpty(),
                                building = selectedPlace?.building,
                            )
                            MensaMenuSwitchAction(
                                identity = cardIdentity,
                                place = selectedPlace,
                                onClick = { haptic.tap(); viewModel.openMenuSetup() },
                            )
                        }
                    }
                    MensaSubPage.Login -> {
                        {
                            MensaForgotPasswordHeaderAction(
                                enabled = !loginSubmitting,
                                emphasizeKey = forgotPasswordHighlightKey,
                                onClick = { viewModel.openPasswordReset(typedLoginEmail) },
                            )
                        }
                    }
                    else -> null
                },
            )
        },
    ) { shown ->
        val orderMenuKind = selectedMenuIdentity?.kind
        val dishAvailability: (MensaDish) -> MensaDishAvailability = remember(orderMenuKind, selectedPlace) {
            { dish -> dish.availabilityAt(orderMenuKind, selectedPlace) }
        }
        CompositionLocalProvider(
            LocalMensaShared provides MensaSharedScopes(sharedScope, this),
            LocalMensaBagStage provides bagStage,
            LocalMensaMenuCardStage provides menuCardStage,
            LocalMensaDishAvailability provides dishAvailability,
        ) {
        // Only the handle and the header move the sheet: a scroll or drag in a page never closes it.
        Box(modifier = Modifier.fillSheetPage().holdSheetFromContent()) {
        when (shown) {
            MensaDisplay.Outcome -> shownOutcome?.let { currentOutcome ->
                SheetResultPage(
                    outcome = currentOutcome,
                    onDismiss = closeOutcome,
                    // Only an order that may have been sent offers a second button: where to check it.
                    onRetry = {
                        closeOutcome()
                        viewModel.openReservations()
                    }.takeIf { currentOutcome is SheetOutcome.Unclear },
                    retryText = stringResource(R.string.mensa_orders_title),
                )
            }

            MensaDisplay.ConfirmCancel -> pendingCancel?.let { reservation ->
                SheetConfirmPage(
                    body = stringResource(
                        R.string.mensa_order_confirm_cancel,
                        reservation.code.ifBlank { reservation.barcodeValue },
                    ),
                    onConfirm = {
                        pendingCancel = null
                        viewModel.cancelReservation(reservation)
                    },
                    onKeep = { pendingCancel = null },
                    confirmIsPrimary = true,
                )
            }

            MensaDisplay.ConfirmLeaveSignUp -> SheetConfirmPage(
                body = stringResource(R.string.mensa_signup_leave_body),
                confirmLabel = stringResource(R.string.mensa_signup_leave_confirm),
                keepLabel = stringResource(R.string.mensa_signup_leave_keep),
                onConfirm = {
                    val leave = leaveSignUp
                    leaveSignUp = null
                    signUpDirty = false
                    when (leave) {
                        SignUpLeave.CloseSheet -> dismissControl?.dismiss?.invoke()
                        else -> viewModel.back()
                    }
                },
                onKeep = { leaveSignUp = null },
            )

            MensaDisplay.ConfirmSignOut -> SheetConfirmPage(
                body = stringResource(R.string.mensa_signout_body),
                confirmLabel = stringResource(R.string.mensa_logout_action),
                onConfirm = {
                    confirmSignOut = false
                    viewModel.logout()
                },
                onKeep = { confirmSignOut = false },
                confirmIsPrimary = true,
            )

            // A carousel opened from the menu or the catalog is that page with its carousel up, drawn
            // from the same call, so the page keeps its state and the plate can fly between the two.
            is MensaDisplay.Page -> when (val page = shown.host ?: shown.page) {
                MensaSubPage.Home -> MensaHubPage(
                    session = session,
                    onLinkAgain = viewModel::openLogin,
                    allergenPreferences = allergenPreferences,
                    favouriteCount = favourites.size,
                    upcomingBooking = upcomingBooking,
                    onOpenMenu = viewModel::openMenu,
                    onOpenBooking = viewModel::openReservationDetail,
                    onOpenOrders = viewModel::openReservations,
                    onOpenAllergens = viewModel::openAllergens,
                    onOpenCatalog = viewModel::openFoodCatalog,
                    tray = hubTray,
                    today = today,
                    pickupPoints = pickupPoints,
                    playTrayIntro = !viewModel.hubTrayIntroPlayed,
                    onTrayIntroPlayed = viewModel::markHubTrayIntroPlayed,
                )

                MensaSubPage.PlacePicker -> MensaPlacePickerPage(onPick = viewModel::pickPlace)

                MensaSubPage.MenuPicker -> MensaMenuPickerPage(
                    menus = menus,
                    menusStatus = menusStatus,
                    place = selectedPlace,
                    onPick = viewModel::pickMenu,
                    onRetryMenus = viewModel::refreshMenus,
                )

                MensaSubPage.MenuSetup -> MensaMenuSetupPage(
                    menus = menus,
                    menusStatus = menusStatus,
                    selectedPlace = selectedPlace,
                    selectedMenuId = selectedMenuId,
                    selectedDate = selectedDate,
                    selectedMealTypeId = selectedMealTypeId,
                    schedule = schedule,
                    bookableDates = bookableDates,
                    onChangePlace = viewModel::openPlacePicker,
                    onChangeMenu = viewModel::openMenuPicker,
                    onSelectDate = viewModel::selectDate,
                    onSelectMealType = viewModel::selectMealType,
                    onConfirm = viewModel::confirmMenuSetup,
                    onRetryMenus = viewModel::refreshMenus,
                )

                MensaSubPage.Menu -> MensaMenuPage(
                    carouselOpen = shown.host != null,
                    pager = pager,
                    selectedDate = selectedDate,
                    selectedMealTypeId = selectedMealTypeId,
                    schedule = schedule,
                    scheduleStatus = scheduleStatus,
                    cartDishes = cartDishes,
                    allergenPreferences = allergenPreferences,
                    dishDetails = dishDetails,
                    listState = menuListState,
                    onOpenDishes = { dishes, index, rows -> viewModel.openDishPager(dishes, index, rows) },
                    onCloseCarousel = viewModel::back,
                    onRequestDetail = viewModel::requestDishDetail,
                    onRetryDetail = viewModel::retryDishDetail,
                    onAddDishToCart = viewModel::addDishToCart,
                    onDecrementDish = viewModel::decrementCartDish,
                    onSetQuantity = viewModel::setCartQuantity,
                    onOpenOrder = viewModel::openOrderSummary,
                    onRetrySchedule = viewModel::retrySchedule,
                    orderAvailability = orderAvailability,
                    onSignIn = viewModel::openLogin,
                    signInHintDismissed = signInHintDismissed,
                    onDismissSignInHint = viewModel::dismissSignInHint,
                    favouriteIds = favouriteIds,
                    onToggleFavourite = viewModel::toggleFavourite,
                    singlePick = onePerCourse,
                )

                MensaSubPage.OrderSummary -> MensaOrderSummaryPage(
                    cartDishes = cartDishes,
                    cartPricing = cartPricing,
                    allergenPreferences = allergenPreferences,
                    signedIn = session?.linkEnded == false,
                    pricingError = cartPricingError,
                    onIncrement = viewModel::incrementCartDish,
                    onDecrement = viewModel::decrementCartDish,
                    onBrowseDishes = viewModel::browseDishes,
                    onContinue = viewModel::openTakeawayOrder,
                    singlePick = onePerCourse,
                    dishDetails = dishDetails,
                    onRequestDetail = viewModel::requestDishDetail,
                )

                MensaSubPage.DishPager -> run {
                    pager?.let { request ->
                        MensaDishPagerPage(
                            request = request,
                            details = dishDetails,
                            cartDishes = cartDishes,
                            allergenPreferences = allergenPreferences,
                            onRequestDetail = viewModel::requestDishDetail,
                            onRetryDetail = viewModel::retryDishDetail,
                            onAdd = viewModel::addDishToCart,
                            onDecrement = viewModel::decrementCartDish,
                            canOrder = false,
                            favouriteIds = favouriteIds,
                            onToggleFavourite = viewModel::toggleFavourite,
                        )
                    }
                }

                MensaSubPage.FoodCatalog -> MensaFoodCatalogPage(
                    catalog = catalog,
                    status = catalogStatus,
                    eligibility = eligibility,
                    allergenPreferences = allergenPreferences,
                    onOpenDishes = { dishes, index -> viewModel.openDishPager(dishes, index) },
                    onRetry = viewModel::retryCatalog,
                    carouselOpen = shown.host != null,
                    pager = pager,
                    scrollState = catalogScroll,
                    dishDetails = dishDetails,
                    orderedIds = cartDishes.keys,
                    favouriteIds = favouriteIds,
                    onToggleFavourite = viewModel::toggleFavourite,
                    onCloseCarousel = viewModel::back,
                    onRequestDetail = viewModel::requestDishDetail,
                    onRetryDetail = viewModel::retryDishDetail,
                    pendingFocusDishId = pendingFocusDishId,
                    onClearPendingFocusDishId = viewModel::clearPendingFocusDishId,
                )

                MensaSubPage.Allergens -> MensaPersonalizePage(
                    pagerState = personalizePager,
                    favourites = {
                        MensaFavouritesPage(
                            favourites = favourites,
                            settings = favouriteSettings,
                            onRemove = viewModel::removeFavourite,
                            onBrowseDishes = viewModel::openFoodCatalog,
                            onNotifyChange = viewModel::setFavouriteNotify,
                            onLookaheadChange = viewModel::setFavouriteLookahead,
                            onNotifyTimeChange = viewModel::setFavouriteNotifyTime,
                        )
                    },
                    allergens = {
                        MensaAllergensPage(
                            allergens = allergens,
                            status = allergensStatus,
                            preferences = allergenPreferences,
                            onToggleAllergen = viewModel::setAllergenSelected,
                            onHideMatchingChange = viewModel::setHideMatchingDishes,
                            onClear = viewModel::clearAllergens,
                            onRetry = viewModel::retryAllergens,
                        )
                    },
                )

                MensaSubPage.Account -> session?.let {
                    MensaAccountPage(
                        session = it,
                        onEdit = viewModel::openAccountEdit,
                        onLogout = { confirmSignOut = true },
                        onDeleteAccount = viewModel::openAccountDelete,
                    )
                }

                MensaSubPage.AccountDelete -> MensaAccountDeletePage(
                    check = deletionCheck,
                    busy = accountBusy,
                    onRequest = viewModel::requestAccountDeletion,
                    onRetry = viewModel::checkAccountDeletion,
                )

                MensaSubPage.ReplaceTemporaryPassword -> MensaNewPasswordPage(
                    changing = accountBusy,
                    failed = false,
                    onChange = viewModel::changeTemporaryPassword,
                    onKeep = viewModel::keepTemporaryPassword,
                    showTitle = false,
                )

                is MensaSubPage.AccountEdit -> session?.let {
                    MensaAccountEditPage(
                        field = page.field,
                        session = it,
                        busy = accountBusy,
                        onSaveProfile = viewModel::updateProfile,
                        onSaveEmail = viewModel::changeEmail,
                        onSavePassword = viewModel::changePassword,
                    )
                }

                MensaSubPage.Login -> MensaLoginPage(
                    submitting = loginSubmitting,
                    onLogin = viewModel::login,
                    onCreateAccount = viewModel::openRegister,
                    initialEmail = loginPrefillEmail,
                    onEmailChange = { typedLoginEmail = it },
                )

                MensaSubPage.Register -> MensaSignUpRoute(
                    onActivated = viewModel::finishRegistration,
                    onDirtyChange = { signUpDirty = it },
                    onLogInInstead = { email ->
                        signUpDirty = false
                        viewModel.switchFromSignUpToLogin(email)
                    },
                )

                MensaSubPage.PasswordReset -> MensaPasswordResetRoute(
                    initialEmail = loginPrefillEmail,
                    onBackToLogin = viewModel::finishPasswordReset,
                )

                MensaSubPage.TakeawayOrder -> MensaTakeawayPage(
                    services = takeawayServices,
                    servicesStatus = takeawayStatus,
                    selectedMenuId = selectedMenuId,
                    selectedPlace = selectedPlace,
                    selectedDate = selectedDate,
                    selectedMealTypeId = selectedMealTypeId,
                    selectedPickupLocationId = selectedPickupLocationId,
                    selectedTimeSlotId = selectedTimeSlotId,
                    // Once placed, the order is cleared in the frame the success page takes over, while
                    // this page is still on screen: it keeps showing the order it sent, not an empty one.
                    cartDishes = heldWhile(shown != display, cartDishes),
                    cartPricing = heldWhile(shown != display, cartPricing),
                    allergenPreferences = allergenPreferences,
                    orderNote = heldWhile(shown != display, orderNote),
                    submitting = heldWhile(shown != display, submittingOrder),
                    pricingError = cartPricingError,
                    walletBalance = session?.walletBalance,
                    onSelectTimeSlot = viewModel::selectTimeSlot,
                    onIncrementDish = viewModel::incrementCartDish,
                    onDecrementDish = viewModel::decrementCartDish,
                    onNoteChange = viewModel::setOrderNote,
                    onBrowseDishes = viewModel::browseDishes,
                    onSubmitOrder = viewModel::submitTakeawayOrder,
                    dishDetails = dishDetails,
                    onRequestDetail = viewModel::requestDishDetail,
                    onBack = viewModel::back,
                    onRetry = viewModel::refreshTakeawayServices,
                    singlePick = onePerCourse,
                )

                MensaSubPage.Reservations -> MensaReservationsPage(
                    pagerState = ordersPager,
                    reservations = reservations,
                    status = reservationsStatus,
                    pickupPoints = pickupPoints,
                    onOpenReservation = viewModel::openReservationDetail,
                    onRetry = viewModel::refreshReservations,
                )

                is MensaSubPage.ReservationDetail -> {
                    val reservation = reservationList.firstOrNull { it.id == page.reservationId }
                    when {
                        reservation != null -> {
                            val pickupPoint = pickupPoints[reservation.id]
                            val upcoming = reservation.isUpcoming(LocalDate.now(AppClock.clock))
                            // Its barcode is shown at the till: a booking still to collect lights the screen up.
                            if (upcoming) FullScreenBrightness()
                            // Only while there is still something to collect there.
                            val building = pickupPoint?.let(::mensaPickupBuilding)?.takeIf { upcoming }
                            MensaReservationDetailPage(
                                reservation = reservation,
                                pickupPoint = pickupPoint,
                                isCancelling = cancellingId == reservation.id,
                                onCancel = { pendingCancel = it },
                                onShowOnMap = building?.let { { onShowPickupBuilding(it) } },
                                allergenPreferences = allergenPreferences,
                                dishDetails = dishDetails,
                                onRequestDetail = viewModel::requestDishDetail,
                            )
                        }
                        reservations !is Loadable.Loaded -> SheetLoadingIndicator(
                            label = stringResource(R.string.mensa_orders_loading),
                            modifier = Modifier.fillSheetState(),
                        )
                        // Gone since the page opened: expired, or removed by a refresh.
                        else -> SheetMessage(
                            icon = Icons.Outlined.EventBusy,
                            title = stringResource(R.string.mensa_order_gone_title),
                            body = stringResource(R.string.mensa_order_gone_body),
                            action = {
                                FilledTonalButton(onClick = { haptic.tap(); viewModel.back() }) {
                                    Text(stringResource(R.string.mensa_order_gone_back))
                                }
                            },
                            modifier = Modifier.fillSheetState(),
                        )
                    }
                }
            }
        }
        }
        }
    }
    }
}

/** [value], except while [leaving], when it keeps the value it last showed. */
@Composable
private fun <T> heldWhile(leaving: Boolean, value: T): T {
    val held = remember { HeldValue(value) }
    if (!leaving) held.value = value
    return held.value
}

private class HeldValue<T>(var value: T)

private sealed interface MensaDisplay {
    /**
     * A back-stack page at [level] (its place in the stack, which sets the direction of the slide).
     * [host] is the page (menu or all dishes) a dish carousel belongs to, when it is part of that
     * page rather than a page of its own.
     */
    data class Page(val page: MensaSubPage, val level: Int, val host: MensaSubPage? = null) : MensaDisplay {
        val inMenu: Boolean get() = host != null
    }
    data object ConfirmCancel : MensaDisplay
    data object ConfirmLeaveSignUp : MensaDisplay
    data object ConfirmSignOut : MensaDisplay
    data object Outcome : MensaDisplay
}

private fun displayDepth(display: MensaDisplay): Int = when (display) {
    is MensaDisplay.Page -> display.level
    MensaDisplay.ConfirmCancel -> 100
    MensaDisplay.ConfirmLeaveSignUp -> 100
    MensaDisplay.ConfirmSignOut -> 100
    MensaDisplay.Outcome -> 101
}

private fun displayKey(display: MensaDisplay): String = when (display) {
    is MensaDisplay.Page -> display.host?.key ?: display.page.key
    MensaDisplay.ConfirmCancel -> "confirm_cancel"
    MensaDisplay.ConfirmLeaveSignUp -> "confirm_leave_sign_up"
    MensaDisplay.ConfirmSignOut -> "confirm_sign_out"
    MensaDisplay.Outcome -> "outcome"
}



/**
 * Active V4 menu booklet thumbnail with a swap badge, making the header action clearly read as
 * switching the canteen, day, or meal.
 */
@Composable
private fun MensaMenuSwitchAction(
    identity: MensaMenuIdentity,
    place: MensaPlace?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val changeLabel = stringResource(R.string.mensa_change_selection_action)
    Box(
        modifier = modifier
            .size(48.dp)
            .clip(RoundedCornerShape(14.dp))
            .clickable(role = Role.Button, onClickLabel = changeLabel, onClick = onClick)
            .semantics { contentDescription = changeLabel }
            .testTag(MensaTestTags.CHANGE_SELECTION_BUTTON),
        contentAlignment = Alignment.Center,
    ) {
        Box(modifier = Modifier.size(width = 30.dp, height = 43.dp)) {
            Image(
                painter = painterResource(mensaMenuCardArt(identity, place)),
                contentDescription = null,
                modifier = Modifier
                    .align(Alignment.TopStart)
                    .width(25.dp)
                    .aspectRatio(MENSA_MENU_CARD_ASPECT)
                    .graphicsLayer { rotationZ = -4f }
                    .mensaMenuCardShadow(offsetY = 1.5.dp),
            )
            Box(
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .size(19.dp)
                    .clip(CircleShape)
                    .background(scheme.surfaceContainerLow)
                    .padding(2.dp)
                    .clip(CircleShape)
                    .background(scheme.primaryContainer),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Outlined.SwapHoriz,
                    contentDescription = null,
                    tint = scheme.onPrimaryContainer,
                    modifier = Modifier.size(11.dp),
                )
            }
        }
    }
}

/** How the user tried to leave a sign-up with something typed in it, so confirming does the same. */
private enum class SignUpLeave { Back, CloseSheet }
