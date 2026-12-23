package expo.modules.smsreader

import android.app.Notification
import android.content.Context
import android.os.Bundle
import android.os.SystemClock
import android.service.notification.StatusBarNotification
import androidx.core.app.NotificationManagerCompat

private const val TTL_MS = 10 * 60_000L
private const val MAX_ENTRIES = 50
private const val MIN_TRUNCATED_LEN = 40

val OTP_PATTERN = Regex(
  "(?<![a-z])otps?(?![a-z])|one[-\\s]?time (password|passcode|pin)|verification code|secure code",
  RegexOption.IGNORE_CASE,
)

/** Bank SMS that Raqm has posted its own alert for; only those may have the SMS app's alert hidden. */
object SmsAlerts {
  private class Entry(val body: String, val at: Long) {
    var consumedBy: String? = null
  }

  private val entries = ArrayDeque<Entry>()

  @Synchronized
  fun record(context: Context, body: String) {
    val manager = NotificationManagerCompat.from(context)
    if (!manager.areNotificationsEnabled()) return
    if (manager.getNotificationChannelCompat("raqm-tx")?.importance == NotificationManagerCompat.IMPORTANCE_NONE) return
    entries.addLast(Entry(normalize(body), SystemClock.elapsedRealtime()))
    while (entries.size > MAX_ENTRIES) entries.removeFirst()
  }

  /** True only when every message in the notification is one Raqm already alerted on. */
  @Synchronized
  fun claim(sbn: StatusBarNotification): Boolean {
    val now = SystemClock.elapsedRealtime()
    entries.removeAll { now - it.at > TTL_MS }
    if (entries.isEmpty()) return false
    // Cancelling a group summary would take every child with it
    if (sbn.notification.flags and Notification.FLAG_GROUP_SUMMARY != 0) return false

    val extras = sbn.notification.extras
    if (allText(extras).any { OTP_PATTERN.containsMatchIn(it) }) return false

    val owner = "${sbn.key}|${sbn.notification.`when`}"
    val messages = messageTexts(extras)
    if (messages.isNotEmpty()) {
      val older = messages.dropLast(1)
      if (older.any { text -> entries.none { matches(text, it.body) } }) return false
      return take(listOf(messages.last()), owner)
    }
    val body = listOf(Notification.EXTRA_BIG_TEXT, Notification.EXTRA_TEXT)
      .mapNotNull { extras.getCharSequence(it)?.toString() }
      .maxByOrNull { it.length } ?: return false
    val lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)?.map { it.toString() } ?: emptyList()
    return take(if (lines.size > 1) lines else listOf(body), owner)
  }

  private fun take(texts: List<String>, owner: String): Boolean {
    val used = mutableListOf<Entry>()
    for (text in texts) {
      val entry = entries.firstOrNull {
        it !in used && (it.consumedBy == null || it.consumedBy == owner) && matches(text, it.body)
      } ?: return false
      used.add(entry)
    }
    used.forEach { it.consumedBy = owner }
    return used.isNotEmpty()
  }

  private fun matches(text: String, body: String): Boolean {
    val shown = normalize(text)
    if (shown == body) return true
    val stem = shown.removeSuffix("…").removeSuffix("...").trim()
    return stem.length >= MIN_TRUNCATED_LEN && body.startsWith(stem)
  }

  private fun normalize(value: String): String = value.replace(Regex("\\s+"), " ").trim()

  private fun messageTexts(extras: Bundle): List<String> {
    @Suppress("DEPRECATION")
    val raw = extras.getParcelableArray(Notification.EXTRA_MESSAGES) ?: return emptyList()
    return raw.mapNotNull { (it as? Bundle)?.getCharSequence("text")?.toString() }
  }

  private fun allText(extras: Bundle): List<String> {
    val single = listOf(Notification.EXTRA_TITLE, Notification.EXTRA_TEXT, Notification.EXTRA_BIG_TEXT)
      .mapNotNull { extras.getCharSequence(it)?.toString() }
    val lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)?.map { it.toString() } ?: emptyList()
    return single + lines + messageTexts(extras)
  }
}
