# Smart Home JSON Message & API Schema

## WebSocket Endpoint: `/ws`

All WebSocket messages are UTF-8 JSON objects containing a top-level `"type"` field and ISO-8601 UTC `"timestamp"`.

### 1. `sensor_update`

#### Temperature
```json
{
  "type": "sensor_update",
  "sensor": "temperature",
  "value": 23.5,
  "raw_value": null,
  "detected": null,
  "unit": "C",
  "status": "normal",
  "online": true,
  "timestamp": "2026-12-09T12:00:00Z"
}
```

#### Humidity
```json
{
  "type": "sensor_update",
  "sensor": "humidity",
  "value": 47.2,
  "raw_value": null,
  "detected": null,
  "unit": "%",
  "status": "normal",
  "online": true,
  "timestamp": "2026-12-09T12:00:00Z"
}
```

#### Gas (Raw / Detection State — no assumed ppm calibration)
```json
{
  "type": "sensor_update",
  "sensor": "gas",
  "value": 148.0,
  "raw_value": 148.0,
  "detected": false,
  "unit": "raw",
  "status": "normal",
  "online": true,
  "timestamp": "2026-12-09T12:00:00Z"
}
```

#### Motion
```json
{
  "type": "sensor_update",
  "sensor": "motion",
  "value": true,
  "raw_value": null,
  "detected": true,
  "unit": "state",
  "status": "normal",
  "online": true,
  "timestamp": "2026-12-09T12:00:00Z"
}
```

### 2. `alert_created` / `alert_updated`
```json
{
  "type": "alert_created",
  "alert": {
    "id": "c7c203e4-8e2e-4f4c-8d95-846f7ef9296f",
    "type": "gas_threshold_exceeded",
    "category": "CRITICAL",
    "severity": "critical",
    "title": "Gas Detection Alert",
    "description": "Raw sensor reading 560 exceeded threshold 400.",
    "timestamp": "2026-12-09T12:00:00Z",
    "source_sensor": "gas",
    "is_read": false,
    "is_resolved": false,
    "resolved_at": null,
    "source_mode": "mock"
  }
}
```

### 3. `system_status`
```json
{
  "type": "system_status",
  "mode": "mock",
  "arduino_connected": true,
  "timestamp": "2026-12-09T12:00:00Z"
}
```

### 4. `camera_status`
```json
{
  "type": "camera_status",
  "camera": {
    "configured": false,
    "status": "not_connected",
    "protocol": "unconfigured",
    "stream_url": null,
    "snapshot_url": null,
    "last_updated": null,
    "message": "Camera is not connected. Configure a Raspberry Pi camera stream URL in Settings when hardware is attached."
  }
}
```

## Arduino Hardware Serial / MQTT Payload Formats

### JSON Line Format (`HARDWARE_PROTOCOL="json"`)
Single reading or combined frame per newline:
```json
{"temperature": 23.5, "humidity": 47.2, "gas_raw": 148, "gas_detected": false, "motion": false}
```
or per-sensor:
```json
{"sensor": "gas", "raw_value": 420, "detected": true, "unit": "raw"}
```

### Key-Value Format (`HARDWARE_PROTOCOL="kv"`)
```text
TEMP=23.5;HUM=47.2;GAS=148;MOTION=0
```
