import asyncio
import base64
import bisect
import csv
import hmac
import io
import math
import os
import socket
from contextlib import asynccontextmanager
from datetime import date, datetime, timezone
from typing import Literal
from urllib.parse import urlencode, urlsplit

import cv2
import numpy as np
import qrcode
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from qrcode.image.svg import SvgPathImage
from sqlalchemy import desc, func, inspect as sa_inspect, select, text
from sqlalchemy.orm import Session, joinedload

from database import Base, SessionLocal, engine, get_db
from models import Alert, Camera, Coach, CoachWatch, ControlNote, DutyAssignment, Feedback, Incident, PassengerNotification, Snapshot, Station, Train, TrainStop, User
from security import hash_password, issue_camera_node_token, issue_token, read_camera_node_token, read_token, verify_password
from services import coach_payload, crowd_status, halt_duration, snapshots_for, train_payload, update_alert

FRONTEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "frontend"))


@asynccontextmanager
async def lifespan(_: FastAPI):
    initialize_database()
    yield


app = FastAPI(title="TriNetra Live", version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("TRINETRA_CORS_ORIGINS", "*").split(","),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class LoginRequest(BaseModel):
    username: str
    password: str


class SignupRequest(BaseModel):
    username: str = Field(min_length=3, max_length=80)
    display_name: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=8, max_length=128)


class TelemetryRequest(BaseModel):
    train_number: str = "12345"
    camera_id: str = "camera-S1"
    coach_code: str
    count: int | None = Field(default=None, ge=0, le=5000)
    capacity: int | None = Field(default=None, ge=1, le=1000)
    confidence: float = Field(default=0.65, ge=0, le=1)
    source: Literal["live", "simulated"] = "simulated"
    captured_at: datetime | None = None
    frame_jpeg: str | None = Field(default=None, max_length=2_800_000)


class BrowserCaptureRequest(BaseModel):
    frame_jpeg: str = Field(min_length=1, max_length=2_800_000)


class AlertUpdate(BaseModel):
    status: Literal["open", "assigned", "resolved"]
    assigned_to: str | None = None
    action_notes: str = ""


class IncidentCreate(BaseModel):
    train_number: str = "12345"
    coach_code: str = ""
    category: str
    description: str


class IncidentUpdate(BaseModel):
    status: Literal["open", "investigating", "resolved"]
    action_notes: str = ""


class FeedbackCreate(BaseModel):
    train_number: str = "12345"
    coach_code: str
    rating: Literal["Higher than shown", "Lower than shown", "Approximately correct"]
    comment: str = ""


class CameraUpdate(BaseModel):
    name: str | None = None
    train_number: str | None = None
    coach_code: str | None = None
    source_type: Literal["webcam", "video", "rtsp", "simulated"] | None = None
    source_url: str | None = None
    roi: list[list[float]] | None = None
    enabled: bool | None = None


class CameraNodeSessionCreate(BaseModel):
    train_number: str = Field(min_length=2, max_length=20)


class CoachWatchUpdate(BaseModel):
    enabled: bool


class NoteCreate(BaseModel):
    train_number: str = "12345"
    note: str = Field(min_length=1, max_length=4000)


class CapacityUpdate(BaseModel):
    capacity: int = Field(ge=1, le=1000)


class StopFlowUpdate(BaseModel):
    boarding: int = Field(ge=0, le=10000)
    deboarding: int = Field(ge=0, le=10000)


class TrainCreate(BaseModel):
    number: str = Field(min_length=2, max_length=20, pattern=r"^[A-Za-z0-9-]+$")
    name: str = Field(min_length=2, max_length=100)
    origin: str = Field(min_length=2, max_length=100)
    destination: str = Field(min_length=2, max_length=100)
    coach_codes: list[str] = Field(default_factory=lambda: ["C1", "C2", "C3", "C4", "D1"], min_length=1, max_length=24)
    route_stations: list[str] = Field(default_factory=list, max_length=24)


class DutyCreate(BaseModel):
    username: str
    train_number: str = "12345"
    service_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    shift_start: str = Field(pattern=r"^\d{2}:\d{2}$")
    shift_end: str = Field(pattern=r"^\d{2}:\d{2}$")
    post: str = Field(min_length=1, max_length=160)


class UserCreate(BaseModel):
    username: str = Field(min_length=3, max_length=80)
    display_name: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=8, max_length=128)
    role: Literal["Passenger", "Staff"]
    assigned_train: str | None = None
    assigned_station: str | None = None


class UserUpdate(BaseModel):
    username: str | None = Field(default=None, min_length=3, max_length=80)
    display_name: str | None = Field(default=None, min_length=1, max_length=120)
    password: str | None = Field(default=None, min_length=8, max_length=128)
    role: Literal["Passenger", "Staff"] | None = None
    assigned_train: str | None = None
    assigned_station: str | None = None
    active: bool | None = None


class ConnectionManager:
    def __init__(self):
        self.connections: set[WebSocket] = set()
        self.user_ids: dict[WebSocket, int] = {}

    async def connect(self, socket: WebSocket, user_id: int):
        await socket.accept()
        self.connections.add(socket)
        self.user_ids[socket] = user_id

    def disconnect(self, socket: WebSocket):
        self.connections.discard(socket)
        self.user_ids.pop(socket, None)

    async def disconnect_user(self, user_id: int):
        for socket in list(self.connections):
            if self.user_ids.get(socket) != user_id:
                continue
            try:
                await socket.close(code=1008, reason="Account deactivated.")
            except (RuntimeError, WebSocketDisconnect):
                pass
            self.disconnect(socket)

    async def broadcast(self, data: dict):
        stale = []
        for socket in list(self.connections):
            try:
                await socket.send_json(data)
            except Exception:
                stale.append(socket)
        for socket in stale:
            self.disconnect(socket)

    async def broadcast_to_user(self, user_id: int, data: dict):
        stale = []
        for socket in list(self.connections):
            if self.user_ids.get(socket) != user_id:
                continue
            try:
                await socket.send_json(data)
            except Exception:
                stale.append(socket)
        for socket in stale:
            self.disconnect(socket)


manager = ConnectionManager()
latest_frames: dict[str, str] = {}


