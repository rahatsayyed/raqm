package expo.modules.smsreader.widget

import android.content.Context
import android.content.Intent
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.LocalSize
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.LinearProgressIndicator
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import expo.modules.smsreader.QuickAdd

@Composable
private fun Card(context: Context, appWidgetId: Int, title: String, empty: String?, content: @Composable () -> Unit) {
  val openApp = actionStartActivity(QuickAdd.mainActivityIntent(context, quickAdd = false) ?: Intent())
  Column(
    modifier = GlanceModifier
      .fillMaxSize()
      .background(WidgetAppearance.background(context, appWidgetId))
      .cornerRadius(20.dp)
      .padding(14.dp)
      .clickable(openApp),
  ) {
    Text(
      text = title,
      style = TextStyle(color = ColorProvider(WidgetTheme.OnSurfaceVariant), fontSize = 11.sp, fontWeight = FontWeight.Medium),
    )
    Spacer(modifier = GlanceModifier.height(8.dp))
    if (empty != null) {
      Text(text = empty, style = TextStyle(color = ColorProvider(WidgetTheme.OnSurfaceVariant), fontSize = 13.sp))
    } else {
      content()
    }
  }
}

@Composable
private fun Line(label: String, value: String, valueColor: androidx.compose.ui.graphics.Color) {
  Row(modifier = GlanceModifier.fillMaxWidth()) {
    Text(
      text = label,
      style = TextStyle(color = ColorProvider(WidgetTheme.OnSurface), fontSize = 13.sp),
      maxLines = 1,
      modifier = GlanceModifier.defaultWeight(),
    )
    Text(text = value, style = TextStyle(color = ColorProvider(valueColor), fontSize = 12.sp), maxLines = 1)
  }
}

class UpcomingBillsWidget : GlanceAppWidget() {
  override val sizeMode = SizeMode.Exact

  override suspend fun provideGlance(context: Context, id: GlanceId) {
    val bills = WidgetData.upcomingBills(context, 5)
    val appWidgetId = GlanceAppWidgetManager(context).getAppWidgetId(id)
    provideContent {
      Card(context, appWidgetId, "Next bills", if (bills.isEmpty()) "No bills coming up" else null) {
        bills.take(if (LocalSize.current.height >= 180.dp) 5 else 2).forEach { bill ->
          Line(bill.name, bill.amount, WidgetTheme.OnSurface)
          Text(
            text = bill.due,
            style = TextStyle(
              color = ColorProvider(if (bill.overdue) WidgetTheme.ErrorMuted else WidgetTheme.OnSurfaceVariant),
              fontSize = 10.sp,
            ),
          )
          Spacer(modifier = GlanceModifier.height(6.dp))
        }
      }
    }
  }
}

class GoalsWidget : GlanceAppWidget() {
  override val sizeMode = SizeMode.Exact

  override suspend fun provideGlance(context: Context, id: GlanceId) {
    val goals = WidgetData.goals(context)
    val appWidgetId = GlanceAppWidgetManager(context).getAppWidgetId(id)
    provideContent {
      Card(context, appWidgetId, "Savings goals", if (goals.isEmpty()) "No goals yet" else null) {
        goals.take(if (LocalSize.current.height >= 180.dp) 4 else 2).forEach { goal ->
          Line(goal.name, "${(goal.ratio * 100).toInt()}%", WidgetTheme.Primary)
          Spacer(modifier = GlanceModifier.height(4.dp))
          LinearProgressIndicator(
            progress = goal.ratio,
            color = ColorProvider(WidgetTheme.Primary),
            backgroundColor = ColorProvider(WidgetTheme.SurfaceContainerHigh),
            modifier = GlanceModifier.fillMaxWidth().height(6.dp),
          )
          Spacer(modifier = GlanceModifier.height(8.dp))
        }
      }
    }
  }
}

class UpcomingBillsWidgetReceiver : GlanceAppWidgetReceiver() {
  override val glanceAppWidget: GlanceAppWidget = UpcomingBillsWidget()

  override fun onDeleted(context: Context, appWidgetIds: IntArray) {
    super.onDeleted(context, appWidgetIds)
    appWidgetIds.forEach { WidgetPrefs.clear(context, it) }
  }
}

class GoalsWidgetReceiver : GlanceAppWidgetReceiver() {
  override val glanceAppWidget: GlanceAppWidget = GoalsWidget()

  override fun onDeleted(context: Context, appWidgetIds: IntArray) {
    super.onDeleted(context, appWidgetIds)
    appWidgetIds.forEach { WidgetPrefs.clear(context, it) }
  }
}
