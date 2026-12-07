import base64
import os
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import pytest
import cv2
import numpy as np
from fastapi.testclient import TestClient


TEMP_DB = tempfile.TemporaryDirectory(prefix="trinetra-test-")
os.environ["TRINETRA_DATABASE_URL"] = f"sqlite:///{(Path(TEMP_DB.name) / 'test.db').as_posix()}"
os.environ["TRINETRA_CAMERA_KEY"] = "test-camera-key"
sys.path.insert(0, str(Path(__file__).resolve().parent))

from main import app  # noqa: E402
from security import issue_camera_node_token, read_camera_node_token  # noqa: E402
from services import crowd_status, halt_duration  # noqa: E402


@pytest.fixture()
def client():
    with TestClient(app) as test_client:
        yield test_client
    from database import engine

    engine.dispose()


def login(client, username="passenger", password="passenger123"):
    response = client.post("/api/auth/login", json={"username": username, "password": password})
    assert response.status_code == 200
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_seeded_train_has_requested_route_and_coaches(client):
    response = client.get("/api/trains", headers=login(client))
    assert response.status_code == 200
    trains = response.json()
    train = next(item for item in trains if item["number"] == "12345")
    assert (train["number"], train["name"], train["origin"], train["destination"]) == (
        "12345", "Express", "Ludhiana", "New Delhi"
    )
    assert {coach["code"] for coach in train["coaches"]} == {"S1", "S2", "S3", "S4", "B1", "A1", "GN"}
    assert len(train["stops"]) >= 5
    expected_services = {"22439", "20607", "20901", "20825", "12001"}
    assert expected_services.issubset({item["number"] for item in trains})
    for service in trains:
        if service["number"] in expected_services:
            assert service["coaches"] and len(service["stops"]) >= 3


def test_admin_can_create_a_train_with_coaches_and_route(client):
    headers = login(client, "admin", "admin123")
    response = client.post("/api/trains", headers=headers, json={
        "number": "77888",
        "name": "Coastal Vande Bharat",
        "origin": "Chennai",
        "destination": "Kochi",
        "coach_codes": ["EC1", "C1", "C2"],
        "route_stations": ["Bengaluru", "Coimbatore"],
    })
    assert response.status_code == 201
    train = response.json()
    assert train["number"] == "77888"
    assert [stop["station"] for stop in train["stops"]] == [
        "Chennai", "Bengaluru", "Coimbatore", "Kochi"
    ]
    assert {coach["code"] for coach in train["coaches"]} == {"EC1", "C1", "C2"}
    assert client.get("/api/camera-config/77888/EC1",
                      headers={"X-Camera-Key": "test-camera-key"}).status_code == 200
    telemetry = client.post("/api/telemetry/ingest", headers={"X-Camera-Key": "test-camera-key"},
                            json={"train_number": "77888", "coach_code": "C1", "count": 12})
    assert telemetry.status_code == 200
    assert telemetry.json()["coach"]["count"] == 12
    assert client.post("/api/trains", headers=login(client), json={
        "number": "77889", "name": "Unauthorized", "origin": "Origin", "destination": "Destination",
    }).status_code == 403
    duplicate = client.post("/api/trains", headers=headers, json={
        "number": "77888", "name": "Duplicate", "origin": "Origin", "destination": "Destination",
    })
    assert duplicate.status_code == 409
    invalid = client.post("/api/trains", headers=headers, json={
        "number": "77890", "name": "  ", "origin": "Origin", "destination": "Destination",
    })
    assert invalid.status_code == 422


def test_each_seeded_role_can_sign_in(client):
    for username, password, role in (
        ("passenger", "passenger123", "Passenger"),
        ("staff", "staff123", "Staff"),
        ("admin", "admin123", "Admin"),
    ):
        response = client.post("/api/auth/login", json={"username": username, "password": password})
        assert response.status_code == 200
        assert response.json()["user"]["role"] == role
    case_insensitive = client.post("/api/auth/login", json={
        "username": "  Passenger  ", "password": "passenger123",
    })
    assert case_insensitive.status_code == 200
    assert case_insensitive.json()["user"]["role"] == "Passenger"