def current_user(
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> User:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Sign in to continue.")
    user_id = read_token(authorization[7:].strip())
    user = db.get(User, user_id) if user_id else None
    if not user or not user.active:
        raise HTTPException(401, "Session expired. Please sign in again.")
    return user


def require_roles(*roles: str):
    def dependency(user: User = Depends(current_user)):
        if user.role not in roles:
            raise HTTPException(403, "Your role cannot perform this action.")
        return user

    return dependency


def alert_data(alert: Alert, include_internal: bool = True):
    data = {
        "id": alert.id,
        "train_number": alert.train_number,
        "coach_code": alert.coach_code,
        "severity": alert.severity,
        "title": alert.title,
        "message": alert.message,
        "status": alert.status,
        "created_at": alert.created_at.isoformat(),
    }
    if include_internal:
        data.update({"assigned_to": alert.assigned_to, "action_notes": alert.action_notes})
    return data


def incident_data(incident: Incident):
    return {
        "id": incident.id,
        "train_number": incident.train_number,
        "coach_code": incident.coach_code,
        "category": incident.category,
        "description": incident.description,
        "status": incident.status,
        "action_notes": incident.action_notes,
        "reported_by": incident.reported_by,
        "created_at": incident.created_at.isoformat(),
        "updated_at": incident.updated_at.isoformat(),
    }


def initialize_database():
    Base.metadata.create_all(bind=engine)
    with engine.begin() as connection:
        tables = sa_inspect(connection)
        columns_to_add = {
            "users": {
                "active": "BOOLEAN NOT NULL DEFAULT 1",
                "assigned_train": "VARCHAR(20)",
                "assigned_station": "VARCHAR(100)",
            },
        }
        for table_name, columns in columns_to_add.items():
            existing = {column["name"] for column in tables.get_columns(table_name)}
            for column_name, column_type in columns.items():
                if column_name not in existing:
                    connection.execute(text(
                        f"ALTER TABLE {table_name} ADD COLUMN {column_name} {column_type}"
                    ))
        legacy_columns = {
            "coaches": ("doorway_count",),
            "snapshots": ("doorway_count",),
            "cameras": ("doorway_roi",),
        }
        for table_name, column_names in legacy_columns.items():
            existing = {column["name"] for column in tables.get_columns(table_name)}
            for column_name in column_names:
                if column_name in existing:
                    connection.execute(text(
                        f"ALTER TABLE {table_name} DROP COLUMN {column_name}"
                    ))
    db = SessionLocal()
    try:
        train = db.execute(select(Train).where(Train.number == "12345").options(joinedload(Train.coaches))).unique().scalar_one_or_none()
        if not train:
            train = Train(number="12345", name="Express", origin="Ludhiana", destination="New Delhi")
            db.add(train)
            db.flush()
            coach_data = [
                ("S1", 72, 36), ("S2", 72, 48), ("S3", 72, 53), ("S4", 72, 29),
                ("B1", 72, 40), ("A1", 48, 21), ("GN", 90, 62),
            ]
            db.add_all([Coach(train_id=train.id, code=c, capacity=cap, occupancy=count,
                              status=crowd_status(count, cap), source="estimated")
                        for c, cap, count in coach_data])
            stops = [
                ("LDH", "Ludhiana Junction", "Ludhiana", "18:10", "18:20", 0, 0),
                ("JUC", "Jalandhar City", "Jalandhar", "19:05", "19:10", 28, 12),
                ("ASR", "Amritsar Junction", "Amritsar", "20:15", "20:25", 46, 8),
                ("BEAS", "Beas", "Beas", "21:02", "21:04", 5, 14),
                ("UMB", "Ambala Cantt", "Ambala", "23:00", "23:10", 32, 29),
                ("NDLS", "New Delhi", "New Delhi", "05:50", "05:50", 0, 78),
            ]
            for idx, (code, name, city, arr, dep, board, alight) in enumerate(stops, 1):
                station = Station(code=code, name=name, city=city)
                db.add(station)
                db.flush()
                db.add(TrainStop(train_id=train.id, station_id=station.id, sequence=idx,
                                 arrival=arr, departure=dep, boarding=board, deboarding=alight))
        seed_premium_trains(db)
        demo_users = [
            ("passenger", "Asha Passenger", "Passenger", "passenger123"),
            ("staff", "Ravi Staff", "Staff", "staff123"),
            ("admin", "TriNetra Admin", "Admin", "admin123"),
        ]
        for username, display, role, password in demo_users:
            if not db.scalar(select(User).where(User.username == username)):
                db.add(User(username=username, display_name=display, role=role,
                            password_hash=hash_password(password), active=True))
        db.flush()
        train = db.execute(select(Train).where(Train.number == "12345").options(joinedload(Train.coaches))).unique().scalar_one_or_none()
        staff_user = db.scalar(select(User).where(User.username == "staff"))
        if not db.scalar(select(DutyAssignment).where(DutyAssignment.user_id == staff_user.id)):
            db.add(DutyAssignment(user_id=staff_user.id, train_number=train.number,
                                  service_date=date.today().isoformat(), shift_start="16:00",
                                  shift_end="00:00", post="Express operations control room"))
        for coach in train.coaches:
            if not db.scalar(select(Camera).where(Camera.train_number == train.number,
                                                  Camera.coach_code == coach.code)):
                db.add(Camera(name=f"{coach.code} Camera", train_number=train.number, coach_code=coach.code,
                              source_type="simulated", roi=[[0, 0], [1, 0], [1, 1], [0, 1]]))
        db.commit()
    finally:
        db.close()


def seed_premium_trains(db: Session):
    services = [
        {
            "number": "22439", "name": "New Delhi–Katra Vande Bharat",
            "origin": "New Delhi", "destination": "Shri Mata Vaishno Devi Katra",
            "coaches": [("EC1", 52, 31), ("C1", 78, 42), ("C2", 78, 54), ("C3", 78, 37),
                        ("C4", 78, 48), ("D1", 78, 39), ("D2", 78, 27)],
            "stops": [("NDLS", "New Delhi", "New Delhi", "06:00", "06:00", 0, 0),
                      ("UMB", "Ambala Cantt", "Ambala", "08:40", "08:42", 18, 8),
                      ("LDH", "Ludhiana Junction", "Ludhiana", "10:00", "10:02", 24, 11),
                      ("JAT", "Jammu Tawi", "Jammu", "13:10", "13:12", 31, 16),
                      ("SVDK", "Shri Mata Vaishno Devi Katra", "Katra", "14:00", "14:00", 0, 88)],
        },
        {
            "number": "20607", "name": "Chennai–Mysuru Vande Bharat",
            "origin": "MGR Chennai Central", "destination": "Mysuru Junction",
            "coaches": [("EC1", 52, 26), ("C1", 78, 49), ("C2", 78, 44), ("C3", 78, 57),
                        ("C4", 78, 35), ("D1", 78, 41), ("D2", 78, 29)],
            "stops": [("MAS", "MGR Chennai Central", "Chennai", "05:50", "05:50", 0, 0),
                      ("KPD", "Katpadi Junction", "Vellore", "07:45", "07:47", 22, 9),
                      ("SBC", "KSR Bengaluru", "Bengaluru", "10:15", "10:20", 38, 21),
                      ("MYS", "Mysuru Junction", "Mysuru", "12:20", "12:20", 0, 71)],
        },
        {
            "number": "20901", "name": "Mumbai–Gandhinagar Vande Bharat",
            "origin": "Mumbai Central", "destination": "Gandhinagar Capital",
            "coaches": [("EC1", 52, 34), ("C1", 78, 52), ("C2", 78, 46), ("C3", 78, 61),
                        ("C4", 78, 43), ("D1", 78, 37), ("D2", 78, 28)],
            "stops": [("MMCT", "Mumbai Central", "Mumbai", "06:00", "06:00", 0, 0),
                      ("BVI", "Borivali", "Mumbai", "06:25", "06:27", 13, 4),
                      ("ST", "Surat", "Surat", "08:00", "08:02", 29, 11),
                      ("BRC", "Vadodara Junction", "Vadodara", "09:15", "09:17", 21, 17),
                      ("ADI", "Ahmedabad Junction", "Ahmedabad", "10:25", "10:30", 34, 20),
                      ("GNC", "Gandhinagar Capital", "Gandhinagar", "11:10", "11:10", 0, 82)],
        },
        {
            "number": "20825", "name": "Bilaspur–Nagpur Vande Bharat",
            "origin": "Bilaspur Junction", "destination": "Nagpur Junction",
            "coaches": [("EC1", 52, 20), ("C1", 78, 36), ("C2", 78, 47), ("C3", 78, 42),
                        ("C4", 78, 31), ("D1", 78, 52), ("D2", 78, 24)],
            "stops": [("BSP", "Bilaspur Junction", "Bilaspur", "06:45", "06:45", 0, 0),
                      ("R", "Raipur Junction", "Raipur", "08:20", "08:22", 33, 12),
                      ("DURG", "Durg Junction", "Durg", "09:10", "09:12", 17, 15),
                      ("G", "Gondia Junction", "Gondia", "11:05", "11:07", 28, 17),
                      ("NGP", "Nagpur Junction", "Nagpur", "12:15", "12:15", 0, 68)],
        },
        {
            "number": "12001", "name": "Bhopal Shatabdi Express",
            "origin": "New Delhi", "destination": "Rani Kamlapati",
            "coaches": [("EC1", 52, 29), ("C1", 78, 48), ("C2", 78, 55), ("C3", 78, 41),
                        ("C4", 78, 36), ("D1", 78, 44), ("D2", 78, 31)],
            "stops": [("NDLS", "New Delhi", "New Delhi", "06:00", "06:00", 0, 0),
                      ("AGC", "Agra Cantt", "Agra", "07:50", "07:52", 28, 13),
                      ("GWL", "Gwalior Junction", "Gwalior", "09:25", "09:27", 19, 10),
                      ("JHS", "Jhansi Junction", "Jhansi", "10:45", "10:47", 22, 16),
                      ("BINA", "Bina Junction", "Bina", "12:20", "12:22", 17, 21),
                      ("RKMP", "Rani Kamlapati", "Bhopal", "14:00", "14:00", 0, 63)],
        },
    ]
    for service in services:
        if db.scalar(select(Train.id).where(Train.number == service["number"])):
            continue
        train = Train(number=service["number"], name=service["name"],
                      origin=service["origin"], destination=service["destination"])
        db.add(train)
        db.flush()
        db.add_all([
            Coach(train_id=train.id, code=code, capacity=capacity, occupancy=count,
                  status=crowd_status(count, capacity), source="estimated")
            for code, capacity, count in service["coaches"]
        ])
        for sequence, (code, name, city, arrival, departure, boarding, deboarding) in enumerate(service["stops"], 1):
            station = db.scalar(select(Station).where(Station.code == code))
            if not station:
                station = Station(code=code, name=name, city=city)
                db.add(station)
                db.flush()
            db.add(TrainStop(train_id=train.id, station_id=station.id, sequence=sequence,
                             arrival=arrival, departure=departure,
                             boarding=boarding, deboarding=deboarding))
        for code, _capacity, _count in service["coaches"]:
            db.add(Camera(name=f"{service['number']}-{code} Camera", train_number=train.number,
                          coach_code=code, source_type="simulated",
                          roi=[[0, 0], [1, 0], [1, 1], [0, 1]]))


@app.get("/api/health")
def health(db: Session = Depends(get_db)):
    db.execute(select(Train.id).limit(1)).first()
    return {"status": "ok", "service": "TriNetra Live"}


@app.post("/api/auth/login")
def login(body: LoginRequest, db: Session = Depends(get_db)):
    username = body.username.strip().lower()
    user = db.scalar(select(User).where(func.lower(func.trim(User.username)) == username))
    if not user or not user.active or not verify_password(body.password, user.password_hash):
        raise HTTPException(401, "Incorrect username or password.")
    return {"access_token": issue_token(user.id), "token_type": "bearer",
            "user": {"username": user.username, "display_name": user.display_name, "role": user.role,
                     "assigned_train": user.assigned_train, "assigned_station": user.assigned_station}}


@app.post("/api/auth/signup", status_code=201)
def signup(body: SignupRequest, db: Session = Depends(get_db)):
    username = body.username.strip().lower()
    display_name = body.display_name.strip()
    if len(username) < 3 or not display_name:
        raise HTTPException(422, "Enter a valid username or email and display name.")
    if db.scalar(select(User).where(func.lower(func.trim(User.username)) == username)):
        raise HTTPException(409, "That username or email is already registered.")
    user = User(username=username, display_name=display_name, role="Passenger",
                password_hash=hash_password(body.password), active=True)
    db.add(user)
    db.commit()
    return {"access_token": issue_token(user.id), "token_type": "bearer",
            "user": {"username": user.username, "display_name": user.display_name, "role": user.role,
                     "assigned_train": None, "assigned_station": None}}


@app.get("/api/auth/me")
def me(user: User = Depends(current_user)):
    return {"username": user.username, "display_name": user.display_name, "role": user.role,
            "assigned_train": user.assigned_train, "assigned_station": user.assigned_station}


@app.get("/api/trains")
def list_trains(db: Session = Depends(get_db), user: User = Depends(current_user)):
    trains = db.scalars(select(Train).options(joinedload(Train.coaches), joinedload(Train.stops).joinedload(TrainStop.station))).unique().all()
    return [train_payload(db, train) for train in trains]


def server_lan_ip() -> str:
    probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        probe.connect(("192.0.2.1", 80))
        address = probe.getsockname()[0]
        if not address.startswith("127."):
            return address
    except OSError:
        pass
    finally:
        probe.close()
    try:
        return socket.gethostbyname(socket.gethostname())
    except OSError:
        return "127.0.0.1"


def camera_node_base_url(request: Request) -> str:
    configured = os.getenv("TRINETRA_PUBLIC_URL", "").strip()
    if configured:
        return configured.rstrip("/")
    scheme = request.url.scheme
    host = server_lan_ip()
    port = request.url.port
    default_port = 443 if scheme == "https" else 80
    port_suffix = f":{port}" if port and port != default_port else ""
    return f"{scheme}://{host}{port_suffix}"


@app.post("/api/camera-node/session")
def create_camera_node_session(body: CameraNodeSessionCreate, request: Request,
                               db: Session = Depends(get_db),
                               user: User = Depends(require_roles("Admin"))):
    train = db.execute(select(Train).where(Train.number == body.train_number)
                       .options(joinedload(Train.coaches))).unique().scalar_one_or_none()
    if not train:
        raise HTTPException(404, "Train not found.")
    cameras = db.scalars(select(Camera).where(
        Camera.train_number == train.number, Camera.enabled.is_(True)
    )).all()
    if not cameras:
        raise HTTPException(409, "This train has no enabled cameras.")
    token = issue_camera_node_token(train.number)
    base_url = camera_node_base_url(request)
    camera_url = f"{base_url}/camera-node?{urlencode({'token': token})}"
    qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=7, border=3)
    qr.add_data(camera_url)
    qr.make(fit=True)
    output = io.BytesIO()
    qr.make_image(image_factory=SvgPathImage).save(output)
    return {
        "train_number": train.number,
        "url": camera_url,
        "qr_svg": output.getvalue().decode("utf-8"),
        "expires_in_seconds": 60 * 60,
    }


