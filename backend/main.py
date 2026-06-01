import os
import asyncio
import sqlite3
import logging
from typing import List, Optional
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from dotenv import load_dotenv

# Configure root logger
logging.basicConfig(
    level=logging.INFO,
    format='[%(asctime)s] [%(levelname)s] [%(name)s] %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S'
)
logger = logging.getLogger("Aegis.Main")

# Load environment variables
load_dotenv()

# Import Firebase SDK
firebase_initialized = False
try:
    import firebase_admin
    from firebase_admin import credentials, messaging, db
    
    service_account_path = os.getenv("SERVICE_ACCOUNT_PATH", "../dashboard-pfa/server/service-account.json")
    database_url = os.getenv("DATABASE_URL")
    
    if os.path.exists(service_account_path):
        cred = credentials.Certificate(service_account_path)
        firebase_config = {}
        if database_url:
            firebase_config['databaseURL'] = database_url
            
        firebase_admin.initialize_app(cred, firebase_config)
        firebase_initialized = True
        logger.info("[Firebase] Admin SDK initialized successfully.")
    else:
        logger.warning(f"[Firebase] Service account file not found at {service_account_path}. Push notifications will be disabled.")
except Exception as e:
    logger.error(f"[Firebase] Failed to initialize Firebase Admin SDK: {e}", exc_info=True)

# Import Watcher
from watcher import SuricataWatcher

app = FastAPI(title="Aegis Suricata Backend", description="Real-time Suricata IDS Alert API and WebSocket Server")

# Enable CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

DB_PATH = "alerts.db"
EVE_JSON_PATH = os.getenv("EVE_JSON_PATH", "C:\\Suricata\\log\\eve.json")
GEOIP_PATH = os.getenv("GEOIP_PATH", "GeoLite2-City.mmdb")

# Thread event loop reference for dispatching from thread to async websocket
main_loop = None
watcher = None

# WebSocket Connection Manager
class ConnectionManager:
    def __init__(self):
        self.active_connections: List[WebSocket] = []

    async def connect(self, websocket: WebSocket):
        await websocket.accept()
        self.active_connections.append(websocket)
        logger.info(f"[WebSocket] Client connected. Total connections: {len(self.active_connections)}")

    def disconnect(self, websocket: WebSocket):
        if websocket in self.active_connections:
            self.active_connections.remove(websocket)
            logger.info(f"[WebSocket] Client disconnected. Total connections: {len(self.active_connections)}")

    async def broadcast(self, message: dict):
        for connection in self.active_connections:
            try:
                await connection.send_json(message)
            except Exception as e:
                # We will ignore errors on individual sends, standard cleanup happens on disconnect
                pass

manager = ConnectionManager()

# Helper for manual notification requests
class NotificationRequest(BaseModel):
    title: str
    body: str
    token: Optional[str] = None
    payload: Optional[dict] = None

# Helper for test alerts
class TestAlertRequest(BaseModel):
    signature: str
    src_ip: str
    dest_ip: str
    severity: int
    category: str
    proto: str = "TCP"
    src_port: int = 54321
    dest_port: int = 80

def get_db_connection():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

# Firebase Notification Dispatcher
def send_fcm_notification(alert: dict):
    if not firebase_initialized:
        logger.warning("[FCM] Firebase not initialized. Skipping push notification.")
        return
        
    try:
        signature = alert.get('signature', 'IDS Alert')
        src_ip = alert.get('src_ip', '0.0.0.0')
        dest_ip = alert.get('dest_ip', '0.0.0.0')
        severity = alert.get('severity', 3)
        
        title = signature
        body = f"{src_ip} → {dest_ip}"
        
        # Build payload
        payload_data = {
            'id': str(alert.get('id')),
            'timestamp': str(alert.get('timestamp')),
            'src_ip': str(src_ip),
            'dest_ip': str(dest_ip),
            'proto': str(alert.get('proto', 'TCP')),
            'signature': str(signature),
            'severity': str(severity),
            'category': str(alert.get('category', 'Generic')),
            'country': str(alert.get('country', 'Unknown')),
            'city': str(alert.get('city', 'Unknown'))
        }
        
        # Retrieve tokens from Firebase Database
        ref = db.reference('/devices')
        devices = ref.get()
        if not devices:
            logger.info("[FCM] No devices found in Realtime Database.")
            return
            
        tokens = []
        for device_id, device_info in devices.items():
            if isinstance(device_info, dict) and 'token' in device_info:
                tokens.append(device_info['token'])
                
        if not tokens:
            logger.info("[FCM] No device tokens available.")
            return
            
        logger.info(f"[FCM] Sending alert notification to {len(tokens)} registered device(s)...")
        for token in tokens:
            message = messaging.Message(
                notification=messaging.Notification(
                    title=title,
                    body=body
                ),
                data=payload_data,
                token=token,
                android=messaging.AndroidConfig(
                    priority='high'
                )
            )
            try:
                response = messaging.send(message)
                logger.info(f"[FCM] Notification sent successfully to token {token[:12]}... : {response}")
            except Exception as e:
                logger.error(f"[FCM] Error sending to token {token[:12]}... : {e}")
                
    except Exception as e:
        logger.error(f"[FCM] Failed to process push notification: {e}", exc_info=True)