def test_public_signup_creates_and_authenticates_passenger(client):
    response = client.post("/api/auth/signup", json={
        "username": "  New.Passenger@Example.test ",
        "display_name": " New Passenger ",
        "password": "secure-pass-123",
    })
    assert response.status_code == 201
    result = response.json()
    assert result["user"]["username"] == "new.passenger@example.test"
    assert result["user"]["display_name"] == "New Passenger"
    assert result["user"]["role"] == "Passenger"
    assert client.get("/api/auth/me", headers={
        "Authorization": f"Bearer {result['access_token']}"
    }).status_code == 200
    normalized_login = client.post("/api/auth/login", json={
        "username": " NEW.PASSENGER@EXAMPLE.TEST ", "password": "secure-pass-123",
    })
    assert normalized_login.status_code == 200
    duplicate = client.post("/api/auth/signup", json={
        "username": "new.passenger@example.test",
        "display_name": "Duplicate",
        "password": "secure-pass-123",
    })
    assert duplicate.status_code == 409


def test_admin_can_create_update_and_deactivate_passenger_and_staff_accounts(client):
    admin_headers = login(client, "admin", "admin123")
    response = client.post("/api/users", headers=admin_headers, json={
        "username": "  train.staff ",
        "display_name": "Train Staff",
        "password": "staff-pass-123",
        "role": "Staff",
        "assigned_train": "22439",
        "assigned_station": "Ludhiana Junction",
    })
    assert response.status_code == 200
    staff = response.json()
    assert staff["username"] == "train.staff"
    assert staff["assigned_train"] == "22439"
    assert staff["assigned_station"] == "Ludhiana Junction"
    assert staff["active"] is True
    staff_session = client.post("/api/auth/login", json={
        "username": "train.staff", "password": "staff-pass-123",
    }).json()["access_token"]
    assert client.post("/api/users", headers=admin_headers, json={
        "username": "New.Passenger",
        "display_name": "New Passenger",
        "password": "passenger-pass-123",
        "role": "Passenger",
    }).status_code == 200
    assert client.post("/api/users", headers=admin_headers, json={
        "username": "NEW.PASSENGER",
        "display_name": "Duplicate",
        "password": "passenger-pass-123",
        "role": "Passenger",
    }).status_code == 409

    updated = client.patch(f"/api/users/{staff['id']}", headers=admin_headers, json={
        "username": "rail.staff",
        "display_name": "Rail Operations",
        "assigned_train": "12345",
        "assigned_station": "New Delhi",
        "active": False,
    })
    assert updated.status_code == 200
    assert updated.json()["username"] == "rail.staff"
    assert updated.json()["display_name"] == "Rail Operations"
    assert updated.json()["assigned_train"] == "12345"
    assert updated.json()["active"] is False
    assert client.post("/api/auth/login", json={
        "username": "rail.staff", "password": "staff-pass-123",
    }).status_code == 401
    assert client.get("/api/auth/me", headers={
        "Authorization": f"Bearer {staff_session}"
    }).status_code == 401
    assert client.get("/api/users", headers=admin_headers).json()[-1]["active"] is True
    assert client.post("/api/users", headers=login(client), json={
        "username": "passenger.staff",
        "display_name": "Unauthorized",
        "password": "passenger-pass-123",
        "role": "Staff",
    }).status_code == 403
    assert client.post("/api/users", headers=admin_headers, json={
        "username": "unapproved.admin",
        "display_name": "Unexpected Admin",
        "password": "admin-pass-123",
        "role": "Admin",
    }).status_code == 422


def test_authenticated_browser_camera_capture_updates_live_data(client):
    headers = login(client, "admin", "admin123")
    ok, encoded = cv2.imencode(".jpg", np.zeros((360, 640, 3), dtype=np.uint8))
    assert ok
    response = client.post("/api/cameras/1/capture", headers=headers, json={
        "frame_jpeg": base64.b64encode(encoded).decode("ascii"),
    })
    assert response.status_code == 200
    assert response.json()["accepted"] is True
    assert response.json()["coach"]["source"] == "live"
    preview = client.get("/api/cameras/1/frame", headers=headers).json()
    assert preview["frame_jpeg"]
    camera = client.get("/api/cameras", headers=headers).json()[0]
    assert camera["source_type"] == "webcam"
    passenger_headers = login(client, "passenger", "passenger123")
    forbidden = client.post("/api/cameras/1/capture", headers=passenger_headers,
                            json={"frame_jpeg": "not-used"})
    assert forbidden.status_code == 403
    invalid = client.post("/api/cameras/1/capture", headers=headers,
                          json={"frame_jpeg": "not-an-image"})
    assert invalid.status_code == 422


