import os
import time
import json
import threading
import sqlite3
import ipaddress
import logging

logger = logging.getLogger("Aegis.Watcher")

class SuricataWatcher:
    def __init__(self, log_path, db_path, geoip_path=None, on_alert_callback=None):
        self.log_path = log_path
        self.db_path = db_path
        self.geoip_path = geoip_path
        self.on_alert_callback = on_alert_callback
        self.running = False
        self.thread = None
        self.geoip_reader = None
        
        if self.geoip_path and os.path.exists(self.geoip_path):
            try:
                import geoip2.database
                self.geoip_reader = geoip2.database.Reader(self.geoip_path)
                logger.info(f"GeoIP loaded successfully from {self.geoip_path}")
            except Exception as e:
                logger.warning(f"Error loading GeoIP reader: {e}")
        else:
            logger.info("GeoIP database not found or not specified. GeoIP lookup will be disabled.")
                
        self._init_db()

    def _init_db(self):
        try:
            with sqlite3.connect(self.db_path) as conn:
                cursor = conn.cursor()
                cursor.execute('''
                    CREATE TABLE IF NOT EXISTS alerts (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        timestamp TEXT,
                        event_type TEXT,
                        src_ip TEXT,
                        src_port INTEGER,
                        dest_ip TEXT,
                        dest_port INTEGER,
                        proto TEXT,
                        signature TEXT,
                        signature_id INTEGER,
                        severity INTEGER,
                        category TEXT,
                        country TEXT,
                        city TEXT
                    )
                ''')
                conn.commit()
            logger.info(f"SQLite database initialized at {self.db_path}")
        except sqlite3.Error as e:
            logger.error(f"Failed to initialize database: {e}")

    def start(self):
        self.running = True
        self.thread = threading.Thread(target=self._watch_loop, daemon=True)
        self.thread.start()
        logger.info(f"Monitoring file: {self.log_path}")

    def stop(self):
        self.running = False
        if self.thread:
            self.thread.join(timeout=2)
        if self.geoip_reader:
            try:
                self.geoip_reader.close()
            except Exception as e:
                logger.error(f"Error closing GeoIP reader: {e}")
        logger.info("Stopped")

    def _get_geoip_info(self, ip):
        if not ip:
            return "Unknown", "Unknown"
        try:
            ip_obj = ipaddress.ip_address(ip)
            if ip_obj.is_private:
                return "Private Network", "LAN"
            if ip_obj.is_loopback:
                return "Localhost", "Localhost"
        except ValueError:
            pass

        if not self.geoip_reader:
            return "Unknown", "Unknown"

        try:
            response = self.geoip_reader.city(ip)
            country = response.country.name or "Unknown"
            city = response.city.name or "Unknown"
            return country, city
        except Exception:
            return "Unknown", "Unknown"

    def _save_alert(self, alert_data):
        src_ip = alert_data.get('src_ip')
        country, city = self._get_geoip_info(src_ip)
        
        alert_details = alert_data.get('alert', {})
        
        try:
            with sqlite3.connect(self.db_path) as conn:
                cursor = conn.cursor()
                cursor.execute('''
                    INSERT INTO alerts (
                        timestamp, event_type, src_ip, src_port, dest_ip, dest_port,
                        proto, signature, signature_id, severity, category, country, city
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ''', (
                    alert_data.get('timestamp'),
                    alert_data.get('event_type'),
                    alert_data.get('src_ip'),
                    alert_data.get('src_port'),
                    alert_data.get('dest_ip'),
                    alert_data.get('dest_port'),
                    alert_data.get('proto'),
                    alert_details.get('signature'),
                    alert_details.get('signature_id'),
                    alert_details.get('severity'),
                    alert_details.get('category'),
                    country,
                    city
                ))
                alert_id = cursor.lastrowid
                conn.commit()
        except sqlite3.Error as e:
            logger.error(f"Failed to save alert to database: {e}")
            return None
        
        enriched_alert = {
            "id": alert_id,
            "timestamp": alert_data.get('timestamp'),
            "event_type": alert_data.get('event_type'),
            "src_ip": alert_data.get('src_ip'),
            "src_port": alert_data.get('src_port'),
            "dest_ip": alert_data.get('dest_ip'),
            "dest_port": alert_data.get('dest_port'),
            "proto": alert_data.get('proto'),
            "signature": alert_details.get('signature'),
            "signature_id": alert_details.get('signature_id'),
            "severity": alert_details.get('severity'),
            "category": alert_details.get('category'),
            "country": country,
            "city": city
        }
        return enriched_alert

    _NOISE_PREFIXES = (
        'SURICATA ',
        'STREAM ',
        'DECODE ',
    )

    _NOISE_CATEGORIES = {
        'Generic Protocol Command Decode',
        'Decode of a non-standard packet',
        'Bad-Unknown',
        'Not Suspicious Traffic',
        'Generic ICMP event',
    }

    _MIN_SEVERITY = 3

    def _is_real_attack(self, data: dict) -> bool:
        alert = data.get('alert', {})
        if not isinstance(alert, dict):
            return False

        signature = alert.get('signature', '')
        category  = alert.get('category', '')
        src_ip    = data.get('src_ip')

        if not src_ip:
            return False

        if any(signature.startswith(pfx) for pfx in self._NOISE_PREFIXES):
            return False

        if category in self._NOISE_CATEGORIES:
            return False

        if signature.startswith('ET INFO') and alert.get('severity', 3) == 3:
            return False

        return True

    def _watch_loop(self):
        while self.running and not os.path.exists(self.log_path):
            logger.info(f"Waiting for log file {self.log_path} to be created...")
            time.sleep(2)

        if not self.running:
            return

        try:
            with sqlite3.connect(self.db_path) as conn:
                cursor = conn.cursor()
                cursor.execute("SELECT COUNT(*) FROM alerts")
                count = cursor.fetchone()[0]
        except sqlite3.Error as e:
            logger.error(f"Failed to check database count: {e}")
            count = 0

        file = None
        try:
            file = open(self.log_path, 'r', encoding='utf-8', errors='ignore')
            if count > 0:
                file.seek(0, os.SEEK_END)
                logger.info(f"Database has {count} existing alerts. Tailing from current end of {self.log_path}.")
            else:
                logger.info(f"Database is empty. Reading historical alerts from {self.log_path}.")
                
            last_position = file.tell()
        except Exception as e:
            logger.error(f"Error opening {self.log_path}: {e}")
            return

        while self.running:
            try:
                try:
                    current_size = os.path.getsize(self.log_path)
                except OSError:
                    current_size = 0

                if current_size < last_position:
                    logger.info("Log file rotated or cleared, resetting position.")
                    file.close()
                    file = open(self.log_path, 'r', encoding='utf-8', errors='ignore')
                    last_position = 0

                line = file.readline()
                if not line:
                    time.sleep(0.1)
                    if not os.path.exists(self.log_path):
                        logger.warning("Log file disappeared! Waiting for it to reappear...")
                        file.close()
                        while self.running and not os.path.exists(self.log_path):
                            time.sleep(1)
                        if self.running:
                            file = open(self.log_path, 'r', encoding='utf-8', errors='ignore')
                            last_position = 0
                    continue

                last_position = file.tell()
                try:
                    data = json.loads(line)
                    if data.get('event_type') == 'alert':
                        if self._is_real_attack(data):
                            enriched = self._save_alert(data)
                            if enriched:
                                logger.warning(f"ATTACK: {enriched['signature']} ({enriched['src_ip']} -> {enriched['dest_ip']})")
                                if self.on_alert_callback:
                                    self.on_alert_callback(enriched)
                        else:
                            sig = data.get('alert', {}).get('signature', '?')
                            logger.debug(f"Ignored noise: {sig}")
                except json.JSONDecodeError:
                    pass
                except Exception as e:
                    logger.error(f"Error processing alert line: {e}", exc_info=True)

            except Exception as e:
                logger.error(f"Loop error: {e}")
                time.sleep(1)

        if file:
            try:
                file.close()
            except Exception:
                pass

