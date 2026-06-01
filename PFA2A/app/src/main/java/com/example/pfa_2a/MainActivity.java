package com.example.pfa_2a;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.util.Log;
import android.view.View;
import android.widget.Button;
import android.widget.Toast;

import androidx.activity.EdgeToEdge;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import com.google.firebase.database.DatabaseReference;
import com.google.firebase.database.FirebaseDatabase;
import com.google.firebase.messaging.FirebaseMessaging;

import java.util.HashMap;
import java.util.Map;

public class MainActivity extends AppCompatActivity {

    private RecyclerView recyclerView;
    private NotificationAdapter adapter;
    private View layoutEmptyState;
    private Button btnClearAll;
    private static final String TAG = "MainActivity";

    private final ActivityResultLauncher<String> requestPermissionLauncher =
            registerForActivityResult(new ActivityResultContracts.RequestPermission(), isGranted -> {
                if (isGranted) {
                    Toast.makeText(this, "Notifications enabled", Toast.LENGTH_SHORT).show();
                    getFcmToken();
                } else {
                    Toast.makeText(this, "Notifications disabled", Toast.LENGTH_LONG).show();
                }
            });

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        setContentView(R.layout.activity_main);

        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.main), (v, insets) -> {
            Insets systemBars = insets.getInsets(WindowInsetsCompat.Type.systemBars());
            v.setPadding(systemBars.left, systemBars.top, systemBars.right, systemBars.bottom);
            return insets;
        });

        recyclerView = findViewById(R.id.recyclerViewNotifications);
        layoutEmptyState = findViewById(R.id.layoutEmptyState);
        btnClearAll = findViewById(R.id.btnClearAll);
        
        recyclerView.setLayoutManager(new LinearLayoutManager(this));
        adapter = new NotificationAdapter();
        recyclerView.setAdapter(adapter);

        btnClearAll.setOnClickListener(v -> {
            new Thread(() -> {
                AppDatabase.getDatabase(this).notificationDao().deleteAll();
            }).start();
        });

        // Vérifier si l'app a été ouverte depuis une notification (cas où l'app était fermée)
        handleIntent(getIntent());

        askNotificationPermission();
        observeNotifications();
        getFcmToken();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleIntent(intent);
    }

    private void handleIntent(Intent intent) {
        if (intent != null && intent.getExtras() != null) {
            String title = intent.getExtras().getString("title");
            String body = intent.getExtras().getString("body");
            
            // Si on a des données de notification, on les enregistre
            if (title != null || body != null) {
                NotificationEntity notification = new NotificationEntity(
                        title != null ? title : "Notification",
                        body != null ? body : "",
                        "", // payload optionnel
                        System.currentTimeMillis(),
                        true
                );
                
                new Thread(() -> {
                    AppDatabase.getDatabase(this).notificationDao().insert(notification);
                }).start();
            }
        }
    }

    private void getFcmToken() {
        FirebaseMessaging.getInstance().getToken()
            .addOnCompleteListener(task -> {
                if (!task.isSuccessful()) {
                    Log.w("FCM_TOKEN", "Echec de récupération du token", task.getException());
                    return;
                }
                String token = task.getResult();
                Log.d("FCM_TOKEN", "Mon Token est : " + token);
                saveTokenToRealtimeDatabase(token);
            });
    }

    private void saveTokenToRealtimeDatabase(String token) {
        String androidId = Settings.Secure.getString(getContentResolver(), Settings.Secure.ANDROID_ID);
        DatabaseReference database = FirebaseDatabase.getInstance().getReference("devices");
        
        Map<String, Object> deviceData = new HashMap<>();
        deviceData.put("token", token);
        deviceData.put("deviceName", Build.MODEL);
        deviceData.put("lastUpdated", System.currentTimeMillis());

        database.child(androidId).setValue(deviceData);
    }

    private void observeNotifications() {
        AppDatabase.getDatabase(this).notificationDao().getAllNotifications()
                .observe(this, notifications -> {
                    if (notifications == null || notifications.isEmpty()) {
                        layoutEmptyState.setVisibility(View.VISIBLE);
                        recyclerView.setVisibility(View.GONE);
                        btnClearAll.setVisibility(View.GONE);
                    } else {
                        layoutEmptyState.setVisibility(View.GONE);
                        recyclerView.setVisibility(View.VISIBLE);
                        btnClearAll.setVisibility(View.VISIBLE);
                        adapter.setNotifications(notifications);
                    }
                });
    }

    private void askNotificationPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) !=
                    PackageManager.PERMISSION_GRANTED) {
                requestPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS);
            }
        }
    }
}