@app.get("/api/camera-node/session")
def get_camera_node_session(x_camera_session: str | None = Header(default=None),
                            db: Session = Depends(get_db)):
    claims = read_camera_node_token(x_camera_session or "")
    if not claims:
        raise HTTPException(401, "Camera link is invalid or expired. Generate a fresh QR code in Camera Management.")
    train = db.execute(select(Train).where(Train.number == claims["train"])
                       .options(joinedload(Train.coaches))).unique().scalar_one_or_none()
    if not train:
        raise HTTPException(404, "The train for this camera link no longer exists.")
    cameras = {camera.coach_code: camera for camera in db.scalars(select(Camera).where(
        Camera.train_number == train.number, Camera.enabled.is_(True)
    )).all()}
    return {
        "train_number": train.number,
        "train_name": train.name,
        "coaches": [
            {"code": coach.code, "capacity": coach.capacity, "camera_id": cameras[coach.code].name}
            for coach in sorted(train.coaches, key=lambda item: item.id)
            if coach.code in cameras
        ],
    }


def get_or_create_station(db: Session, name: str) -> Station:
    station = db.scalar(select(Station).where(func.lower(Station.name) == name.lower()))
    if station:
        return station
    base_code = "".join(character for character in name.upper() if character.isalnum())[:10] or "STATION"
    code = base_code
    suffix = 2
    while db.scalar(select(Station.id).where(Station.code == code)):
        code = f"{base_code[:9]}{suffix}"
        suffix += 1
    station = Station(code=code, name=name, city=name)
    db.add(station)
    db.flush()
    return station