def test_crowd_status_thresholds():
    assert crowd_status(50, 100) == "Low"
    assert crowd_status(51, 100) == "Moderate"
    assert crowd_status(75, 100) == "Moderate"
    assert crowd_status(76, 100) == "High"
    assert crowd_status(100, 100) == "High"
    assert crowd_status(101, 100) == "Overcrowded"


def test_short_camera_bursts_do_not_create_extreme_forecasts(client):
    headers = {"X-Camera-Key": "test-camera-key"}
    for count in (20, 50):
        response = client.post("/api/telemetry/ingest", headers=headers, json={
            "train_number": "12345", "coach_code": "S4", "count": count,
            "confidence": 0.8, "source": "simulated",
        })
        assert response.status_code == 200
    for prediction in response.json()["coach"]["predictions"].values():
        assert abs(prediction["count"] - 50) <= 5


def test_stale_samples_are_marked_and_predictions_degraded(client):
    response = client.post("/api/telemetry/ingest", headers={"X-Camera-Key": "test-camera-key"}, json={
        "train_number": "12345", "coach_code": "GN", "count": 45,
        "confidence": 0.9, "source": "live", "captured_at": "2020-01-01T00:00:00Z",
    })
    assert response.status_code == 200
    coach = response.json()["coach"]
    assert coach["age_seconds"] > 60
    assert all(prediction["confidence"] < 0.1 for prediction in coach["predictions"].values())
    assert all("stale" in prediction["reason"].lower() for prediction in coach["predictions"].values())


def test_long_gaps_do_not_create_fake_trend_slopes(client):
    headers = {"X-Camera-Key": "test-camera-key"}
    for count, captured_at in (
        (20, (datetime.now(timezone.utc) - timedelta(minutes=20)).isoformat()),
        (80, datetime.now(timezone.utc).isoformat()),
    ):
        response = client.post("/api/telemetry/ingest", headers=headers, json={
            "train_number": "12345", "coach_code": "B1", "count": count,
            "confidence": 0.8, "source": "live", "captured_at": captured_at,
        })
        assert response.status_code == 200
    predictions = response.json()["coach"]["predictions"]
    assert all(abs(item["count"] - 80) <= 1 for item in predictions.values())
    assert predictions["60"]["confidence"] < 0.35


def test_ingest_persists_broadcasts_and_updates_predictions(client):
    headers = {"X-Camera-Key": "test-camera-key"}
    token = login(client)["Authorization"].split(" ", 1)[1]
    staff_token = login(client, "staff", "staff123")["Authorization"].split(" ", 1)[1]
    with client.websocket_connect(f"/ws/live?token={token}") as socket, \
            client.websocket_connect(f"/ws/live?token={staff_token}") as staff_socket:
        response = client.post("/api/telemetry/ingest", headers=headers, json={
            "train_number": "12345", "coach_code": "S1", "count": 80,
            "capacity": 72, "confidence": 0.91, "source": "simulated",
        })
        assert response.status_code == 200
        message = socket.receive_json()
        staff_message = staff_socket.receive_json()
        assert message["type"] == "telemetry"
        assert message["coach"]["status"] == "Overcrowded"
        assert staff_message["type"] == "telemetry"
        assert staff_message["coach"]["count"] == 80
        assert {15, 30, 60}.issubset({int(key) for key in message["coach"]["predictions"]})
        assert message["active_alert"]["severity"] == "Critical"
        assert "action_notes" not in message["active_alert"]
        history = client.get("/api/history", headers=login(client)).json()
        assert history[-1]["count"] == 80
        live = client.get("/api/live", headers=login(client)).json()
        assert next(c for c in live["trains"][0]["coaches"] if c["code"] == "S1")["count"] == 80


def test_role_authorization_and_camera_key_are_enforced(client):
    passenger_headers = login(client)
    assert client.get("/api/incidents", headers=passenger_headers).status_code == 403
    assert client.post("/api/telemetry/ingest", json={
        "coach_code": "S1", "count": 10,
    }).status_code == 401
    staff_headers = login(client, "staff", "staff123")
    assert client.get("/api/incidents", headers=staff_headers).status_code == 200
    admin_headers = login(client, "admin", "admin123")
    analytics = client.get("/api/analytics", headers=admin_headers)
    assert analytics.status_code == 200
    assert "weekday_weekend" in analytics.json()


