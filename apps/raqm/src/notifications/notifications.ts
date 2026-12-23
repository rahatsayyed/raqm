import * as Notifications from 'expo-notifications';
import type { NotificationResponse } from 'expo-notifications';
import type { NavigationContainerRef } from '@react-navigation/native';
import { getSetting } from '../db/database';
import type { MainStackParamList } from '../navigation/types';
import { useAppStore } from '../store/appStore';
import { SmsReader } from '../native/SmsReader';

const TX_CHANNEL_ID = 'raqm-tx';

const DAILY_SUMMARY_ID = 'raqm-daily-summary';
const WEEKLY_SUMMARY_ID = 'raqm-weekly-summary';
const MONTHLY_SUMMARY_ID = 'raqm-monthly-summary';

/**
 * Sets the foreground notification handler, requests POST_NOTIFICATIONS permission, and
 * creates the Android notification channel used by every notification this app posts.
 * The Category/Add note/Not An Expense actions are NOT registered here — the tx notification
 * itself is built and posted entirely natively, actions included (see
 * SmsReader.postTxNotification / TxNotifier.kt), so they're handled entirely by native code
 * (CategoryPickerActivity / NotificationActionReceiver) and never need to boot the JS/RN
 * engine — the previous expo-task-manager based path for Add note/Not An Expense was
 * unreliable specifically because that boot is exactly what aggressive OEM battery managers
 * (MIUI, ColorOS, etc.) are most likely to kill when the app process is fully dead. This
 * function still matters: it creates the 'raqm-tx' channel the native post posts into, and
 * still owns budget-alert/summary notifications, which do go through expo-notifications.
 * Safe to call multiple times (idempotent on the native side).
 */
export async function initNotifications(): Promise<void> {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });

  // Check-only: the POST_NOTIFICATIONS request belongs to the onboarding
  // PermissionNotifications page — requesting here fired the system dialog at
  // every app open before onboarding reached that page.
  await Notifications.getPermissionsAsync();

  await Notifications.setNotificationChannelAsync(TX_CHANNEL_ID, {
    name: 'Transactions',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 150, 100, 150],
    enableVibrate: true,
  });
}

/**
 * Posts the styled transaction notification (T17, T23) with the Category/Add note/Not An
 * Expense-Income actions already attached — built and posted in a single native call (see
 * SmsReader.postTxNotification / TxNotifier.kt) rather than through expo-notifications, whose
 * async post used to leave a window where the buttons were briefly missing. Tapping the
 * notification body deep-links via the native intent-extra channel (see deepLinks.ts), not
 * expo-notifications' response listener — this notification is never posted through
 * expo-notifications for it to recognize.
 */
export async function postTxNotification(
  txId: number,
  title: string,
  body: string,
  notExpenseLabel: string,
  color?: string,
): Promise<string> {
  return SmsReader.postTxNotification(title, body, color, txId, notExpenseLabel);
}

/** Cancels/removes an already-posted notification by identifier — used when a self-transfer's
 * second leg arrives and its two individual notifications need to collapse into one. */
export async function cancelTxNotification(notificationId: string): Promise<void> {
  await SmsReader.cancelTxNotification(notificationId);
}

/**
 * Posts a plain alert notification with no action category and no txId — used by Plan 5's
 * budget-threshold checks (B4/B5). Tapping it falls through to the "no txId" branch of
 * attachNotificationHandlers, which just opens the Dashboard.
 */
export async function postBudgetAlert(title: string, body: string): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    content: {
      title,
      body,
      data: {},
    },
    trigger: null,
  });
}

const CARD_DUE_PREFIX = 'raqm-card-due-';

export async function canPostNotifications(): Promise<boolean> {
  return (await Notifications.getPermissionsAsync()).granted;
}

/** Cancels scheduled card reminders whose identifier is no longer wanted. */
export async function cancelCardDueNotifications(keep: Set<string>): Promise<void> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    scheduled
      .filter((n) => n.identifier.startsWith(CARD_DUE_PREFIX) && !keep.has(n.identifier))
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
  );
}

/** `date` null posts immediately; reusing an identifier replaces the earlier schedule. */
export async function scheduleCardDueNotification(
  identifier: string,
  title: string,
  body: string,
  date: Date | null,
): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    identifier,
    content: { title, body, data: { screen: 'DuesReminders' } },
    trigger: date
      ? { type: Notifications.SchedulableTriggerInputTypes.DATE, date, channelId: TX_CHANNEL_ID }
      : null,
  });
}