@app.post("/api/trains", status_code=201)
def create_train(body: TrainCreate, db: Session = Depends(get_db),
                 user: User = Depends(require_roles("Admin"))):
    number = body.number.strip().upper()
    if db.scalar(select(Train.id).where(Train.number == number)):
        raise HTTPException(409, "A train with this number already exists.")
    name = body.name.strip()
    origin = body.origin.strip()
    destination = body.destination.strip()
    if any(len(value) < 2 for value in (name, origin, destination)):
        raise HTTPException(422, "Train name, origin and destination must contain at least two characters.")
    coach_codes = [code.strip().upper() for code in body.coach_codes if code.strip()]
    if not coach_codes or len(coach_codes) != len(set(coach_codes)):
        raise HTTPException(422, "Provide one or more unique coach codes.")
    if any(len(code) > 12 for code in coach_codes):
        raise HTTPException(422, "Coach codes must be 12 characters or fewer.")
    route_names = [origin, *(station.strip() for station in body.route_stations if station.strip()), destination]
    if any(not name for name in route_names):
        raise HTTPException(422, "Origin and destination are required.")
    if any(len(station) > 100 for station in route_names):
        raise HTTPException(422, "Station names must be 100 characters or fewer.")

    train = Train(number=number, name=name, origin=origin, destination=destination)
    db.add(train)
    db.flush()
    coaches = []
    for code in coach_codes:
        coach = Coach(train_id=train.id, code=code, capacity=72, occupancy=0,
                      status="Low", confidence=0.0, source="estimated")
        db.add(coach)
        coaches.append(coach)
        db.add(Camera(name=f"{number}-{code} Camera", train_number=number, coach_code=code,
                      source_type="simulated", roi=[[0, 0], [1, 0], [1, 1], [0, 1]]))
    for sequence, name in enumerate(route_names, 1):
        station = get_or_create_station(db, name)
        db.add(TrainStop(train_id=train.id, station_id=station.id, sequence=sequence,
                         arrival="—", departure="—", boarding=0, deboarding=0))
    db.commit()
    train = db.execute(select(Train).where(Train.id == train.id)
                       .options(joinedload(Train.coaches),
                                joinedload(Train.stops).joinedload(TrainStop.station))).unique().scalar_one()
    return train_payload(db, train)


@app.get("/api/live")
def live_state(train_number: str | None = None, db: Session = Depends(get_db),
               user: User = Depends(current_user)):
    query = select(Train).options(joinedload(Train.coaches), joinedload(Train.stops).joinedload(TrainStop.station))
    if train_number:
        query = query.where(Train.number == train_number)
    trains = db.scalars(query).unique().all()
    alerts = db.scalars(select(Alert).where(Alert.status.in_(("open", "assigned"))).order_by(desc(Alert.created_at)).limit(20)).all()
    return {"trains": [train_payload(db, train) for train in trains],
            "alerts": [alert_data(a, user.role != "Passenger") for a in alerts],
            "server_time": datetime.now(timezone.utc).isoformat()}


@app.post("/api/telemetry/ingest")
async def ingest(body: TelemetryRequest, x_camera_key: str | None = Header(default=None),
                 db: Session = Depends(get_db),
                 x_camera_session: str | None = Header(default=None)):
    expected = os.getenv("TRINETRA_CAMERA_KEY", "local-camera-key")
    node_claims = read_camera_node_token(x_camera_session) if x_camera_session else None
    valid_camera_key = x_camera_key is not None and hmac.compare_digest(x_camera_key, expected)
    if not node_claims and not valid_camera_key:
        raise HTTPException(401, "Invalid camera key.")
    if node_claims and body.count is not None:
        raise HTTPException(422, "Camera-node links must submit frames for server-side person detection.")
    if body.count is None and not body.frame_jpeg:
        raise HTTPException(422, "Send a count or a camera frame for server-side detection.")
    train = db.execute(select(Train).where(Train.number == body.train_number)
                       .options(joinedload(Train.coaches))).unique().scalar_one_or_none()
    if not train:
        raise HTTPException(404, "Train not found.")
    if node_claims and node_claims["train"] != train.number:
        raise HTTPException(403, "This camera link is limited to another train.")
    coach = next((item for item in train.coaches if item.code == body.coach_code), None)
    if not coach:
        raise HTTPException(404, "Coach not found.")
    camera = db.scalar(select(Camera).where(Camera.name == body.camera_id))
    if not camera:
        camera = db.scalar(select(Camera).where(Camera.train_number == train.number,
                                                Camera.coach_code == coach.code))
    if camera and not camera.enabled:
        raise HTTPException(409, "This camera is disabled in Camera Management.")

    decoded_frame = None
    if body.count is None:
        if not camera:
            raise HTTPException(404, "Camera configuration not found for this coach.")
        try:
            count, confidence, annotated_frame = await asyncio.to_thread(
                analyze_browser_frame, body.frame_jpeg, camera.roi
            )
        except ValueError as exc:
            raise HTTPException(422, f"Invalid frame_jpeg: {exc}") from exc
        body.count = count
        body.confidence = confidence
        body.frame_jpeg = annotated_frame
        body.source = "live"
    if body.frame_jpeg:
        try:
            decoded_frame = base64.b64decode(body.frame_jpeg, validate=True)
            if len(decoded_frame) > 2_000_000:
                raise ValueError("Frame exceeds the 2 MB limit.")
        except ValueError as exc:
            raise HTTPException(422, f"Invalid frame_jpeg: {exc}") from exc

    captured = body.captured_at or datetime.now(timezone.utc)
    if captured.tzinfo is None:
        captured = captured.replace(tzinfo=timezone.utc)
    capacity = body.capacity or coach.capacity
    previous_status = coach.status
    previous_occupancy_pct = coach.occupancy / max(coach.capacity, 1) * 100
    coach.occupancy = body.count
    coach.capacity = capacity
    coach.status = crowd_status(body.count, capacity)
    coach.confidence = body.confidence
    coach.source = body.source
    coach.updated_at = captured
    db.add(Snapshot(train_number=train.number, coach_code=coach.code, count=body.count,
                    capacity=capacity, occupancy_pct=round(body.count / capacity * 100, 1),
                    confidence=body.confidence, source=body.source, captured_at=captured))
    if camera:
        camera.last_seen = captured
    update_alert(db, train.number, coach, coach.status)
    current_occupancy_pct = body.count / capacity * 100
    notifications = []
    if previous_occupancy_pct < 75 <= current_occupancy_pct:
        watches = db.scalars(select(CoachWatch).where(
            CoachWatch.train_number == train.number,
            CoachWatch.coach_code == coach.code,
            CoachWatch.enabled.is_(True),
            CoachWatch.threshold_pct <= current_occupancy_pct,
        )).all()
        for watch in watches:
            notification = PassengerNotification(
                user_id=watch.user_id,
                train_number=train.number,
                coach_code=coach.code,
                title=f"{coach.code} crossed your crowd watch threshold",
                message=f"{coach.code} is now {round(current_occupancy_pct)}% occupied "
                        f"({coach.occupancy}/{coach.capacity}); your watch threshold is "
                        f"{watch.threshold_pct}%.",
            )
            db.add(notification)
            notifications.append(notification)
    db.commit()
    for notification in notifications:
        db.refresh(notification)
        await manager.broadcast_to_user(notification.user_id, {
            "type": "notification",
            "notification": {
                "id": notification.id,
                "train_number": notification.train_number,
                "coach_code": notification.coach_code,
                "title": notification.title,
                "message": notification.message,
                "is_read": notification.is_read,
                "created_at": notification.created_at.isoformat(),
            },
        })
    active_alert = db.scalar(select(Alert).where(
        Alert.train_number == train.number, Alert.coach_code == coach.code,
        Alert.status.in_(("open", "assigned")),
    ).order_by(desc(Alert.created_at)))
    if decoded_frame is not None:
        latest_frames[f"{train.number}:{coach.code}"] = body.frame_jpeg
    payload = {"type": "telemetry", "train_number": train.number, "coach": coach_payload(db, coach),
               "active_alert": alert_data(active_alert, include_internal=False) if active_alert else None,
               "previous_status": previous_status, "server_time": datetime.now(timezone.utc).isoformat()}
    await manager.broadcast(payload)
    return {"accepted": True, "coach": coach_payload(db, coach)}


