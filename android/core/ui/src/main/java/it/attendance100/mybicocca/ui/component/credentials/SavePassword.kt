package it.attendance100.mybicocca.ui.component.credentials

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.platform.LocalAutofillManager
import androidx.compose.ui.platform.LocalContext
import androidx.credentials.CreatePasswordRequest
import androidx.credentials.CredentialManager
import it.attendance100.mybicocca.ui.screen.lock.findFragmentActivity

/**
 * Asks the user's password manager to keep a password through Credential Manager, which shows its
 * "Save password?" sheet directly instead of relying on autofill recognising the form. Suspends
 * until that sheet closes. The credential is saved for this app (and mybicocca.it, through the
 * asset links). Declining or having no password manager is fine: nothing else depends on it.
 */
suspend fun offerToSavePassword(context: Context, id: String, password: String) {
    val activity = context.findFragmentActivity() ?: return
    runCatching {
        CredentialManager.create(activity).createCredential(activity, CreatePasswordRequest(id = id, password = password))
    }
}

/**
 * Offers to save verified credentials and holds the hosting sheet until the password manager's
 * prompt closes. Cancels the autofill session first so no second prompt follows.
 */
@Composable
fun SavePasswordPromptEffect(
    awaitingSave: Boolean,
    id: String,
    password: String,
    onHandled: () -> Unit,
) {
    val context = LocalContext.current
    val autofillManager = LocalAutofillManager.current
    val latestOnHandled by rememberUpdatedState(onHandled)
    LaunchedEffect(awaitingSave) {
        if (!awaitingSave) return@LaunchedEffect
        autofillManager?.cancel()
        offerToSavePassword(context, id = id, password = password)
        latestOnHandled()
    }
}
