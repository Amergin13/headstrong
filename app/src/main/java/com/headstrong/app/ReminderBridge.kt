package com.headstrong.app

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import org.json.JSONObject

/**
 * Training reminders, in the Treise Android app (H1-19).
 *
 * The web page decides what a reminder says and when (src/services/nativeReminders.ts documents the messages); the
 * app only schedules it on this phone and shows it then. Nothing is sent anywhere: the text and time stay in this
 * app's own storage until the reminder shows or the page cancels it. A reminder the page sets again with the same id
 * replaces the old one, so the page keeps one up to date as the week changes.
 */
object ReminderBridge {
    private const val PREFS = "treise_reminders"
    private const val CHANNEL_ID = "training_week"
    private const val EXTRA_ID = "reminderId"
    private const val ORIGIN = "https://treise.vercel.app"

    private var send: (JSONObject) -> Unit = {}
    private var appContext: Context? = null

    fun init(context: Context, post: (JSONObject) -> Unit) {
        appContext = context.applicationContext
        send = post
    }

    fun onMessage(msg: JSONObject) {
        val context = appContext ?: return
        when (msg.optString("type")) {
            "reminder-status" -> sendStatus()
            "reminder-set" -> {
                val id = msg.optString("id")
                val at = msg.optLong("at")
                if (id.isEmpty() || at <= System.currentTimeMillis()) return
                val saved = JSONObject()
                    .put("at", at)
                    .put("title", msg.optString("title"))
                    .put("body", msg.optString("body"))
                    .put("path", msg.optString("path", "/"))
                prefs(context).edit().putString(id, saved.toString()).apply()
                schedule(context, id, at)
            }
            "reminder-cancel" -> cancel(context, msg.optString("id"))
        }
    }

    fun granted(context: Context): Boolean {
        val allowed = Build.VERSION.SDK_INT < 33 ||
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        val manager = context.getSystemService(NotificationManager::class.java)
        return allowed && (manager?.areNotificationsEnabled() ?: false)
    }

    fun sendStatus() {
        val context = appContext ?: return
        send(JSONObject().put("type", "reminder-status").put("granted", granted(context)))
    }

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    private fun pendingIntent(context: Context, id: String): PendingIntent {
        val intent = Intent(context, ReminderReceiver::class.java).putExtra(EXTRA_ID, id).setData(Uri.parse("treise-reminder://$id"))
        return PendingIntent.getBroadcast(context, id.hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    /** Inexact on purpose: a reminder about the week can show a few minutes late, and needs no exact-alarm permission. */
    private fun schedule(context: Context, id: String, at: Long) {
        val alarms = context.getSystemService(AlarmManager::class.java) ?: return
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pendingIntent(context, id))
    }

    private fun cancel(context: Context, id: String) {
        if (id.isEmpty()) return
        context.getSystemService(AlarmManager::class.java)?.cancel(pendingIntent(context, id))
        prefs(context).edit().remove(id).apply()
    }

    /** After a restart Android forgets alarms, so the saved reminders still ahead are scheduled again. */
    fun rescheduleAll(context: Context) {
        val now = System.currentTimeMillis()
        val all = prefs(context).all
        for ((id, value) in all) {
            val saved = try { JSONObject(value as String) } catch (e: Exception) { null }
            val at = saved?.optLong("at") ?: 0L
            if (at > now) schedule(context, id, at) else prefs(context).edit().remove(id).apply()
        }
    }

    fun show(context: Context, id: String) {
        val raw = prefs(context).getString(id, null) ?: return
        prefs(context).edit().remove(id).apply()
        if (!granted(context)) return
        val saved = try { JSONObject(raw) } catch (e: Exception) { return }
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        if (manager.getNotificationChannel(CHANNEL_ID) == null) {
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, "Your training week", NotificationManager.IMPORTANCE_DEFAULT).apply {
                    description = "A day for a workout that no longer fits the week, your week in review and new strength levels."
                }
            )
        }
        val path = saved.optString("path", "/").let { if (it.startsWith("/")) it else "/$it" }
        val open = Intent(Intent.ACTION_VIEW, Uri.parse(ORIGIN + path), context, LauncherActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        val tap = PendingIntent.getActivity(context, id.hashCode(), open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val notification = android.app.Notification.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification_icon)
            .setContentTitle(saved.optString("title"))
            .setContentText(saved.optString("body"))
            .setStyle(android.app.Notification.BigTextStyle().bigText(saved.optString("body")))
            .setContentIntent(tap)
            .setAutoCancel(true)
            .build()
        manager.notify(id.hashCode(), notification)
    }
}

/** Shows a reminder when its time comes, and schedules saved ones again after the phone restarts. */
class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED) {
            ReminderBridge.rescheduleAll(context)
            return
        }
        val id = intent.getStringExtra("reminderId") ?: return
        ReminderBridge.show(context, id)
    }
}

/** Asks Android (13 and later) to allow notifications when the athlete turns reminders on. Then reports back. */
class ReminderPermissionActivity : ComponentActivity() {
    private val request =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) {
            ReminderBridge.sendStatus()
            finish()
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        HealthConnectBridge.init(this)
        if (Build.VERSION.SDK_INT < 33 || ReminderBridge.granted(this)) {
            ReminderBridge.sendStatus()
            finish()
            return
        }
        try {
            request.launch(Manifest.permission.POST_NOTIFICATIONS)
        } catch (_: Exception) {
            ReminderBridge.sendStatus()
            finish()
        }
    }
}