# Async bridge between watcher thread and websockets / FCM
async def broadcast_alert_async(alert: dict):
    # 1. Broadcast to WebSockets
    await manager.broadcast({"type": "new_alert", "data": alert})
    
    # 2. Trigger FCM Push Notification
    # Run blocking database and networking FCM calls in threadpool to keep websocket loop responsive
    await asyncio.to_thread(send_fcm_notification, alert)

def handle_watcher_alert(alert: dict):
    """
    Watcher callback executed in the watcher's background thread.
    We dispatch the alert to the main event loop.
    """
    if main_loop:
        asyncio.run_coroutine_threadsafe(broadcast_alert_async(alert), main_loop)

@app.on_event("startup")
async def startup_event():
    global main_loop, watcher
    main_loop = asyncio.get_running_loop()
    
    # Initialize and start Suricata Watcher
    watcher = SuricataWatcher(
        log_path=EVE_JSON_PATH,
        db_path=DB_PATH,
        geoip_path=GEOIP_PATH,
        on_alert_callback=handle_watcher_alert
    )
    watcher.start()

@app.on_event("shutdown")
async def shutdown_event():
    global watcher
    if watcher:
        watcher.stop()

# REST Endpoints
@app.get("/health")
def health_check():
    return {
        "ok": True,
        "firebaseAdmin": firebase_initialized,
        "watcherActive": watcher is not None and watcher.running
    }

@app.get("/api/alerts")
def get_alerts(limit: int = Query(50, ge=1, le=1000), offset: int = Query(0, ge=0)):
    with get_db_connection() as conn:
        cursor = conn.cursor()
        cursor.execute('''
            SELECT * FROM alerts 
            ORDER BY id DESC 
            LIMIT ? OFFSET ?
        ''', (limit, offset))
        rows = cursor.fetchall()
        
    alerts = [dict(row) for row in rows]
    return alerts

@app.get("/api/stats")
def get_stats():
    with get_db_connection() as conn:
        cursor = conn.cursor()

        # Filtre bruit dans tous les counts
        NOISE_FILTER = """
            WHERE signature NOT LIKE 'SURICATA%'
              AND signature NOT LIKE 'STREAM%'
              AND signature NOT LIKE 'DECODE%'
              AND category != 'Generic Protocol Command Decode'
        """

        cursor.execute(f"SELECT COUNT(*) FROM alerts {NOISE_FILTER}")
        total_alerts = cursor.fetchone()[0]

        cursor.execute(f"SELECT severity, COUNT(*) FROM alerts {NOISE_FILTER} GROUP BY severity")
        severity_counts = {1: 0, 2: 0, 3: 0}
        for row in cursor.fetchall():
            try:
                severity_counts[int(row[0])] = row[1]
            except:
                pass

        cursor.execute(f"""
            SELECT signature, COUNT(*) as count 
            FROM alerts {NOISE_FILTER}
            GROUP BY signature 
            ORDER BY count DESC 
            LIMIT 5
        """)
        top_signatures = [{"signature": row[0], "count": row[1]} for row in cursor.fetchall()]

        cursor.execute(f"""
            SELECT substr(timestamp, 1, 16) AS minute, COUNT(*) AS count 
            FROM alerts {NOISE_FILTER}
            GROUP BY minute 
            ORDER BY minute DESC 
            LIMIT 60
        """)
        timeline_rows = cursor.fetchall()
        timeline = [{"minute": row[0], "count": row[1]} for row in reversed(timeline_rows)]

    return {
        "total_alerts": total_alerts,
        "severity_counts": {
            "high": severity_counts.get(1, 0),
            "medium": severity_counts.get(2, 0),
            "low": severity_counts.get(3, 0)
        },
        "top_signatures": top_signatures,
        "timeline": timeline
    }

