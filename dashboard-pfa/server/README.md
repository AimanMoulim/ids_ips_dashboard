FCM Dashboard Server

Setup

1. Create a Firebase service account (JSON) in the Firebase Console -> Project Settings -> Service Accounts -> Generate new private key.
2. Save the JSON file in this folder (e.g. `service-account.json`) and set `SERVICE_ACCOUNT_PATH=./service-account.json` in your environment, or set `GOOGLE_APPLICATION_CREDENTIALS`.

Install & Run

```bash
cd server
npm install
npm start
```

Use `.env` instead of manual environment setup:

```env
SERVICE_ACCOUNT_PATH=./service-account.json
DATABASE_URL=https://pfa-2a-a499d-default-rtdb.firebasedatabase.app
PORT=4000
```

If port `4000` is already in use, the server will automatically try `4001` then `4002`.

Note: `google-services.json` is the Android client config. The server needs a Firebase service account JSON key from Firebase Console → Project settings → Service accounts.

If you have copied `google-services.json` into this folder, remove it and instead place the service account key as `service-account.json`.

Set `DATABASE_URL` in `.env` to your Firebase Realtime Database URL, for example:

```env
DATABASE_URL=https://pfa-2a-a499d-default-rtdb.firebasedatabase.app
```

API

GET /token
- Returns the first device token found under `/devices` in your Realtime Database.

POST /send
Body (JSON):
- title: string
- body: string
- token: string — device token to send the notification to (optional if your DB contains `/devices`)
- payload: object|string — optional extra data to include in the `data` message

The server sends a FCM message with only a `data` block, so `onMessageReceived` will run even if the app is closed.

Example:

```json
{
  "title": "Alerte",
  "body": "Mouvement détecté",
  "payload": { "sensor_id": 123 }
}
```
