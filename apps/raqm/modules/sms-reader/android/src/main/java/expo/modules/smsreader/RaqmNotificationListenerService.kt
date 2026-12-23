package expo.modules.smsreader

import android.app.Notification
import android.content.Context
import android.content.Intent
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import androidx.core.content.ContextCompat
import com.facebook.react.HeadlessJsTaskService

private val KNOWN_SMS_PACKAGES = setOf(
  "com.google.android.apps.messaging",
  "com.samsung.android.messaging",
  "com.android.mms",
)

private val AMOUNT_HINT = Regex("\\d")

private const val REPOST_WINDOW_MS = 60_000L
private const val SAME_KEY_BURST_MS = 3_000L
private const val SAME_POST_WINDOW_MS = 24 * 60 * 60 * 1000L
private const val REPOST_CACHE_MAX = 100

class RaqmNotificationListenerService : NotificationListenerService() {

  private class Seen(val key: String, val postWhen: Long, val content: String, var at: Long)

  private val recentlyForwarded = ArrayDeque<Seen>()

  companion object {
    @Volatile
    private var instance: RaqmNotificationListenerService? = null

    /** Hides SMS-app alerts that were posted before Raqm's own. Never throws. */
    fun dismissAlertedSms() {
      try {
        val service = instance ?: return
        service.activeNotifications?.forEach { service.dismissIfAlerted(it) }
      } catch (e: Exception) {
        instance?.let { DiagnosticLog.write(it, "notifsrc.dismiss_failed", e.javaClass.simpleName) }
      }
    }
  }

  override fun onListenerConnected() {
    super.onListenerConnected()
    try {
      instance = this
      if (!PendingNotifications.isEmpty(this)) startProcessing()
    } catch (e: Exception) {
      DiagnosticLog.write(this, "notifsrc.connect_failed", e.javaClass.simpleName)
    }
  }

  override fun onListenerDisconnected() {
    instance = null
    super.onListenerDisconnected()
  }

  override fun onNotificationPosted(sbn: StatusBarNotification) {
    super.onNotificationPosted(sbn)

    try {
      instance = this
      if (sbn.packageName in KNOWN_SMS_PACKAGES) {
        dismissIfAlerted(sbn)
        return
      }
      forwardIfMonitored(sbn)
    } catch (e: Exception) {
      // Never crash the listener — Android revokes notification access on crash
    }
  }

  private fun dismissIfAlerted(sbn: StatusBarNotification) {
    if (sbn.packageName in KNOWN_SMS_PACKAGES && SmsAlerts.claim(sbn)) cancelNotification(sbn.key)
  }

  private fun forwardIfMonitored(sbn: StatusBarNotification) {
    if (sbn.packageName !in MonitoredApps.get(this)) return

    // Group summaries repeat their children; ongoing notifications are progress, not events
    val flags = sbn.notification.flags
    if (flags and Notification.FLAG_GROUP_SUMMARY != 0) return
    if (flags and Notification.FLAG_ONGOING_EVENT != 0) return

    val extras = sbn.notification.extras
    val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: ""
    val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString() ?: ""
    val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString() ?: ""
    val lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)?.map { it.toString() } ?: emptyList()
    val body = fullestBody(text, bigText, lines)

    val combined = "$title\n$body"
    if (!AMOUNT_HINT.containsMatchIn(combined) || OTP_PATTERN.containsMatchIn(combined)) return
    if (isRepost(sbn, "$title|$body")) {
      DiagnosticLog.write(this, "notifsrc.repost_skipped", "pkg=${sbn.packageName}")
      return
    }

    DiagnosticLog.write(this, "notifsrc.captured", "pkg=${sbn.packageName}")
    PendingNotifications.add(this, sbn.packageName, title, body, text, sbn.postTime)
    startProcessing()
  }

  private fun fullestBody(text: String, bigText: String, lines: List<String>): String {
    if (bigText.isNotBlank() && bigText.length >= text.length) return bigText
    // Several lines with numbers is a digest of separate alerts, not one fuller message
    val isDigest = lines.count { AMOUNT_HINT.containsMatchIn(it) } > 1
    val joined = lines.joinToString("\n")
    if (!isDigest && joined.length > text.length) return joined
    if (text.isNotBlank()) return text
    return lines.lastOrNull { AMOUNT_HINT.containsMatchIn(it) } ?: ""
  }

  // Apps repost on every update; a second identical payment arrives with a new `when`
  private fun isRepost(sbn: StatusBarNotification, content: String): Boolean {
    val now = System.currentTimeMillis()
    val postWhen = sbn.notification.`when`
    recentlyForwarded.removeAll { now - it.at > SAME_POST_WINDOW_MS }
    val alertOnce = sbn.notification.flags and Notification.FLAG_ONLY_ALERT_ONCE != 0
    val digits = content.filter { it.isDigit() }

    val repost = recentlyForwarded.any { seen ->
      if (!seen.key.startsWith("${sbn.packageName}#")) return@any false
      val sameKey = seen.key == "${sbn.packageName}#${sbn.key}"
      val age = now - seen.at
      if (sameKey && seen.postWhen == postWhen) {
        seen.content == content || (age < REPOST_WINDOW_MS && seen.content.filter { it.isDigit() } == digits)
      } else {
        seen.content == content && age < REPOST_WINDOW_MS &&
          (seen.postWhen == postWhen || (sameKey && (alertOnce || age < SAME_KEY_BURST_MS)))
      }
    }
    if (!repost) {
      recentlyForwarded.addLast(Seen("${sbn.packageName}#${sbn.key}", postWhen, content, now))
      while (recentlyForwarded.size > REPOST_CACHE_MAX) recentlyForwarded.removeFirst()
    }
    return repost
  }

  private fun startProcessing() {
    fun intent(context: Context, foreground: Boolean) =
      Intent(context, HeadlessSmsTaskService::class.java).apply {
        putExtra("task", "NotificationBackgroundTask")
        putExtra("appWasForeground", foreground)
      }

    try {
      if (AppProcess.isForeground(this)) {
        startService(intent(this, true))
      } else {
        ContextCompat.startForegroundService(this, intent(this, false))
      }
      HeadlessJsTaskService.acquireWakeLockNow(this)
    } catch (e: IllegalStateException) {
      // The foreground check can race with the app being backgrounded a moment later
      try {
        ContextCompat.startForegroundService(this, intent(this, false))
        HeadlessJsTaskService.acquireWakeLockNow(this)
      } catch (e2: Exception) {
        DiagnosticLog.write(this, "notifsrc.forward_failed", e2.javaClass.simpleName)
      }
    } catch (e: Exception) {
      DiagnosticLog.write(this, "notifsrc.forward_failed", e.javaClass.simpleName)
    }
  }
}
