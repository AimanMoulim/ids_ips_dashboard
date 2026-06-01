package com.example.pfa_2a;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;

import com.google.firebase.database.DatabaseReference;
import com.google.firebase.database.FirebaseDatabase;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import org.json.JSONObject;

import java.util.HashMap;
import java.util.Map;

public class MyFirebaseMessagingService extends FirebaseMessagingService {

    private static final String TAG = "MyFirebaseMsgService";
    private static final String CHANNEL_ID = "fcm_default_channel";

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        Log.d(TAG, "From: " + remoteMessage.getFrom());

        String title = null;
        String body = null;
        String payload = "";

        // Handle notification payload
        if (remoteMessage.getNotification() != null) {
            title = remoteMessage.getNotification().getTitle();
            body = remoteMessage.getNotification().getBody();
        }

        // Handle data payload
        if (remoteMessage.getData().size() > 0) {
            Map<String, String> data = remoteMessage.getData();
            payload = new JSONObject(data).toString();

            if (title == null && data.containsKey("title")) title = data.get("title");
            if (body == null && data.containsKey("body")) body = data.get("body");
        }

        if (title == null) title = "New Notification";
        if (body == null) body = "";

        saveToDatabase(title, body, payload);
        sendNotification(title, body);
    }

    private void saveToDatabase(String title, String body, String payload) {
        NotificationEntity notification = new NotificationEntity(
                title, body, payload, System.currentTimeMillis(), false
        );

        AppDatabase.databaseWriteExecutor.execute(() -> {
            AppDatabase.getDatabase(getApplicationContext())
                    .notificationDao()
                    .insert(notification);
            Log.d(TAG, "Notification saved to database");
        });
    }

    private void sendNotification(String title, String messageBody) {
        Intent intent = new Intent(this, MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pendingIntent = PendingIntent.getActivity(this, 0, intent,
                PendingIntent.FLAG_IMMUTABLE);

        Uri defaultSoundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        NotificationCompat.Builder notificationBuilder =
                new NotificationCompat.Builder(this, CHANNEL_ID)
                        .setSmallIcon(android.R.drawable.ic_dialog_info)
                        .setContentTitle(title)
                        .setContentText(messageBody)
                        .setAutoCancel(true)
                        .setSound(defaultSoundUri)
                        .setContentIntent(pendingIntent)
                        .setPriority(NotificationCompat.PRIORITY_HIGH);

        NotificationManager notificationManager =
                (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID,
                    "FCM Notifications",
                    NotificationManager.IMPORTANCE_HIGH);
            notificationManager.createNotificationChannel(channel);
        }

        int notificationId = (int) System.currentTimeMillis();
        notificationManager.notify(notificationId, notificationBuilder.build());
    }

    /**
     * Called when FCM token is refreshed (reinstall, cache clear, etc.)
     * CRITICAL: Must re-save the new token to Firebase RTDB so the backend
     * always has a valid token to send push notifications.
     */
    @Override
    public void onNewToken(@NonNull String token) {
        Log.d(TAG, "Token refreshed: " + token);
        saveNewTokenToRealtimeDatabase(token);
    }

    private void saveNewTokenToRealtimeDatabase(String token) {
        String androidId = Settings.Secure.getString(
                getContentResolver(), Settings.Secure.ANDROID_ID);
        DatabaseReference database = FirebaseDatabase.getInstance().getReference("devices");

        Map<String, Object> deviceData = new HashMap<>();
        deviceData.put("token", token);
        deviceData.put("deviceName", Build.MODEL);
        deviceData.put("lastUpdated", System.currentTimeMillis());

        database.child(androidId).setValue(deviceData)
                .addOnSuccessListener(unused ->
                        Log.d(TAG, "New token saved to Firebase RTDB for device: " + androidId))
                .addOnFailureListener(e ->
                        Log.e(TAG, "Failed to save new token to Firebase RTDB", e));
    }
}

