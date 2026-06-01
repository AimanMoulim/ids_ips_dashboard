package com.example.pfa_2a;

import androidx.room.Entity;
import androidx.room.PrimaryKey;

@Entity(tableName = "notifications")
public class NotificationEntity {
    @PrimaryKey(autoGenerate = true)
    public int id;

    public String title;
    public String body;
    public String payload; // Store JSON string
    public long timestamp;
    public boolean isRead;

    public NotificationEntity(String title, String body, String payload, long timestamp, boolean isRead) {
        this.title = title;
        this.body = body;
        this.payload = payload;
        this.timestamp = timestamp;
        this.isRead = isRead;
    }
}