@app.get("/api/history")
def history(train_number: str = "12345", coach_code: str | None = None,
            limit: int = Query(default=100, ge=1, le=1000), db: Session = Depends(get_db),
            user: User = Depends(current_user)):
    rows = list(reversed(snapshots_for(db, train_number, coach_code, limit)))
    return [{"id": row.id, "train_number": row.train_number, "coach_code": row.coach_code,
             "count": row.count,
             "capacity": row.capacity, "occupancy_pct": row.occupancy_pct,
             "confidence": row.confidence, "source": row.source, "captured_at": row.captured_at.isoformat()}
            for row in rows]


@app.get("/api/history/predictions")
def historical_predictions(train_number: str = "12345", coach_code: str | None = None,
                           horizon_minutes: int = Query(default=15, ge=15, le=60),
                           db: Session = Depends(get_db), user: User = Depends(current_user)):
    query = select(Snapshot).where(Snapshot.train_number == train_number)
    if coach_code:
        query = query.where(Snapshot.coach_code == coach_code)
    rows = db.scalars(query.order_by(desc(Snapshot.captured_at)).limit(5000)).all()
    groups = {}
    for row in reversed(rows):
        groups.setdefault(row.coach_code, []).append(row)
    results = []
    horizon_seconds = horizon_minutes * 60
    for code, samples in groups.items():
        sampled = []
        last_bucket = None
        for sample in samples:
            at = sample.captured_at.replace(tzinfo=timezone.utc) if sample.captured_at.tzinfo is None else sample.captured_at
            bucket = int(at.timestamp() // 30)
            if bucket != last_bucket:
                sampled.append((sample, at))
                last_bucket = bucket
            else:
                sampled[-1] = (sample, at)
        times = [at.timestamp() for _, at in sampled]
        for index, (sample, at) in enumerate(sampled):
            target_index = bisect.bisect_left(times, times[index] + horizon_seconds)
            if target_index >= len(sampled):
                continue
            delta = times[target_index] - times[index]
            if delta < horizon_seconds * 0.6 or delta > horizon_seconds * 1.4:
                continue
            prior = max(0, index - 2)
            elapsed = max((times[index] - times[prior]) / 60, 0.5)
            rate = (sample.count - sampled[prior][0].count) / elapsed
            predicted = max(0, round(sample.count + rate * horizon_minutes))
            actual = sampled[target_index][0].count
            results.append({
                "coach_code": code, "predicted_at": at.isoformat(),
                "target_at": sampled[target_index][1].isoformat(),
                "predicted_count": predicted, "actual_count": actual,
                "absolute_error": abs(predicted - actual), "confidence": round(min(0.85, 0.45 + min(index, 8) * 0.04), 2),
            })
    errors = [item["absolute_error"] for item in results]
    return {
        "train_number": train_number, "horizon_minutes": horizon_minutes,
        "sample_count": len(results),
        "mean_absolute_error": round(sum(errors) / len(errors), 1) if errors else None,
        "accuracy_pct": round(max(0, 100 - sum(errors) / max(1, sum(item["actual_count"] for item in results)) * 100), 1) if errors else None,
        "method": "Retrospective linear-trend backtest against the nearest recorded actual sample.",
        "predictions": results[-200:],
    }


@app.get("/api/alerts")
def get_alerts(db: Session = Depends(get_db), user: User = Depends(current_user)):
    alerts = db.scalars(select(Alert).order_by(desc(Alert.created_at)).limit(100)).all()
    return [alert_data(a, user.role != "Passenger") for a in alerts]


def passenger_notification_data(item: PassengerNotification) -> dict:
    return {
        "id": item.id,
        "train_number": item.train_number,
        "coach_code": item.coach_code,
        "title": item.title,
        "message": item.message,
        "is_read": item.is_read,
        "created_at": item.created_at.isoformat(),
    }


@app.get("/api/watches")
def get_coach_watches(db: Session = Depends(get_db),
                      user: User = Depends(require_roles("Passenger"))):
    watches = db.scalars(select(CoachWatch).where(CoachWatch.user_id == user.id)).all()
    return [{"train_number": item.train_number, "coach_code": item.coach_code,
             "threshold_pct": item.threshold_pct, "enabled": item.enabled}
            for item in watches]


@app.put("/api/watches/{train_number}/{coach_code}")
def set_coach_watch(train_number: str, coach_code: str, body: CoachWatchUpdate,
                    db: Session = Depends(get_db),
                    user: User = Depends(require_roles("Passenger"))):
    coach = db.scalar(select(Coach).join(Train).where(
        Train.number == train_number, Coach.code == coach_code
    ))
    if not coach:
        raise HTTPException(404, "Coach not found.")
    watch = db.scalar(select(CoachWatch).where(
        CoachWatch.user_id == user.id,
        CoachWatch.train_number == train_number,
        CoachWatch.coach_code == coach_code,
    ))
    if not watch:
        if not body.enabled:
            return {"train_number": train_number, "coach_code": coach_code,
                    "threshold_pct": 75, "enabled": False}
        watch = CoachWatch(user_id=user.id, train_number=train_number,
                           coach_code=coach_code, threshold_pct=75, enabled=True)
        db.add(watch)
    else:
        watch.enabled = body.enabled
    db.commit()
    return {"train_number": watch.train_number, "coach_code": watch.coach_code,
            "threshold_pct": watch.threshold_pct, "enabled": watch.enabled}


@app.get("/api/notifications")
def get_passenger_notifications(db: Session = Depends(get_db),
                                user: User = Depends(require_roles("Passenger"))):
    items = db.scalars(select(PassengerNotification).where(
        PassengerNotification.user_id == user.id
    ).order_by(desc(PassengerNotification.created_at)).limit(100)).all()
    return [passenger_notification_data(item) for item in items]


@app.patch("/api/notifications/{notification_id}/read")
def mark_passenger_notification_read(notification_id: int, db: Session = Depends(get_db),
                                     user: User = Depends(require_roles("Passenger"))):
    item = db.scalar(select(PassengerNotification).where(
        PassengerNotification.id == notification_id,
        PassengerNotification.user_id == user.id,
    ))
    if not item:
        raise HTTPException(404, "Notification not found.")
    item.is_read = True
    db.commit()
    return passenger_notification_data(item)


@app.patch("/api/alerts/{alert_id}")
async def change_alert(alert_id: int, body: AlertUpdate, db: Session = Depends(get_db),
                       user: User = Depends(require_roles("Staff", "Admin"))):
    alert = db.get(Alert, alert_id)
    if not alert:
        raise HTTPException(404, "Alert not found.")
    alert.status = body.status
    alert.assigned_to = body.assigned_to or (user.display_name if body.status == "assigned" else alert.assigned_to)
    alert.action_notes = body.action_notes
    db.commit()
    result = alert_data(alert)
    await manager.broadcast({"type": "alert", "alert": alert_data(alert, include_internal=False)})
    return result


@app.get("/api/incidents")
def get_incidents(db: Session = Depends(get_db), user: User = Depends(require_roles("Staff", "Admin"))):
    items = db.scalars(select(Incident).order_by(desc(Incident.created_at)).limit(200)).all()
    return [incident_data(item) for item in items]


@app.get("/api/duties")
def get_duties(db: Session = Depends(get_db), user: User = Depends(require_roles("Staff", "Admin"))):
    query = select(DutyAssignment).options(joinedload(DutyAssignment.user)).order_by(DutyAssignment.service_date.desc())
    if user.role != "Admin":
        query = query.where(DutyAssignment.user_id == user.id)
    items = db.scalars(query.limit(200)).all()
    return [{"id": item.id, "username": item.user.username, "display_name": item.user.display_name,
             "train_number": item.train_number, "service_date": item.service_date,
             "shift_start": item.shift_start, "shift_end": item.shift_end, "post": item.post}
            for item in items]


@app.post("/api/duties")
def create_duty(body: DutyCreate, db: Session = Depends(get_db),
                user: User = Depends(require_roles("Admin"))):
    assigned = db.scalar(select(User).where(User.username == body.username, User.role == "Staff"))
    if not assigned:
        raise HTTPException(404, "Staff user not found.")
    if not db.scalar(select(Train).where(Train.number == body.train_number)):
        raise HTTPException(404, "Train not found.")
    try:
        date.fromisoformat(body.service_date)
    except ValueError as exc:
        raise HTTPException(422, "Service date must be a valid calendar date.") from exc
    item = DutyAssignment(user_id=assigned.id, train_number=body.train_number,
                          service_date=body.service_date, shift_start=body.shift_start,
                          shift_end=body.shift_end, post=body.post)
    db.add(item)
    db.commit()
    return {"created": True, "id": item.id}


@app.patch("/api/trains/{train_number}/stops/{sequence}/flow")
def update_stop_flow(train_number: str, sequence: int, body: StopFlowUpdate,
                     db: Session = Depends(get_db), user: User = Depends(require_roles("Admin"))):
    stop = db.scalar(select(TrainStop).join(Train).where(Train.number == train_number,
                                                        TrainStop.sequence == sequence))
    if not stop:
        raise HTTPException(404, "Train stop not found.")
    stop.boarding = body.boarding
    stop.deboarding = body.deboarding
    db.commit()
    return {"updated": True}


@app.post("/api/incidents")
def create_incident(body: IncidentCreate, db: Session = Depends(get_db),
                    user: User = Depends(require_roles("Staff", "Admin"))):
    if not db.scalar(select(Train).where(Train.number == body.train_number)):
        raise HTTPException(404, "Train not found.")
    item = Incident(train_number=body.train_number, coach_code=body.coach_code, category=body.category,
                    description=body.description, reported_by=user.display_name)
    db.add(item)
    db.commit()
    db.refresh(item)
    return incident_data(item)


@app.patch("/api/incidents/{incident_id}")
def update_incident(incident_id: int, body: IncidentUpdate, db: Session = Depends(get_db),
                    user: User = Depends(require_roles("Staff", "Admin"))):
    item = db.get(Incident, incident_id)
    if not item:
        raise HTTPException(404, "Incident not found.")
    item.status = body.status
    item.action_notes = body.action_notes
    db.commit()
    return incident_data(item)


@app.post("/api/feedback")
def submit_feedback(body: FeedbackCreate, db: Session = Depends(get_db),
                    user: User = Depends(require_roles("Passenger", "Staff", "Admin"))):
    if not db.scalar(select(Coach).join(Train).where(Train.number == body.train_number,
                                                    Coach.code == body.coach_code)):
        raise HTTPException(404, "Coach not found.")
    item = Feedback(train_number=body.train_number, coach_code=body.coach_code, rating=body.rating,
                    comment=body.comment, submitted_by=user.username)
    db.add(item)
    db.commit()
    return {"submitted": True, "id": item.id}


@app.get("/api/route")
def route_data(train_number: str = "12345", db: Session = Depends(get_db),
               user: User = Depends(current_user)):
    train = db.execute(select(Train).where(Train.number == train_number)
                       .options(joinedload(Train.stops).joinedload(TrainStop.station),
                                joinedload(Train.coaches))).unique().scalar_one_or_none()
    if not train:
        raise HTTPException(404, "Train not found.")
    payload = train_payload(db, train)
    return {"train_number": train.number, "stops": payload["stops"]}


def proportional_split(amount: int, weights: list[int]) -> list[int]:
    if not weights:
        return []
    effective_weights = weights if sum(weights) else [1] * len(weights)
    weight_sum = sum(effective_weights)
    exact = [amount * weight / weight_sum for weight in effective_weights]
    allocated = [int(value) for value in exact]
    remainder = amount - sum(allocated)
    order = sorted(range(len(weights)), key=lambda index: exact[index] - allocated[index], reverse=True)
    for index in order[:remainder]:
        allocated[index] += 1
    return allocated


@app.get("/api/scenarios/{train_number}")
def simulate_station_surge(
    train_number: str,
    scenario: Literal["normal", "weekend", "festival", "connecting_delay"] = Query(default="normal"),
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("Staff", "Admin")),
):
    train = db.execute(select(Train).where(Train.number == train_number)
                       .options(joinedload(Train.coaches),
                                joinedload(Train.stops).joinedload(TrainStop.station))).unique().scalar_one_or_none()
    if not train:
        raise HTTPException(404, "Train not found.")
    settings = {
        "normal": ("Normal", 1.0, 0, 0),
        "weekend": ("Weekend Rush +25%", 1.25, 0, 0),
        "festival": ("Festival Surge +50%", 1.5, 0, 0),
        "connecting_delay": ("Connecting Train Delay", 1.1, 10, 0.35),
    }
    label, boarding_factor, added_halt, transfer_factor = settings[scenario]
    coaches = sorted(train.coaches, key=lambda item: item.id)
    counts = [coach.occupancy for coach in coaches]
    capacities = [coach.capacity for coach in coaches]
    coach_codes = [coach.code for coach in coaches]
    ordered_stops = sorted(train.stops, key=lambda item: item.sequence)
    upcoming = [stop for stop in ordered_stops[1:-1]][:4]
    station_results = []

    for index, stop in enumerate(upcoming):
        baseline_boarding = stop.boarding
        boarding = round(baseline_boarding * boarding_factor)
        if scenario == "connecting_delay" and index == 0:
            boarding += max(8, round(baseline_boarding * transfer_factor))
        deboarding = min(sum(counts), stop.deboarding)
        exits = proportional_split(deboarding, counts)
        counts = [max(0, count - exit_count) for count, exit_count in zip(counts, exits)]
        additions = proportional_split(boarding, counts)
        counts = [count + added for count, added in zip(counts, additions)]
        train_pct = round(sum(counts) / max(sum(capacities), 1) * 100, 1)
        risk = [
            {"code": code, "projected_count": count, "capacity": capacity,
             "occupancy_pct": round(count / max(capacity, 1) * 100, 1)}
            for code, count, capacity in zip(coach_codes, counts, capacities)
            if count / max(capacity, 1) * 100 > 75
        ]
        station_results.append({
            "station": stop.station.name,
            "arrival": stop.arrival,
            "halt_minutes": halt_duration(stop.arrival, stop.departure),
            "scenario_halt_minutes": halt_duration(stop.arrival, stop.departure) + added_halt,
            "baseline_boarding": baseline_boarding,
            "scenario_boarding": boarding,
            "deboarding": deboarding,
            "projected_train_occupancy": sum(counts),
            "projected_train_occupancy_pct": train_pct,
            "coaches_at_risk": risk,
        })

    coach_results = [
        {"code": code, "current_count": coach.occupancy, "capacity": coach.capacity,
         "projected_count": count, "projected_pct": round(count / max(coach.capacity, 1) * 100, 1),
         "at_risk": count / max(coach.capacity, 1) * 100 > 75}
        for code, coach, count in zip(coach_codes, coaches, counts)
    ]
    least_loaded = min(coach_results, key=lambda item: item["projected_pct"], default=None)
    risk_codes = sorted({item["code"] for station in station_results
                         for item in station["coaches_at_risk"]})
    recommendations = []
    if risk_codes and least_loaded:
        recommendations.append(
            f"Redirect boarding from {', '.join(risk_codes)} toward {least_loaded['code']} "
            f"({least_loaded['projected_pct']}% projected load)."
        )
    if scenario == "connecting_delay":
        recommendations.append(
            f"Coordinate with the connecting service and prepare a {added_halt}-minute extended-halt announcement."
        )
    elif scenario in ("weekend", "festival"):
        recommendations.append("Use platform announcements to spread queues across the full coach order.")
    if not recommendations:
        recommendations.append("No coach crosses the 75% watch threshold in this scenario; keep live monitoring active.")
    return {
        "train_number": train.number,
        "scenario": scenario,
        "label": label,
        "boarding_factor": boarding_factor,
        "service_position_note": "Projection follows scheduled intermediate stops from the route origin; no GPS position is available.",
        "stations": station_results,
        "coaches": coach_results,
        "recommendations": recommendations,
    }