/** Posts the "couldn't read a bank SMS" alert; tapping it opens the Needs Attention screen. */
export async function postParseFailureNotification(sender: string): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    content: {
      title: 'Couldn\'t read a bank message',
      body: `A message from ${sender} looks like a transaction but wasn't parsed. Tap to review.`,
      data: { screen: 'NeedsAttention' },
    },
    trigger: null,
  });
}

/**
 * Wires up the single global notification-response listener — for the notifications actually
 * still posted through expo-notifications (budget alerts, daily/weekly/monthly summaries; see
 * postBudgetAlert/scheduleSummaries below). Tx notifications no longer come through here at
 * all: they're posted entirely natively (see SmsReader.postTxNotification / TxNotifier.kt) and
 * their tap deep-links via the native intent-extra channel in deepLinks.ts instead — so `data`
 * on every response this listener sees is always `{}`, and it always navigates to the tab root.
 * - Category/Add note/Not An Expense actions: NOT handled here at all — they're natively
 *   added (see TxNotifier.kt) and handled entirely by
 *   CategoryPickerActivity/NotificationActionReceiver, so they never reach this JS listener.
 * Also handles the cold-start case: if the app was launched by tapping a notification,
 * addNotificationResponseReceivedListener never fires for that response, so we fetch it
 * explicitly via getLastNotificationResponseAsync() and run it through the same handler.
 * Returns an unsubscribe function.
 */
export function attachNotificationHandlers(
  navRef: NavigationContainerRef<MainStackParamList>,
): () => void {
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  // Cold-starting via a notification tap races AppNavigator's startup sequence (loadTxs,
  // syncDiscoveredAccounts, runDetectionJobs, initNotifications, scheduleSummaries all run
  // sequentially before NavigationContainer even mounts) — on a device with thousands of
  // transactions that can take well over 500ms. A single one-shot retry silently dropped the
  // navigation if the app wasn't ready by then, so poll instead: every 500ms, up to ~15s.
  const NAV_READY_RETRY_MS = 500;
  const NAV_READY_MAX_ATTEMPTS = 30;

  const navigateWhenReady = (navigate: () => void) => {
    if (navRef.isReady()) {
      navigate();
      return;
    }
    let attempts = 0;
    const tryNavigate = () => {
      retryTimer = null;
      if (navRef.isReady()) {
        navigate();
        return;
      }
      attempts++;
      if (attempts >= NAV_READY_MAX_ATTEMPTS) return;
      retryTimer = setTimeout(tryNavigate, NAV_READY_RETRY_MS);
    };
    retryTimer = setTimeout(tryNavigate, NAV_READY_RETRY_MS);
  };

  const handleResponse = (response: NotificationResponse) => {
    const data = response.notification.request.content.data as { txId?: number; screen?: string };

    if (response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) {
      const proceed = () => {
        if (!useAppStore.getState().isOnboardingComplete) return;
        navigateWhenReady(() => {
          if (data.screen === 'NeedsAttention') {
            navRef.navigate('NeedsAttention');
          } else if (data.screen === 'DuesReminders') {
            navRef.navigate('DuesReminders');
          } else if (typeof data.txId === 'number') {
            navRef.navigate('TransactionDetail', { transactionId: data.txId });
          } else {
            navRef.navigate('Tabs');
          }
        });
      };

      // A notification tap that cold-starts the app fires this via getLastNotificationResponseAsync
      // below, right as AppNavigator mounts — well before useAppStore's persisted
      // isOnboardingComplete finishes hydrating (it defaults to false until then). Checking it
      // immediately silently dropped the navigation, landing the user on the normal app instead
      // of TransactionDetail. Wait for hydration first so the check reads the real value.
      if (useAppStore.persist.hasHydrated()) {
        proceed();
      } else {
        const unsub = useAppStore.persist.onFinishHydration(() => {
          unsub();
          proceed();
        });
      }
    }
  };

  const sub = Notifications.addNotificationResponseReceivedListener(handleResponse);

  Notifications.getLastNotificationResponseAsync().then(response => {
    // Expo caches this response and keeps returning the SAME one on every future call —
    // including a later plain app-icon launch with no notification tap at all — until it's
    // explicitly cleared. Without clearing, tapping one transaction notification once would
    // make every subsequent cold start reopen that same TransactionDetail screen forever.
    if (response) {
      handleResponse(response);
      Notifications.clearLastNotificationResponseAsync().catch(() => {});
    }
  });

  return () => {
    if (retryTimer !== null) clearTimeout(retryTimer);
    sub.remove();
  };
}

