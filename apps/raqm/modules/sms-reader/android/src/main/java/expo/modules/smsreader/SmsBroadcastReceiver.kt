package expo.modules.smsreader

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import android.util.Log
import androidx.core.content.ContextCompat
import com.facebook.react.HeadlessJsTaskService

private const val TAG = "RaqmSms"

class SmsBroadcastReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    Log.d(TAG, "SmsBroadcastReceiver.onReceive fired, action=${intent.action}")
    if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return

    val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent) ?: return
    // A long SMS arrives as several parts in one intent, so join them per sender
    for ((sender, parts) in messages.groupBy { it.originatingAddress ?: "" }) {
      val body = parts.mapNotNull { it.messageBody }.joinToString("")
      if (body.isEmpty()) continue
      val timestamp = parts.first().timestampMillis
      Log.d(TAG, "starting HeadlessSmsTaskService, sender=$sender")

      // Previously this forwarded a local broadcast to a receiver registered dynamically
      // by SmsReaderModule's OnCreate — which only exists while the app's JS/React
      // context is alive. Once Android kills the process (no foreground service was
      // keeping it around), that receiver doesn't exist and the broadcast went nowhere —
      // exactly why live SMS only worked with the app open. HeadlessJsTaskService boots a
      // JS instance (or reuses the existing one, if the app is already running) to run
      // the "SmsBackgroundTask" registered in index.ts, independent of any mounted screen.
      fun buildIntent(foreground: Boolean) = Intent(context, HeadlessSmsTaskService::class.java).apply {
        putExtra("body", body)
        putExtra("sender", sender)
        putExtra("timestamp", timestamp)
        putExtra("appWasForeground", foreground)
      }

      try {
        if (AppProcess.isForeground(context)) {
          context.startService(buildIntent(foreground = true))
        } else {
          ContextCompat.startForegroundService(context, buildIntent(foreground = false))
        }
        HeadlessJsTaskService.acquireWakeLockNow(context)
      } catch (e: IllegalStateException) {
        // The foreground check can race with the app being backgrounded a moment later —
        // fall back to the always-safe foreground-service path rather than dropping the SMS.
        Log.w(TAG, "startService rejected (app went background?), retrying as foreground service", e)
        try {
          ContextCompat.startForegroundService(context, buildIntent(foreground = false))
          HeadlessJsTaskService.acquireWakeLockNow(context)
        } catch (e2: Exception) {
          Log.e(TAG, "failed to start HeadlessSmsTaskService (fallback)", e2)
        }
      } catch (e: Exception) {
        Log.e(TAG, "failed to start HeadlessSmsTaskService", e)
      }
    }
  }
}
