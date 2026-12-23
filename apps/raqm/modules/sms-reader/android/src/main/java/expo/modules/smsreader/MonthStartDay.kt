package expo.modules.smsreader

import android.content.Context

/** SharedPreferences mirror of JS month_start_day, so widgets need no second SQLite connection. */
object MonthStartDay {
  const val LAST_WORKING_DAY = 0
  private const val PREFS = "raqm_period"
  private const val KEY_DAY = "month_start_day"

  fun set(context: Context, day: Int) {
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      .edit()
      .putInt(KEY_DAY, day.coerceIn(LAST_WORKING_DAY, 28))
      .apply()
  }

  fun get(context: Context): Int =
    try {
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        .getInt(KEY_DAY, 1)
        .coerceIn(LAST_WORKING_DAY, 28)
    } catch (e: Exception) {
      1
    }
}
