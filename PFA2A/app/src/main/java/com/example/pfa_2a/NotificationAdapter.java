package com.example.pfa_2a;

import android.text.format.DateFormat;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;
import android.graphics.Color;
import android.content.res.ColorStateList;
import org.json.JSONObject;

import androidx.annotation.NonNull;
import androidx.recyclerview.widget.RecyclerView;

import com.google.android.material.card.MaterialCardView;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.Locale;

public class NotificationAdapter extends RecyclerView.Adapter<NotificationAdapter.NotificationViewHolder> {

    private List<NotificationEntity> notifications = new ArrayList<>();

    @NonNull
    @Override
    public NotificationViewHolder onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
        View view = LayoutInflater.from(parent.getContext())
                .inflate(R.layout.item_notification, parent, false);
        return new NotificationViewHolder(view);
    }

    @Override
    public void onBindViewHolder(@NonNull NotificationViewHolder holder, int position) {
        NotificationEntity notification = notifications.get(position);
        holder.textViewTitle.setText(notification.title);
        holder.textViewBody.setText(notification.body);
        
        Calendar cal = Calendar.getInstance(Locale.ENGLISH);
        cal.setTimeInMillis(notification.timestamp);
        String date = DateFormat.format("dd-MM-yyyy HH:mm:ss", cal).toString();
        holder.textViewTimestamp.setText(date);

        // Reset default styling
        holder.cardView.setStrokeColor(Color.parseColor("#E0E0E0"));
        holder.cardView.setCardBackgroundColor(Color.WHITE);

        // Parse severity from payload and display colored badge
        try {
            if (notification.payload != null && !notification.payload.isEmpty()) {
                JSONObject json = new JSONObject(notification.payload);
                if (json.has("severity")) {
                    String sevStr = json.getString("severity");
                    holder.textViewSeverityBadge.setVisibility(View.VISIBLE);
                    if ("1".equals(sevStr) || "high".equalsIgnoreCase(sevStr)) {
                        holder.textViewSeverityBadge.setText("HIGH");
                        holder.textViewSeverityBadge.setBackgroundTintList(
                                ColorStateList.valueOf(Color.parseColor("#EF4444"))
                        );
                        holder.cardView.setStrokeColor(Color.parseColor("#EF4444"));
                        holder.cardView.setCardBackgroundColor(Color.parseColor("#FFF5F5"));
                    } else if ("2".equals(sevStr) || "medium".equalsIgnoreCase(sevStr)) {
                        holder.textViewSeverityBadge.setText("MEDIUM");
                        holder.textViewSeverityBadge.setBackgroundTintList(
                                ColorStateList.valueOf(Color.parseColor("#F97316"))
                        );
                        holder.cardView.setStrokeColor(Color.parseColor("#F97316"));
                        holder.cardView.setCardBackgroundColor(Color.parseColor("#FFF7ED"));
                    } else {
                        holder.textViewSeverityBadge.setText("LOW");
                        holder.textViewSeverityBadge.setBackgroundTintList(
                                ColorStateList.valueOf(Color.parseColor("#EAB308"))
                        );
                        holder.cardView.setStrokeColor(Color.parseColor("#EAB308"));
                        holder.cardView.setCardBackgroundColor(Color.parseColor("#FEFCE8"));
                    }
                } else {
                    holder.textViewSeverityBadge.setVisibility(View.GONE);
                }
            } else {
                holder.textViewSeverityBadge.setVisibility(View.GONE);
            }
        } catch (Exception e) {
            holder.textViewSeverityBadge.setVisibility(View.GONE);
        }
    }

    @Override
    public int getItemCount() {
        return notifications.size();
    }

    public void setNotifications(List<NotificationEntity> notifications) {
        this.notifications = notifications;
        notifyDataSetChanged();
    }

    static class NotificationViewHolder extends RecyclerView.ViewHolder {
        MaterialCardView cardView;
        TextView textViewTitle, textViewBody, textViewTimestamp, textViewSeverityBadge;

        public NotificationViewHolder(@NonNull View itemView) {
            super(itemView);
            cardView = (MaterialCardView) itemView;
            textViewTitle = itemView.findViewById(R.id.textViewTitle);
            textViewBody = itemView.findViewById(R.id.textViewBody);
            textViewTimestamp = itemView.findViewById(R.id.textViewTimestamp);
            textViewSeverityBadge = itemView.findViewById(R.id.textViewSeverityBadge);
        }
    }
}