/**
 * Returns the last calendar day (at local midnight) of the custom month period that
 * contains "now", where a period runs from `startDay` of one month to the day before
 * `startDay` of the next month. E.g. startDay=1 → last day of the current calendar month.
 * startDay=15, today=Jul 20 → period is Jul 15–Aug 14, so this returns Aug 14.
 * startDay=15, today=Jul 10 → period is Jun 15–Jul 14, so this returns Jul 14.
 */
function lastDayOfPeriod(startDay: number): Date {
  const clampedStart = Math.min(Math.max(Math.trunc(startDay), 1), 28);
  const now = new Date();

  let periodStartMonth = now.getMonth();
  let periodStartYear = now.getFullYear();
  if (now.getDate() < clampedStart) {
    periodStartMonth -= 1;
    if (periodStartMonth < 0) {
      periodStartMonth = 11;
      periodStartYear -= 1;
    }
  }

  const nextPeriodStart = new Date(periodStartYear, periodStartMonth + 1, clampedStart);
  const lastDay = new Date(nextPeriodStart.getTime() - 24 * 60 * 60 * 1000);
  lastDay.setHours(0, 0, 0, 0);
  return lastDay;
}

async function cancelIfScheduled(identifier: string): Promise<void> {
  try {
    await Notifications.cancelScheduledNotificationAsync(identifier);
  } catch {
    // not scheduled — nothing to cancel
  }
}

/**
 * Reads notif_daily / notif_weekly / notif_monthly (T22) and month_start_day, cancels any
 * previously scheduled summary notifications by fixed identifier, then re-schedules the
 * ones that are enabled. Safe to call repeatedly (on app launch and whenever a Settings
 * toggle changes) — it is fully idempotent.
 */
export async function scheduleSummaries(): Promise<void> {
  // Three independent identifiers, no shared state between them — safe to cancel in parallel
  // rather than three sequential native-bridge round trips on every app launch.
  await Promise.all([
    cancelIfScheduled(DAILY_SUMMARY_ID),
    cancelIfScheduled(WEEKLY_SUMMARY_ID),
    cancelIfScheduled(MONTHLY_SUMMARY_ID),
  ]);

  const [dailyEnabled, weeklyEnabled, monthlyEnabled, monthStartDayRaw] = await Promise.all([
    getSetting('notif_daily'),
    getSetting('notif_weekly'),
    getSetting('notif_monthly'),
    getSetting('month_start_day'),
  ]);

  // Same reasoning as the cancel step above: three independent identifiers, no shared state —
  // each scheduleNotificationAsync call is its own native-bridge round trip, and running them
  // sequentially was measured taking 7+ seconds on-device on app cold start.
  await Promise.all([
    (dailyEnabled ?? '1') === '1'
      ? Notifications.scheduleNotificationAsync({
          identifier: DAILY_SUMMARY_ID,
          content: {
            title: 'Daily summary',
            body: 'Your daily spend summary is ready.',
            data: {},
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DAILY,
            hour: 21,
            minute: 0,
            channelId: TX_CHANNEL_ID,
          },
        })
      : Promise.resolve(),

    (weeklyEnabled ?? '1') === '1'
      ? Notifications.scheduleNotificationAsync({
          identifier: WEEKLY_SUMMARY_ID,
          content: {
            title: 'Weekly summary',
            body: 'Your weekly spend summary is ready.',
            data: {},
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
            weekday: 1, // 1 = Sunday per expo-notifications convention
            hour: 20,
            minute: 0,
            channelId: TX_CHANNEL_ID,
          },
        })
      : Promise.resolve(),

    (async () => {
      if ((monthlyEnabled ?? '1') !== '1') return;
      const startDay = Number(monthStartDayRaw ?? '1');
      const fireDate = lastDayOfPeriod(startDay);
      fireDate.setHours(20, 0, 0, 0);
      if (fireDate.getTime() <= Date.now()) return;

      await Notifications.scheduleNotificationAsync({
        identifier: MONTHLY_SUMMARY_ID,
        content: {
          title: 'Monthly summary',
          body: 'Your monthly spend summary is ready.',
          data: {},
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: fireDate,
          channelId: TX_CHANNEL_ID,
        },
      });
    })(),
  ]);
}

/**
 * Alias so Plan 5's Settings screen can call `rescheduleSummaries()` after toggling
 * notif_daily/notif_weekly/notif_monthly or changing month_start_day — same function,
 * named for readability at the call site.
 */
export const rescheduleSummaries = scheduleSummaries;
