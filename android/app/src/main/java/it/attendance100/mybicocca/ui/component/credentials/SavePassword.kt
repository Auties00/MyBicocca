package it.attendance100.mybicocca.ui.component.credentials

import android.content.Context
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