@app.get("/api/analytics")
def analytics(db: Session = Depends(get_db), user: User = Depends(require_roles("Staff", "Admin"))):
    trains = db.scalars(select(Train).options(joinedload(Train.coaches))).unique().all()
    snapshots = db.scalars(select(Snapshot).order_by(desc(Snapshot.captured_at)).limit(300)).all()
    by_coach = {}
    by_hour = {}
    by_day_type = {"Weekday": [], "Weekend": []}
    for snap in reversed(snapshots):
        by_coach.setdefault(snap.coach_code, []).append(snap)
        at = snap.captured_at.replace(tzinfo=timezone.utc) if snap.captured_at.tzinfo is None else snap.captured_at
        by_hour.setdefault(at.hour, []).append(snap.occupancy_pct)
        by_day_type["Weekend" if at.weekday() >= 5 else "Weekday"].append(snap.occupancy_pct)
    backtest = historical_predictions("12345", None, 15, db, user)
    return {
        "trains": [train_payload(db, train) for train in trains],
        "sample_count": len(snapshots),
        "prediction_accuracy": backtest["accuracy_pct"],
        "prediction_accuracy_note": "Retrospective +15 minute trend backtest against recorded actual samples.",
        "coach_trends": [
            {"coach_code": code, "samples": len(rows),
             "average_occupancy_pct": round(sum(item.occupancy_pct for item in rows) / len(rows), 1),
             "latest_count": rows[-1].count, "latest_at": rows[-1].captured_at.isoformat()}
            for code, rows in by_coach.items()
        ],
        "hourly_counts": [
            {"hour": hour, "samples": len(values),
             "average_occupancy_pct": round(sum(values) / len(values), 1)}
            for hour, values in sorted(by_hour.items())
        ],
        "weekday_weekend": {
            key: {"samples": len(values),
                  "average_occupancy_pct": round(sum(values) / len(values), 1) if values else None}
            for key, values in by_day_type.items()
        },
        "route_comparison": [
            {"train_number": train.number, "route": f"{train.origin} to {train.destination}",
             "occupancy_pct": round(sum(c.occupancy for c in train.coaches) /
                                    max(sum(c.capacity for c in train.coaches), 1) * 100, 1)}
            for train in trains
        ],
    }