def test_camera_config_uses_admin_roi_settings(client):
    response = client.get("/api/camera-config/12345/S1", headers={"X-Camera-Key": "test-camera-key"})
    assert response.status_code == 200
    assert len(response.json()["roi"]) >= 3


def test_staff_can_assign_and_resolve_alerts_and_export_history(client):
    ingested = client.post("/api/telemetry/ingest", headers={"X-Camera-Key": "test-camera-key"}, json={
        "train_number": "12345", "coach_code": "S2", "count": 72,
        "capacity": 72, "confidence": 0.9, "source": "live",
    })
    assert ingested.status_code == 200
    staff_headers = login(client, "staff", "staff123")
    alerts = client.get("/api/alerts", headers=staff_headers).json()
    alert = next(item for item in alerts if item["coach_code"] == "S2")
    assigned = client.patch(f"/api/alerts/{alert['id']}", headers=staff_headers,
                            json={"status": "assigned", "action_notes": "Control room notified."})
    assert assigned.status_code == 200
    assert assigned.json()["action_notes"] == "Control room notified."
    passenger_alert = next(item for item in client.get("/api/alerts", headers=login(client)).json()
                           if item["id"] == alert["id"])
    assert "action_notes" not in passenger_alert
    resolved = client.patch(f"/api/alerts/{alert['id']}", headers=staff_headers,
                            json={"status": "resolved", "action_notes": "Passenger flow stabilized."})
    assert resolved.json()["status"] == "resolved"
    csv_response = client.get("/api/export.csv", headers=login(client, "admin", "admin123"))
    assert csv_response.status_code == 200
    assert "occupancy_pct" in csv_response.text


def test_station_flow_and_duty_assignments_are_persisted(client):
    staff_headers = login(client, "staff", "staff123")
    duties = client.get("/api/duties", headers=staff_headers)
    assert duties.status_code == 200
    assert duties.json()[0]["username"] == "staff"
    admin_headers = login(client, "admin", "admin123")
    update = client.patch("/api/trains/12345/stops/2/flow", headers=admin_headers,
                          json={"boarding": 31, "deboarding": 10})
    assert update.status_code == 200
    stops = client.get("/api/route", headers=staff_headers).json()["stops"]
    assert stops[1]["boarding"] == 31
    assert stops[1]["post_station_occupancy"] == stops[0]["post_station_occupancy"] + 21


def test_mobile_camera_session_is_admin_scoped_and_ingests_frames(client):
    admin_headers = login(client, "admin", "admin123")
    denied = client.post("/api/camera-node/session", json={"train_number": "12345"},
                         headers=login(client, "staff", "staff123"))
    assert denied.status_code == 403

    invitation = client.post("/api/camera-node/session", headers=admin_headers,
                             json={"train_number": "12345"})
    assert invitation.status_code == 200
    invitation_data = invitation.json()
    assert invitation_data["expires_in_seconds"] == 3600
    assert "<svg" in invitation_data["qr_svg"]
    token = parse_qs(urlsplit(invitation_data["url"]).query)["token"][0]

    session = client.get("/api/camera-node/session",
                         headers={"X-Camera-Session": token})
    assert session.status_code == 200
    node = session.json()
    assert node["train_number"] == "12345"
    assert {item["code"] for item in node["coaches"]} == {
        "S1", "S2", "S3", "S4", "B1", "A1", "GN"
    }

    forbidden_count = client.post("/api/telemetry/ingest",
                                  headers={"X-Camera-Session": token},
                                  json={"train_number": "12345", "coach_code": "S1", "count": 10})
    assert forbidden_count.status_code == 422
    wrong_train = client.post("/api/telemetry/ingest",
                              headers={"X-Camera-Session": token},
                              json={"train_number": "22439", "coach_code": "S1", "frame_jpeg": "unused"})
    assert wrong_train.status_code == 403

    ok, encoded = cv2.imencode(".jpg", np.zeros((360, 640, 3), dtype=np.uint8))
    assert ok
    frame = client.post("/api/telemetry/ingest", headers={"X-Camera-Session": token}, json={
        "train_number": "12345", "coach_code": "S1", "camera_id": "12345-S1 Camera",
        "frame_jpeg": base64.b64encode(encoded).decode("ascii"),
    })
    assert frame.status_code == 200
    assert frame.json()["coach"]["source"] == "live"

    expired = issue_camera_node_token("12345", ttl_seconds=-1)
    assert read_camera_node_token(expired) is None
    assert client.get("/api/camera-node/session",
                      headers={"X-Camera-Session": expired}).status_code == 401


