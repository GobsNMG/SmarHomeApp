import json
import math
import random
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import aiosqlite

from app.models.alert import AlertRecord
from app.models.sensor import (
    HistoryPoint,
    OperationMode,
    SensorName,
    SensorReading,
    SystemEventRecord,
    TimeRange,
)

RANGE_DELTAS: dict[TimeRange, timedelta] = {
    "1h": timedelta(hours=1),
    "24h": timedelta(hours=24),
    "7d": timedelta(days=7),
    "30d": timedelta(days=30),
}


def utc_now_iso() -> str:
    """Return current UTC timestamp in ISO-8601 format with Z suffix."""
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


class Database:
    """Async SQLite persistence layer with strict mock/hardware mode isolation."""

    def __init__(self, db_path: str) -> None:
        self.db_path = db_path
        self._conn: aiosqlite.Connection | None = None

    async def connect(self) -> None:
        if self.db_path != ":memory:":
            Path(self.db_path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = await aiosqlite.connect(self.db_path)
        self._conn.row_factory = aiosqlite.Row
        await self._conn.execute("PRAGMA journal_mode=WAL;")
        await self._conn.execute("PRAGMA foreign_keys=ON;")
        await self._create_tables()

    async def close(self) -> None:
        if self._conn is not None:
            await self._conn.close()
            self._conn = None

    @property
    def conn(self) -> aiosqlite.Connection:
        if self._conn is None:
            raise RuntimeError("Database connection is not initialized.")
        return self._conn

    async def _create_tables(self) -> None:
        await self.conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS sensor_readings (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                sensor TEXT NOT NULL,
                value REAL,
                raw_value REAL,
                detected INTEGER,
                unit TEXT NOT NULL,
                status TEXT NOT NULL,
                source_mode TEXT NOT NULL,
                timestamp TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_readings_mode_sensor_ts
                ON sensor_readings(source_mode, sensor, timestamp);

            CREATE TABLE IF NOT EXISTS alerts (
                id TEXT PRIMARY KEY,
                type TEXT NOT NULL,
                category TEXT NOT NULL,
                severity TEXT NOT NULL,
                title TEXT NOT NULL,
                description TEXT NOT NULL,
                timestamp TEXT NOT NULL,
                source_sensor TEXT NOT NULL,
                is_read INTEGER NOT NULL DEFAULT 0,
                is_resolved INTEGER NOT NULL DEFAULT 0,
                resolved_at TEXT,
                fingerprint TEXT NOT NULL,
                source_mode TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_alerts_mode_ts
                ON alerts(source_mode, timestamp DESC);
            CREATE INDEX IF NOT EXISTS idx_alerts_fingerprint
                ON alerts(source_mode, fingerprint, is_resolved);

            CREATE TABLE IF NOT EXISTS system_events (
                id TEXT PRIMARY KEY,
                event_type TEXT NOT NULL,
                source TEXT NOT NULL,
                status TEXT NOT NULL,
                message TEXT NOT NULL,
                source_mode TEXT NOT NULL,
                timestamp TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_sysevents_mode_ts
                ON system_events(source_mode, timestamp DESC);

            CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS push_tokens (
                token TEXT PRIMARY KEY,
                platform TEXT NOT NULL,
                registered_at TEXT NOT NULL
            );
            """
        )
        await self.conn.commit()

    async def seed_mock_history_if_empty(self) -> None:
        """Populate realistic historical data for mock mode on first run only."""
        cursor = await self.conn.execute(
            "SELECT COUNT(*) AS cnt FROM sensor_readings WHERE source_mode = 'mock'"
        )
        row = await cursor.fetchone()
        if row and row["cnt"] > 0:
            return

        now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
        rng = random.Random(42)
        readings: list[tuple[Any, ...]] = []

        # Sample points across 30 days:
        # - Days 30..2: every 6 hours
        # - Hours 48..2: every 30 minutes
        # - Last 2 hours: every 2 minutes
        timestamps: list[datetime] = []
        t = now - timedelta(days=30)
        while t < now - timedelta(hours=48):
            timestamps.append(t)
            t += timedelta(hours=6)
        while t < now - timedelta(hours=2):
            timestamps.append(t)
            t += timedelta(minutes=30)
        while t <= now - timedelta(minutes=2):
            timestamps.append(t)
            t += timedelta(minutes=2)

        for idx, ts in enumerate(timestamps):
            ts_iso = ts.isoformat().replace("+00:00", "Z")
            hour_angle = (ts.hour + ts.minute / 60.0) / 24.0 * 2 * math.pi
            temp = round(22.5 + 2.4 * math.sin(hour_angle - 1.2) + rng.uniform(-0.4, 0.4), 1)
            hum = round(47.0 - 5.5 * math.sin(hour_angle - 1.2) + rng.uniform(-1.2, 1.2), 1)
            gas_raw = round(140.0 + rng.uniform(-15.0, 22.0), 1)

            readings.append(("temperature", temp, None, None, "C", "normal", "mock", ts_iso))
            readings.append(("humidity", hum, None, None, "%", "normal", "mock", ts_iso))
            readings.append(("gas", gas_raw, gas_raw, 0, "raw", "normal", "mock", ts_iso))

            # Occasional motion events during daytime
            if 7 <= ts.hour <= 23 and idx % 9 == 0:
                readings.append(("motion", 1.0, None, 1, "state", "normal", "mock", ts_iso))

        await self.conn.executemany(
            """
            INSERT INTO sensor_readings
                (sensor, value, raw_value, detected, unit, status, source_mode, timestamp)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            readings,
        )

        # Seed initial system connection event in mock mode
        startup_ts = (now - timedelta(minutes=5)).isoformat().replace("+00:00", "Z")
        await self.conn.execute(
            """
            INSERT INTO system_events (id, event_type, source, status, message, source_mode, timestamp)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(uuid.uuid4()),
                "connection",
                "arduino",
                "online",
                "Mock Arduino simulator initialized and streaming sensor telemetry.",
                "mock",
                startup_ts,
            ),
        )
        await self.conn.commit()

    async def insert_reading(self, reading: SensorReading) -> None:
        numeric_val: float | None = None
        if isinstance(reading.value, bool):
            numeric_val = 1.0 if reading.value else 0.0
        elif isinstance(reading.value, (int, float)):
            numeric_val = float(reading.value)

        detected_int: int | None = None
        if reading.detected is not None:
            detected_int = 1 if reading.detected else 0

        await self.conn.execute(
            """
            INSERT INTO sensor_readings
                (sensor, value, raw_value, detected, unit, status, source_mode, timestamp)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                reading.sensor,
                numeric_val,
                reading.raw_value,
                detected_int,
                reading.unit,
                reading.status,
                reading.source_mode,
                reading.timestamp,
            ),
        )
        await self.conn.commit()

    async def get_sensor_stats(
        self, sensor: SensorName, source_mode: OperationMode
    ) -> dict[str, float | int | None]:
        since = (datetime.now(timezone.utc) - timedelta(hours=24)).isoformat().replace("+00:00", "Z")
        cursor = await self.conn.execute(
            """
            SELECT
                MIN(value) AS min_val,
                MAX(value) AS max_val,
                AVG(value) AS avg_val,
                COUNT(*) AS sample_count
            FROM sensor_readings
            WHERE sensor = ? AND source_mode = ? AND timestamp >= ? AND value IS NOT NULL
            """,
            (sensor, source_mode, since),
        )
        row = await cursor.fetchone()
        if not row or row["sample_count"] == 0:
            return {"min": None, "max": None, "avg": None, "count": 0}
        return {
            "min": round(float(row["min_val"]), 2) if row["min_val"] is not None else None,
            "max": round(float(row["max_val"]), 2) if row["max_val"] is not None else None,
            "avg": round(float(row["avg_val"]), 2) if row["avg_val"] is not None else None,
            "count": int(row["sample_count"]),
        }

    async def get_history_series(
        self,
        sensor: SensorName,
        source_mode: OperationMode,
        time_range: TimeRange,
        max_points: int = 90,
    ) -> list[HistoryPoint]:
        delta = RANGE_DELTAS[time_range]
        since = (datetime.now(timezone.utc) - delta).isoformat().replace("+00:00", "Z")
        cursor = await self.conn.execute(
            """
            SELECT timestamp, value, raw_value, detected, status
            FROM sensor_readings
            WHERE sensor = ? AND source_mode = ? AND timestamp >= ?
            ORDER BY timestamp ASC
            """,
            (sensor, source_mode, since),
        )
        rows = await cursor.fetchall()
        points = [
            HistoryPoint(
                timestamp=r["timestamp"],
                value=r["value"],
                raw_value=r["raw_value"],
                detected=(bool(r["detected"]) if r["detected"] is not None else None),
                status=r["status"],
            )
            for r in rows
        ]
        if len(points) <= max_points:
            return points
        step = len(points) / max_points
        sampled = [points[int(i * step)] for i in range(max_points - 1)]
        sampled.append(points[-1])
        return sampled

    async def get_motion_events(
        self,
        source_mode: OperationMode,
        time_range: TimeRange = "24h",
        limit: int = 50,
    ) -> list[HistoryPoint]:
        delta = RANGE_DELTAS[time_range]
        since = (datetime.now(timezone.utc) - delta).isoformat().replace("+00:00", "Z")
        cursor = await self.conn.execute(
            """
            SELECT timestamp, value, raw_value, detected, status
            FROM sensor_readings
            WHERE sensor = 'motion' AND source_mode = ? AND detected = 1 AND timestamp >= ?
            ORDER BY timestamp DESC
            LIMIT ?
            """,
            (source_mode, since, limit),
        )
        rows = await cursor.fetchall()
        return [
            HistoryPoint(
                timestamp=r["timestamp"],
                value=r["value"],
                raw_value=r["raw_value"],
                detected=True,
                status=r["status"],
            )
            for r in rows
        ]

    # ---- Alerts CRUD ----

    async def insert_alert(self, alert: AlertRecord, fingerprint: str) -> None:
        await self.conn.execute(
            """
            INSERT INTO alerts
                (id, type, category, severity, title, description, timestamp,
                 source_sensor, is_read, is_resolved, resolved_at, fingerprint, source_mode)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                alert.id,
                alert.type,
                alert.category,
                alert.severity,
                alert.title,
                alert.description,
                alert.timestamp,
                alert.source_sensor,
                1 if alert.is_read else 0,
                1 if alert.is_resolved else 0,
                alert.resolved_at,
                fingerprint,
                alert.source_mode,
            ),
        )
        await self.conn.commit()

    async def find_active_alert_by_fingerprint(
        self, fingerprint: str, source_mode: OperationMode
    ) -> AlertRecord | None:
        cursor = await self.conn.execute(
            """
            SELECT * FROM alerts
            WHERE fingerprint = ? AND source_mode = ? AND is_resolved = 0
            ORDER BY timestamp DESC
            LIMIT 1
            """,
            (fingerprint, source_mode),
        )
        row = await cursor.fetchone()
        return self._row_to_alert(row) if row else None

    async def get_latest_alert_by_fingerprint(
        self, fingerprint: str, source_mode: OperationMode
    ) -> AlertRecord | None:
        cursor = await self.conn.execute(
            """
            SELECT * FROM alerts
            WHERE fingerprint = ? AND source_mode = ?
            ORDER BY timestamp DESC
            LIMIT 1
            """,
            (fingerprint, source_mode),
        )
        row = await cursor.fetchone()
        return self._row_to_alert(row) if row else None

    async def list_alerts(
        self,
        source_mode: OperationMode,
        severity: str | None = None,
        category: str | None = None,
        sensor: str | None = None,
        resolved: bool | None = None,
        unread_only: bool = False,
        since: str | None = None,
        limit: int = 100,
    ) -> list[AlertRecord]:
        clauses = ["source_mode = ?"]
        params: list[Any] = [source_mode]

        if severity:
            clauses.append("severity = ?")
            params.append(severity)
        if category:
            clauses.append("category = ?")
            params.append(category.upper())
        if sensor:
            clauses.append("source_sensor = ?")
            params.append(sensor)
        if resolved is not None:
            clauses.append("is_resolved = ?")
            params.append(1 if resolved else 0)
        if unread_only:
            clauses.append("is_read = 0")
        if since:
            clauses.append("timestamp >= ?")
            params.append(since)

        where_sql = " AND ".join(clauses)
        params.append(limit)
        cursor = await self.conn.execute(
            f"SELECT * FROM alerts WHERE {where_sql} ORDER BY timestamp DESC LIMIT ?",
            params,
        )
        rows = await cursor.fetchall()
        return [self._row_to_alert(r) for r in rows]

    async def get_alert_counts(self, source_mode: OperationMode) -> dict[str, int]:
        cursor = await self.conn.execute(
            """
            SELECT
                SUM(CASE WHEN is_read = 0 THEN 1 ELSE 0 END) AS unread_count,
                SUM(CASE WHEN is_resolved = 0 THEN 1 ELSE 0 END) AS unresolved_count,
                SUM(CASE WHEN is_resolved = 0 AND severity = 'critical' THEN 1 ELSE 0 END) AS critical_count
            FROM alerts
            WHERE source_mode = ?
            """,
            (source_mode,),
        )
        row = await cursor.fetchone()
        return {
            "unread_count": int(row["unread_count"] or 0) if row else 0,
            "unresolved_count": int(row["unresolved_count"] or 0) if row else 0,
            "active_critical_count": int(row["critical_count"] or 0) if row else 0,
        }

    async def get_alert(self, alert_id: str) -> AlertRecord | None:
        cursor = await self.conn.execute("SELECT * FROM alerts WHERE id = ?", (alert_id,))
        row = await cursor.fetchone()
        return self._row_to_alert(row) if row else None

    async def mark_alert_read(self, alert_id: str) -> AlertRecord | None:
        await self.conn.execute("UPDATE alerts SET is_read = 1 WHERE id = ?", (alert_id,))
        await self.conn.commit()
        return await self.get_alert(alert_id)

    async def mark_all_alerts_read(self, source_mode: OperationMode) -> int:
        cursor = await self.conn.execute(
            "UPDATE alerts SET is_read = 1 WHERE source_mode = ? AND is_read = 0",
            (source_mode,),
        )
        await self.conn.commit()
        return cursor.rowcount

    async def mark_alert_resolved(self, alert_id: str) -> AlertRecord | None:
        now = utc_now_iso()
        await self.conn.execute(
            "UPDATE alerts SET is_resolved = 1, is_read = 1, resolved_at = ? WHERE id = ?",
            (now, alert_id),
        )
        await self.conn.commit()
        return await self.get_alert(alert_id)

    @staticmethod
    def _row_to_alert(row: aiosqlite.Row) -> AlertRecord:
        return AlertRecord(
            id=row["id"],
            type=row["type"],
            category=row["category"],
            severity=row["severity"],
            title=row["title"],
            description=row["description"],
            timestamp=row["timestamp"],
            source_sensor=row["source_sensor"],
            is_read=bool(row["is_read"]),
            is_resolved=bool(row["is_resolved"]),
            resolved_at=row["resolved_at"],
            source_mode=row["source_mode"],
        )

    # ---- System Events ----

    async def insert_system_event(
        self,
        event_type: str,
        source: str,
        status: str,
        message: str,
        source_mode: OperationMode,
        timestamp: str | None = None,
    ) -> SystemEventRecord:
        record = SystemEventRecord(
            id=str(uuid.uuid4()),
            event_type=event_type,
            source=source,
            status=status,
            message=message,
            source_mode=source_mode,
            timestamp=timestamp or utc_now_iso(),
        )
        await self.conn.execute(
            """
            INSERT INTO system_events (id, event_type, source, status, message, source_mode, timestamp)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                record.id,
                record.event_type,
                record.source,
                record.status,
                record.message,
                record.source_mode,
                record.timestamp,
            ),
        )
        await self.conn.commit()
        return record

    async def list_system_events(
        self,
        source_mode: OperationMode,
        time_range: TimeRange = "24h",
        limit: int = 50,
    ) -> list[SystemEventRecord]:
        delta = RANGE_DELTAS[time_range]
        since = (datetime.now(timezone.utc) - delta).isoformat().replace("+00:00", "Z")
        cursor = await self.conn.execute(
            """
            SELECT * FROM system_events
            WHERE source_mode = ? AND timestamp >= ?
            ORDER BY timestamp DESC
            LIMIT ?
            """,
            (source_mode, since, limit),
        )
        rows = await cursor.fetchall()
        return [
            SystemEventRecord(
                id=r["id"],
                event_type=r["event_type"],
                source=r["source"],
                status=r["status"],
                message=r["message"],
                source_mode=r["source_mode"],
                timestamp=r["timestamp"],
            )
            for r in rows
        ]

    # ---- Persisted Settings & Push Tokens ----

    async def get_setting(self, key: str) -> Any | None:
        cursor = await self.conn.execute(
            "SELECT value_json FROM app_settings WHERE key = ?", (key,)
        )
        row = await cursor.fetchone()
        if not row:
            return None
        return json.loads(row["value_json"])

    async def set_setting(self, key: str, value: Any) -> None:
        await self.conn.execute(
            """
            INSERT INTO app_settings (key, value_json, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET
                value_json = excluded.value_json,
                updated_at = excluded.updated_at
            """,
            (key, json.dumps(value), utc_now_iso()),
        )
        await self.conn.commit()

    async def register_push_token(self, token: str, platform: str) -> None:
        await self.conn.execute(
            """
            INSERT INTO push_tokens (token, platform, registered_at)
            VALUES (?, ?, ?)
            ON CONFLICT(token) DO UPDATE SET
                platform = excluded.platform,
                registered_at = excluded.registered_at
            """,
            (token, platform, utc_now_iso()),
        )
        await self.conn.commit()

    async def list_push_tokens(self) -> list[str]:
        cursor = await self.conn.execute("SELECT token FROM push_tokens")
        rows = await cursor.fetchall()
        return [r["token"] for r in rows]
