package expo.modules.smsreader

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import java.io.File
import java.util.UUID

/** Shared content waits in memory, so no other app can inject it through MainActivity extras. */
object PendingShare {
  private var value: Pair<String?, String?>? = null

  @Synchronized fun put(text: String?, imageUri: String?) { value = text to imageUri }

  @Synchronized fun take(): Pair<String?, String?>? = value.also { value = null }
}

/** Takes a shared SMS, text or receipt picture and opens the app to pre-fill Add; books nothing. */
class ShareReceiverActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val shared = intent
    // Finishing only after the copy keeps the sender's URI permission alive
    Thread {
      try {
        receive(shared)
      } catch (e: Exception) {
        DiagnosticLog.write(applicationContext, "Share", "Could not read shared content: ${e.message}")
      }
      runOnUiThread { finish() }
    }.start()
  }

  private fun receive(shared: Intent) {
    if (shared.action != Intent.ACTION_SEND) return
    val text = shared.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.take(MAX_TEXT)?.takeIf { it.isNotBlank() }
    val image = if (shared.type?.startsWith("image/") == true) copyImage(this, streamOf(shared)) else null
    if (text == null && image == null) return
    PendingShare.put(text, image)
    runOnUiThread { QuickAdd.mainActivityIntent(this, quickAdd = false)?.let { startActivity(it) } }
  }

  @Suppress("DEPRECATION")
  private fun streamOf(shared: Intent): Uri? =
    if (Build.VERSION.SDK_INT >= 33) shared.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
    else shared.getParcelableExtra(Intent.EXTRA_STREAM) as? Uri

  // Only other apps' content URIs: a file path or our own provider could name private files.
  private fun copyImage(context: Context, uri: Uri?): String? {
    if (uri == null || uri.scheme != "content") return null
    if (uri.authority?.substringAfterLast('@')?.startsWith(context.packageName) == true) return null
    val dir = File(context.cacheDir, "shared").apply { mkdirs() }
    dir.listFiles()?.filter { System.currentTimeMillis() - it.lastModified() > DAY_MS }?.forEach { it.delete() }
    val extension = if (context.contentResolver.getType(uri) == "image/png") "png" else "jpg"
    val target = File(dir, "${UUID.randomUUID()}.$extension")
    val input = context.contentResolver.openInputStream(uri) ?: return null
    var total = 0L
    try {
      input.use { source ->
        target.outputStream().use { out ->
          val buffer = ByteArray(64 * 1024)
          while (true) {
            val read = source.read(buffer)
            if (read < 0) break
            total += read
            if (total > MAX_IMAGE) break
            out.write(buffer, 0, read)
          }
        }
      }
    } catch (e: Exception) {
      target.delete()
      throw e
    }
    if (total == 0L || total > MAX_IMAGE) {
      target.delete()
      return null
    }
    return Uri.fromFile(target).toString()
  }

  private companion object {
    const val MAX_TEXT = 4000
    const val MAX_IMAGE = 20L * 1024 * 1024
    const val DAY_MS = 24L * 60 * 60 * 1000
  }
}
