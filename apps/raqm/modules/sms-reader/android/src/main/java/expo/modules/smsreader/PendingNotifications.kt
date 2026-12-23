package expo.modules.smsreader

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

private const val PREFS = "raqm_pending_notifications"
private const val KEY = "items"
private const val MAX_ITEMS = 100
private const val MAX_ATTEMPTS = 10

/** Captured notifications kept on disk until JS has handled them. */
object PendingNotifications {
  @Synchronized
  fun add(context: Context, packageName: String, title: String, body: String, text: String, timestamp: Long) {
    val item = JSONObject()
      .put("id", UUID.randomUUID().toString())
      .put("packageName", packageName)
      .put("title", title)
      .put("body", body)
      .put("text", text)
      .put("timestamp", timestamp)
      .put("attempts", 0)
    val items = load(context) + item
    if (items.size > MAX_ITEMS) {
      DiagnosticLog.write(context, "notifsrc.dropped", "queue full, dropped=${items.size - MAX_ITEMS}")
    }
    save(context, items.takeLast(MAX_ITEMS))
  }

  @Synchronized
  fun list(context: Context): List<Map<String, Any>> =
    load(context).map {
      mapOf(
        "id" to it.optString("id"),
        "packageName" to it.optString("packageName"),
        "title" to it.optString("title"),
        "body" to it.optString("body"),
        "text" to it.optString("text"),
        "timestamp" to it.optLong("timestamp").toDouble(),
      )
    }

  @Synchronized
  fun isEmpty(context: Context): Boolean = load(context).isEmpty()

  @Synchronized
  fun remove(context: Context, id: String) {
    save(context, load(context).filter { it.optString("id") != id })
  }

  @Synchronized
  fun markFailed(context: Context, id: String) {
    val items = load(context)
    items.filter { it.optString("id") == id }.forEach { it.put("attempts", it.optInt("attempts") + 1) }
    val (kept, dropped) = items.partition { it.optInt("attempts") < MAX_ATTEMPTS }
    dropped.forEach {
      DiagnosticLog.write(context, "notifsrc.dropped", "gave up after $MAX_ATTEMPTS attempts, pkg=${it.optString("packageName")}")
    }
    save(context, kept)
  }

  private fun load(context: Context): List<JSONObject> =
    try {
      val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)
      if (raw == null) emptyList() else JSONArray(raw).let { a -> (0 until a.length()).map { a.getJSONObject(it) } }
    } catch (e: Exception) {
      emptyList()
    }

  private fun save(context: Context, items: List<JSONObject>) {
    // commit, not apply: the point is surviving a process death right after this
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      .edit()
      .putString(KEY, JSONArray(items).toString())
      .commit()
  }
}