# FCM Token Retreival (Backward compatible with existing React App /token fetch)
@app.get("/token")
def get_first_token():
    if not firebase_initialized:
        return {"error": "Firebase Admin SDK not initialized"}
    try:
        ref = db.reference('/devices')
        devices = ref.get()
        if not devices or not isinstance(devices, dict):
            return {"error": "No devices registered"}
            
        for device_id, device_info in devices.items():
            if isinstance(device_info, dict) and 'token' in device_info:
                return {"token": device_info['token']}
        return {"error": "No token found in devices"}
    except Exception as e:
        logger.error(f"Error retrieving token: {e}")
        return {"error": str(e)}

# FCM Direct Send Endpoint (Backward compatible with existing React App /send POST)
@app.post("/send")
@app.post("/api/send")
def send_manual_notification_endpoint(req: NotificationRequest):
    if not firebase_initialized:
        return {"error": "Firebase Admin SDK not initialized"}
        
    try:
        target_token = req.token
        if not target_token:
            # Load first token from Database
            ref = db.reference('/devices')
            devices = ref.get()
            if devices and isinstance(devices, dict):
                for device_id, device_info in devices.items():
                    if isinstance(device_info, dict) and 'token' in device_info:
                        target_token = device_info['token']
                        break
                        
        if not target_token:
            return {"error": "No token found in devices list"}
            
        data_payload = {
            'title': req.title,
            'body': req.body,
        }
        if req.payload:
            for k, v in req.payload.items():
                data_payload[k] = str(v)
                
        message = messaging.Message(
            notification=messaging.Notification(
                title=req.title,
                body=req.body
            ),
            data=data_payload,
            token=target_token,
            android=messaging.AndroidConfig(
                priority='high'
            )
        )
        response = messaging.send(message)
        logger.info(f"Manual notification sent to {target_token[:12]}...")
        return {"success": True, "result": response, "token": target_token}
    except Exception as e:
        logger.error(f"Error in manual notification endpoint: {e}")
        return {"error": str(e)}

# REST Endpoint to inject simulated alerts (allows UI-driven testing!)
@app.post("/api/send-test-alert")
def send_test_alert(req: TestAlertRequest):
    import datetime
    import time
    
    timestamp = datetime.datetime.now().strftime("%Y-%m-%dT%H:%M:%S.%f") + "+0100"
    
    mock_alert_raw = {
        "timestamp": timestamp,
        "event_type": "alert",
        "src_ip": req.src_ip,
        "src_port": req.src_port,
        "dest_ip": req.dest_ip,
        "dest_port": req.dest_port,
        "proto": req.proto,
        "alert": {
            "signature": req.signature,
            "signature_id": 2000000 + int(time.time()) % 10000,
            "severity": req.severity,
            "category": req.category
        }
    }
    
    if watcher:
        # Enriches, saves to SQLite database, and broadcasts to WebSockets / FCM
        enriched = watcher._save_alert(mock_alert_raw)
        handle_watcher_alert(enriched)
        return {"success": True, "alert": enriched}
    else:
        return {"error": "Watcher not running"}

# WebSocket Endpoint
@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await manager.connect(websocket)
    try:
        while True:
            # Keep connection open, read messages if any (optional)
            data = await websocket.receive_text()
            # Echo or ignore client messages
    except WebSocketDisconnect:
        manager.disconnect(websocket)
    except Exception as e:
        logger.error(f"[WebSocket] Exception: {e}")
        manager.disconnect(websocket)

if __name__ == "__main__":
    import uvicorn
    import time
    port = int(os.getenv("PORT", 4000))
    host = os.getenv("HOST", "0.0.0.0")
    logger.info(f"[Server] Starting FastAPI server on {host}:{port}")
    uvicorn.run(app, host=host, port=port)
