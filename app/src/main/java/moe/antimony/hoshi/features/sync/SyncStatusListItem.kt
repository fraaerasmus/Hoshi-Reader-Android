package moe.antimony.hoshi.features.sync

import android.text.format.DateUtils
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import moe.antimony.hoshi.R
import moe.antimony.hoshi.features.settings.SettingsItem

/** "Last sync" / "Last error" for one backend, shared by the ッツ and KOReader settings screens. */
@Composable
internal fun SyncStatusListItem(status: SyncStatus) {
    val error = status.lastError
    val text = when {
        error != null && status.lastErrorAtMillis != null ->
            stringResource(R.string.sync_last_error_format, relativeTimeText(status.lastErrorAtMillis), error)
        status.lastSyncAtMillis != null ->
            stringResource(R.string.sync_last_sync_format, relativeTimeText(status.lastSyncAtMillis))
        else -> return
    }
    SettingsItem(headlineContent = { Text(text, style = MaterialTheme.typography.bodySmall) })
}

/** "just now", "5 min. ago", "yesterday" … for a unix timestamp. */
@Composable
internal fun relativeTimeText(unixMillis: Long): String {
    val now = System.currentTimeMillis()
    if (now - unixMillis < DateUtils.MINUTE_IN_MILLIS) return stringResource(R.string.time_just_now)
    return DateUtils.getRelativeTimeSpanString(unixMillis, now, DateUtils.MINUTE_IN_MILLIS, DateUtils.FORMAT_ABBREV_RELATIVE).toString()
}