def test_mobile_camera_link_uses_configured_https_public_origin(client, monkeypatch):
    monkeypatch.setenv("TRINETRA_PUBLIC_URL", "https://rail.example.test/")
    invitation = client.post("/api/camera-node/session",
                             headers=login(client, "admin", "admin123"),
                             json={"train_number": "12345"})
    assert invitation.status_code == 200
    assert invitation.json()["url"].startswith("https://rail.example.test/camera-node?")


def test_occupancy_and_comfort_responses_exclude_removed_fields(client):
    response = client.post("/api/telemetry/ingest", headers={"X-Camera-Key": "test-camera-key"}, json={
        "train_number": "12345", "coach_code": "S3", "count": 50,
        "capacity": 100, "confidence": 0.8, "source": "live",
    })
    assert response.status_code == 200
    coach = response.json()["coach"]
    assert 0 <= coach["comfort_score"] <= 100
    assert set(coach) == {
        "code", "capacity", "count", "occupancy_pct", "status", "comfort_score",
        "confidence", "source", "updated_at", "age_seconds", "predictions",
    }

    history = client.get("/api/history?train_number=12345&coach_code=S3",
                         headers=login(client)).json()
    assert set(history[-1]) == {
        "id", "train_number", "coach_code", "count", "capacity", "occupancy_pct",
        "confidence", "source", "captured_at",
    }
    cameras = client.get("/api/cameras", headers=login(client, "admin", "admin123")).json()
    assert set(cameras[0]) == {
        "id", "name", "train_number", "coach_code", "source_type", "source_url",
        "roi", "enabled", "last_seen",
    }
    node = client.get("/api/camera-node/session", headers={
        "X-Camera-Session": issue_camera_node_token("12345")
    })
    assert node.status_code == 200
    assert set(node.json()["coaches"][0]) == {"code", "capacity", "camera_id"}
    assert halt_duration("23:58", "00:02") == 4


def test_passenger_watch_notifies_only_at_threshold_crossing(client):
    passenger_headers = login(client)
    url = "/api/watches/12345/S4"
    assert client.put(url, headers=passenger_headers, json={"enabled": False}).status_code == 200
    baseline = client.post("/api/telemetry/ingest", headers={"X-Camera-Key": "test-camera-key"}, json={
        "train_number": "12345", "coach_code": "S4", "count": 10,
        "capacity": 100, "source": "live",
    })
    assert baseline.status_code == 200
    assert client.put(url, headers=passenger_headers, json={"enabled": True}).json()["enabled"]

    token = passenger_headers["Authorization"].split(" ", 1)[1]
    with client.websocket_connect(f"/ws/live?token={token}") as socket:
        crossing = client.post("/api/telemetry/ingest", headers={"X-Camera-Key": "test-camera-key"}, json={
            "train_number": "12345", "coach_code": "S4", "count": 75,
            "capacity": 100, "source": "live",
        })
        assert crossing.status_code == 200
        message = socket.receive_json()
        assert message["type"] == "notification"
        assert message["notification"]["coach_code"] == "S4"
        assert "75%" in message["notification"]["message"]

    notifications = client.get("/api/notifications", headers=passenger_headers).json()
    assert any(item["coach_code"] == "S4" and "75%" in item["message"] for item in notifications)


def test_station_surge_scenarios_are_role_checked_and_recalculate_risk(client):
    admin_headers = login(client, "admin", "admin123")
    update = client.patch("/api/trains/12345/stops/2/flow", headers=admin_headers,
                          json={"boarding": 40, "deboarding": 0})
    assert update.status_code == 200
    staff_headers = login(client, "staff", "staff123")
    normal = client.get("/api/scenarios/12345?scenario=normal", headers=staff_headers)
    festival = client.get("/api/scenarios/12345?scenario=festival", headers=staff_headers)
    assert normal.status_code == festival.status_code == 200
    assert festival.json()["boarding_factor"] == 1.5
    assert festival.json()["stations"][0]["scenario_boarding"] > normal.json()["stations"][0]["scenario_boarding"]
    assert festival.json()["recommendations"]
    assert client.get("/api/scenarios/12345?scenario=festival",
                      headers=login(client)).status_code == 403