@app.get("/api/cameras")
def get_cameras(db: Session = Depends(get_db), user: User = Depends(require_roles("Staff", "Admin"))):
    cameras = db.scalars(select(Camera).order_by(Camera.id)).all()
    return [{"id": camera.id, "name": camera.name, "train_number": camera.train_number,
             "coach_code": camera.coach_code, "source_type": camera.source_type,
             "source_url": camera.source_url if user.role == "Admin" else "",
             "roi": camera.roi, "enabled": camera.enabled,
             "last_seen": camera.last_seen.isoformat() if camera.last_seen else None}
            for camera in cameras]


@app.get("/api/camera-config/{train_number}/{coach_code}")
def camera_config(train_number: str, coach_code: str, x_camera_key: str | None = Header(default=None),
                  db: Session = Depends(get_db)):
    expected = os.getenv("TRINETRA_CAMERA_KEY", "local-camera-key")
    if not x_camera_key or not hmac.compare_digest(x_camera_key, expected):
        raise HTTPException(401, "Invalid camera key.")
    camera = db.scalar(select(Camera).where(Camera.train_number == train_number, Camera.coach_code == coach_code))
    coach = db.scalar(select(Coach).join(Train).where(Train.number == train_number, Coach.code == coach_code))
    if not camera or not coach:
        raise HTTPException(404, "Camera or coach not found.")
    return {"enabled": camera.enabled, "source_type": camera.source_type, "source_url": camera.source_url,
            "roi": camera.roi, "capacity": coach.capacity}


@app.patch("/api/cameras/{camera_id}")
def update_camera(camera_id: int, body: CameraUpdate, db: Session = Depends(get_db),
                  user: User = Depends(require_roles("Admin"))):
    camera = db.get(Camera, camera_id)
    if not camera:
        raise HTTPException(404, "Camera not found.")
    changes = body.model_dump(exclude_unset=True)
    for key, label in (("roi", "ROI"),):
        if key not in changes or changes[key] is None:
            continue
        points = changes[key]
        if len(points) < 3 or any(len(point) != 2 or any(not math.isfinite(value) or value < 0 or value > 1 for value in point)
                                  for point in points):
            raise HTTPException(422, f"{label} must have at least three normalized x/y points between 0 and 1.")
    for key, value in changes.items():
        setattr(camera, key, value)
    db.commit()
    return {"updated": True}


@app.get("/api/cameras/{camera_id}/frame")
def get_camera_frame(camera_id: int, db: Session = Depends(get_db),
                     user: User = Depends(require_roles("Staff", "Admin"))):
    camera = db.get(Camera, camera_id)
    if not camera:
        raise HTTPException(404, "Camera not found.")
    frame = latest_frames.get(f"{camera.train_number}:{camera.coach_code}")
    return {"frame_jpeg": frame, "last_seen": camera.last_seen.isoformat() if camera.last_seen else None}


def analyze_browser_frame(frame_jpeg: str, roi: list[list[float]] | None):
    frame_bytes = base64.b64decode(frame_jpeg, validate=True)
    if not frame_bytes or len(frame_bytes) > 2_000_000:
        raise ValueError("Frame must be no larger than 2 MB.")
    frame = cv2.imdecode(np.frombuffer(frame_bytes, dtype=np.uint8), cv2.IMREAD_COLOR)
    if frame is None:
        raise ValueError("The uploaded frame is not a readable image.")
    if frame.shape[1] > 1920 or frame.shape[0] > 1080:
        raise ValueError("Frame dimensions must not exceed 1920 by 1080.")

    polygon = np.array([
        [round(float(x) * frame.shape[1]), round(float(y) * frame.shape[0])]
        for x, y in (roi or [[0, 0], [1, 0], [1, 1], [0, 1]])
    ], dtype=np.int32)
    detector = cv2.HOGDescriptor()
    detector.setSVMDetector(cv2.HOGDescriptor_getDefaultPeopleDetector())
    boxes, weights = detector.detectMultiScale(frame, winStride=(8, 8), padding=(8, 8), scale=1.05)
    accepted = []
    for box, weight in zip(boxes, weights):
        x, y, width, height = (int(value) for value in box)
        if cv2.pointPolygonTest(polygon, (x + width // 2, y + height // 2), False) >= 0:
            accepted.append(float(weight))
            cv2.rectangle(frame, (x, y), (x + width, y + height), (32, 206, 166), 2)
    cv2.polylines(frame, [polygon], True, (32, 206, 166), 2)
    cv2.putText(frame, f"LIVE  People: {len(accepted)}", (12, 28),
                cv2.FONT_HERSHEY_SIMPLEX, 0.7, (32, 206, 166), 2)
    ok, encoded = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 68])
    if not ok:
        raise ValueError("Could not encode the annotated camera frame.")
    confidence = min(0.9, max(0.2, sum(accepted) / len(accepted) / 2)) if accepted else 0.45
    return len(accepted), confidence, base64.b64encode(encoded).decode("ascii")


@app.post("/api/cameras/{camera_id}/capture")
async def capture_browser_camera(camera_id: int, body: BrowserCaptureRequest,
                                 db: Session = Depends(get_db),
                                 user: User = Depends(require_roles("Staff", "Admin"))):
    camera = db.get(Camera, camera_id)
    if not camera:
        raise HTTPException(404, "Camera not found.")
    if not camera.enabled:
        raise HTTPException(409, "This camera is disabled in Camera Management.")
    try:
        count, confidence, annotated_frame = await asyncio.to_thread(
            analyze_browser_frame, body.frame_jpeg, camera.roi
        )
    except (ValueError, cv2.error) as exc:
        raise HTTPException(422, f"Invalid camera frame: {exc}") from exc

    telemetry = TelemetryRequest(
        train_number=camera.train_number,
        camera_id=camera.name,
        coach_code=camera.coach_code,
        count=count,
        confidence=confidence,
        source="live",
        frame_jpeg=annotated_frame,
    )
    camera.source_type = "webcam"
    camera_key = os.getenv("TRINETRA_CAMERA_KEY", "local-camera-key")
    return await ingest(telemetry, x_camera_key=camera_key, db=db, x_camera_session=None)


@app.get("/api/feedback")
def get_feedback(db: Session = Depends(get_db), user: User = Depends(require_roles("Admin"))):
    items = db.scalars(select(Feedback).order_by(desc(Feedback.created_at)).limit(500)).all()
    return [{"id": item.id, "train_number": item.train_number, "coach_code": item.coach_code,
             "rating": item.rating, "comment": item.comment, "submitted_by": item.submitted_by,
             "created_at": item.created_at.isoformat()} for item in items]


@app.get("/api/users")
def get_users(db: Session = Depends(get_db), user: User = Depends(require_roles("Admin"))):
    return [{"id": item.id, "username": item.username, "display_name": item.display_name,
             "role": item.role, "active": item.active, "assigned_train": item.assigned_train,
             "assigned_station": item.assigned_station}
            for item in db.scalars(select(User).order_by(User.id)).all()]


@app.post("/api/users")
def create_user(body: UserCreate, db: Session = Depends(get_db),
                user: User = Depends(require_roles("Admin"))):
    username = body.username.strip().lower()
    display_name = body.display_name.strip()
    if len(username) < 3 or not display_name:
        raise HTTPException(422, "Username and display name are required.")
    if db.scalar(select(User).where(func.lower(func.trim(User.username)) == username)):
        raise HTTPException(409, "Username already exists.")
    assigned_train = (body.assigned_train or "").strip() or None
    assigned_station = (body.assigned_station or "").strip() or None
    if body.role != "Staff":
        assigned_train = assigned_station = None
    if assigned_train and not db.scalar(select(Train.id).where(Train.number == assigned_train)):
        raise HTTPException(404, "Assigned train not found.")
    item = User(username=username, display_name=display_name, role=body.role,
                password_hash=hash_password(body.password), active=True,
                assigned_train=assigned_train, assigned_station=assigned_station)
    db.add(item)
    db.commit()
    return {"id": item.id, "username": item.username, "display_name": item.display_name,
            "role": item.role, "active": item.active, "assigned_train": item.assigned_train,
            "assigned_station": item.assigned_station}


@app.patch("/api/users/{user_id}")
async def update_user(user_id: int, body: UserUpdate, db: Session = Depends(get_db),
                      user: User = Depends(require_roles("Admin"))):
    item = db.get(User, user_id)
    if not item:
        raise HTTPException(404, "User not found.")
    if item.role == "Admin":
        raise HTTPException(409, "Administrator accounts cannot be changed here.")

    changes = body.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(422, "Provide at least one account field to update.")
    if item.id == user.id and changes.get("active") is False:
        raise HTTPException(409, "You cannot deactivate your own account.")
    if "username" in changes:
        username = (changes["username"] or "").strip().lower()
        if len(username) < 3:
            raise HTTPException(422, "Username must contain at least three characters.")
        duplicate = db.scalar(select(User.id).where(
            func.lower(func.trim(User.username)) == username, User.id != item.id
        ))
        if duplicate:
            raise HTTPException(409, "Username already exists.")
        item.username = username
    if "display_name" in changes:
        display_name = (changes["display_name"] or "").strip()
        if not display_name:
            raise HTTPException(422, "Display name is required.")
        item.display_name = display_name
    if changes.get("password"):
        item.password_hash = hash_password(changes["password"])
    role = changes.get("role", item.role)
    if role not in ("Passenger", "Staff"):
        raise HTTPException(422, "Accounts can only be assigned Passenger or Staff roles.")
    item.role = role
    if role == "Staff":
        if "assigned_train" in changes:
            item.assigned_train = (changes["assigned_train"] or "").strip() or None
        if "assigned_station" in changes:
            item.assigned_station = (changes["assigned_station"] or "").strip() or None
        if item.assigned_train and not db.scalar(
            select(Train.id).where(Train.number == item.assigned_train)
        ):
            raise HTTPException(404, "Assigned train not found.")
    else:
        item.assigned_train = None
        item.assigned_station = None
    if "active" in changes:
        if changes["active"] is None:
            raise HTTPException(422, "Account status must be active or inactive.")
        item.active = changes["active"]
    db.commit()
    if not item.active:
        await manager.disconnect_user(item.id)
    return {"id": item.id, "username": item.username, "display_name": item.display_name,
            "role": item.role, "active": item.active, "assigned_train": item.assigned_train,
            "assigned_station": item.assigned_station}


@app.post("/api/notes")
def add_note(body: NoteCreate, db: Session = Depends(get_db),
             user: User = Depends(require_roles("Staff", "Admin"))):
    db.add(ControlNote(train_number=body.train_number, note=body.note, author=user.display_name))
    db.commit()
    return {"saved": True}


@app.get("/api/notes")
def get_notes(train_number: str = "12345", db: Session = Depends(get_db),
              user: User = Depends(require_roles("Staff", "Admin"))):
    notes = db.scalars(select(ControlNote).where(ControlNote.train_number == train_number)
                       .order_by(desc(ControlNote.created_at)).limit(100)).all()
    return [{"id": item.id, "note": item.note, "author": item.author,
             "created_at": item.created_at.isoformat()} for item in notes]


@app.patch("/api/coaches/{train_number}/{coach_code}")
def update_capacity(train_number: str, coach_code: str, body: CapacityUpdate,
                    db: Session = Depends(get_db), user: User = Depends(require_roles("Admin"))):
    coach = db.scalar(select(Coach).join(Train).where(Train.number == train_number, Coach.code == coach_code))
    if not coach:
        raise HTTPException(404, "Coach not found.")
    coach.capacity = body.capacity
    coach.status = crowd_status(coach.occupancy, body.capacity)
    db.commit()
    return coach_payload(db, coach)


@app.get("/api/export.csv")
def export_csv(train_number: str = "12345", db: Session = Depends(get_db),
               user: User = Depends(require_roles("Admin", "Staff"))):
    rows = list(reversed(snapshots_for(db, train_number, limit=1000)))
    stream = io.StringIO()
    writer = csv.writer(stream)
    writer.writerow(["train_number", "coach_code", "captured_at", "count", "capacity",
                     "occupancy_pct", "confidence", "source"])
    for item in rows:
        writer.writerow([item.train_number, item.coach_code, item.captured_at.isoformat(), item.count,
                         item.capacity, item.occupancy_pct, item.confidence, item.source])
    return StreamingResponse(iter([stream.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": f'attachment; filename="trinetra-{train_number}-history.csv"'})


@app.websocket("/ws/live")
async def websocket_live(socket: WebSocket):
    token = socket.query_params.get("token", "")
    user_id = read_token(token)
    db = SessionLocal()
    try:
        user = db.get(User, user_id) if user_id else None
        if user and not user.active:
            user = None
    finally:
        db.close()
    if not user:
        await socket.close(code=1008, reason="Sign in to receive live updates.")
        return
    await manager.connect(socket, user.id)
    try:
        while True:
            await socket.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(socket)


@app.get("/")
def root():
    return FileResponse(os.path.join(FRONTEND_DIR, "index.html"))


@app.get("/camera-node")
def camera_node_page():
    return FileResponse(os.path.join(FRONTEND_DIR, "index.html"))


if os.path.isdir(FRONTEND_DIR):
    app.mount("/", StaticFiles(directory=FRONTEND_DIR), name="frontend")
