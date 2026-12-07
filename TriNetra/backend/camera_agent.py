import argparse
import base64
import json
import math
import os
import random
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone

import cv2
import numpy as np


def parse_args():
    parser = argparse.ArgumentParser(description="Capture one coach camera and send TriNetra telemetry.")
    parser.add_argument("--api", default="http://127.0.0.1:8000", help="TriNetra server base URL")
    parser.add_argument("--train", default="12345", help="Train number")
    parser.add_argument("--coach", default="S1", help="Coach code")
    parser.add_argument("--source", default="config", help="config, webcam index (0), video path or RTSP/HTTP URL")
    parser.add_argument("--simulated", action="store_true", help="Send a synthetic coach stream without a camera")
    parser.add_argument("--interval", type=float, default=1.0, help="Seconds between telemetry updates")
    parser.add_argument("--max-updates", type=int, default=0, help="Stop after this many posts (0 keeps running)")
    parser.add_argument("--model", default=os.getenv("TRINETRA_YOLO_MODEL", "yolov8n.pt"))
    parser.add_argument("--detector", choices=("auto", "yolo", "hog"), default="auto")
    parser.add_argument("--roi", help='Normalized polygon JSON, e.g. [[0,0],[1,0],[1,1],[0,1]]')
    parser.add_argument("--camera-key", default=os.getenv("TRINETRA_CAMERA_KEY", "local-camera-key"))
    parser.add_argument("--no-fallback", action="store_true", help="Stop instead of switching to simulated mode if capture fails")
    return parser.parse_args()


def request_json(url, payload=None, camera_key=None):
    data = json.dumps(payload).encode() if payload is not None else None
    headers = {"Content-Type": "application/json"}
    if camera_key:
        headers["X-Camera-Key"] = camera_key
    request = urllib.request.Request(url, data=data, headers=headers, method="POST" if data else "GET")
    with urllib.request.urlopen(request, timeout=8) as response:
        return json.loads(response.read().decode())


def camera_config(args):
    url = f"{args.api.rstrip('/')}/api/camera-config/{args.train}/{args.coach}"
    try:
        return request_json(url, camera_key=args.camera_key)
    except (urllib.error.URLError, TimeoutError, ValueError) as exc:
        print(f"Camera configuration unavailable ({exc}); using command-line/default settings.")
        return {}


def open_source(source):
    if source.isdigit():
        return cv2.VideoCapture(int(source))
    return cv2.VideoCapture(source)


def detector_for(mode, model_path):
    if mode != "hog":
        try:
            from ultralytics import YOLO

            model = YOLO(model_path)
            print(f"Using YOLO + ByteTrack ({model_path}).")
            return "yolo", model
        except ImportError:
            if mode == "yolo":
                raise RuntimeError("The YOLO detector was requested, but ultralytics is not installed.")
        except Exception as exc:
            if mode == "yolo":
                raise RuntimeError(f"Unable to load YOLO model: {exc}") from exc
            print(f"YOLO unavailable ({exc}); using OpenCV HOG fallback.")
    hog = cv2.HOGDescriptor()
    hog.setSVMDetector(cv2.HOGDescriptor_getDefaultPeopleDetector())
    print("Using OpenCV HOG person detector fallback.")
    return "hog", hog


def normalized_roi(frame, points):
    height, width = frame.shape[:2]
    return np.array([[round(float(x) * width), round(float(y) * height)] for x, y in points], dtype=np.int32)


def inside_roi(box, polygon):
    x, y, width, height = box
    point = (int(x + width / 2), int(y + height / 2))
    return cv2.pointPolygonTest(polygon, point, False) >= 0


def detect(frame, mode, detector, polygon):
    boxes = []
    confidences = []
    if mode == "yolo":
        results = detector.track(frame, persist=True, classes=[0], tracker="bytetrack.yaml", verbose=False)
        if results and results[0].boxes is not None:
            for item in results[0].boxes:
                coordinates = item.xyxy[0].cpu().numpy()
                x1, y1, x2, y2 = (int(value) for value in coordinates)
                confidence = float(item.conf[0].cpu().numpy()) if item.conf is not None else 0.5
                boxes.append((x1, y1, x2 - x1, y2 - y1))
                confidences.append(confidence)
    else:
        found, weights = detector.detectMultiScale(frame, winStride=(8, 8), padding=(8, 8), scale=1.05)
        for box, weight in zip(found, weights):
            boxes.append(tuple(int(value) for value in box))
            confidences.append(min(0.9, max(0.2, float(weight) / 2)))
    accepted = [(box, conf) for box, conf in zip(boxes, confidences) if inside_roi(box, polygon)]
    return accepted


def draw_preview(frame, people, polygon, simulated=False):
    overlay = frame.copy()
    cv2.polylines(overlay, [polygon], True, (32, 206, 166), 2)
    for (x, y, width, height), confidence in people:
        cv2.rectangle(overlay, (x, y), (x + width, y + height), (32, 206, 166), 2)
        cv2.putText(overlay, f"Person {confidence:.2f}", (x, max(y - 7, 16)),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.45, (32, 206, 166), 1)
    label = f"{'SIMULATED' if simulated else 'LIVE'}  People: {len(people)}"
    cv2.rectangle(overlay, (8, 8), (250, 40), (15, 35, 54), -1)
    cv2.putText(overlay, label, (16, 29), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 2)
    scale = min(1.0, 800 / max(overlay.shape[:2]))
    if scale < 1:
        overlay = cv2.resize(overlay, (int(overlay.shape[1] * scale), int(overlay.shape[0] * scale)))
    ok, encoded = cv2.imencode(".jpg", overlay, [cv2.IMWRITE_JPEG_QUALITY, 72])
    return base64.b64encode(encoded).decode() if ok else None


def simulated_frame(count):
    frame = np.full((480, 800, 3), (37, 49, 61), dtype=np.uint8)
    people = []
    columns = max(1, math.ceil(math.sqrt(count)))
    for index in range(min(count, 80)):
        col, row = index % columns, index // columns
        x = 35 + col * 68 + random.randint(-5, 5)
        y = 90 + row * 50
        people.append(((x, y, 22, 38), 0.99))
    return frame, people


def send(args, count, confidence, source, frame_jpeg):
    data = {
        "train_number": args.train,
        "coach_code": args.coach,
        "camera_id": f"{args.train}:{args.coach}",
        "count": count,
        "confidence": round(confidence, 3),
        "source": source,
        "captured_at": datetime.now(timezone.utc).isoformat(),
        "frame_jpeg": frame_jpeg,
    }
    return request_json(f"{args.api.rstrip('/')}/api/telemetry/ingest", data, args.camera_key)


def run():
    args = parse_args()
    config = camera_config(args)
    if not config.get("enabled", True):
        raise SystemExit(f"Camera for {args.coach} is disabled in TriNetra Camera Management.")
    points = json.loads(args.roi) if args.roi else config.get("roi") or [[0, 0], [1, 0], [1, 1], [0, 1]]
    if len(points) < 3 or any(len(point) != 2 or any(float(value) < 0 or float(value) > 1 for value in point) for point in points):
        raise SystemExit("ROI must contain at least three normalized x/y points between zero and one.")
    source = args.source
    if source == "config":
        source = config.get("source_url") or ("0" if config.get("source_type") == "webcam" else "simulated")
        if config.get("source_type") == "simulated":
            args.simulated = True
    if args.simulated:
        source = "simulated"
    capture = None if source == "simulated" else open_source(source)
    if capture is not None and not capture.isOpened():
        capture.release()
        if args.no_fallback:
            raise SystemExit(f"Unable to open video source: {source}")
        print(f"Unable to open {source}; switching to simulated coach stream. Use --no-fallback to stop instead.")
        source = "simulated"
        capture = None
    detector_mode, detector = detector_for(args.detector, args.model) if capture else ("simulated", None)
    print(f"Publishing {args.train}/{args.coach} to {args.api} every {args.interval:g}s. Press Ctrl+C to stop.")
    index = 0
    try:
        while args.max_updates <= 0 or index < args.max_updates:
            started = time.monotonic()
            if source == "simulated":
                count = max(0, min(90, round(34 + 14 * math.sin(index / 18) + random.uniform(-4, 4))))
                frame, people = simulated_frame(count)
                polygon = normalized_roi(frame, points)
                confidence = 0.82
                source_kind = "simulated"
            else:
                ok, frame = capture.read()
                if not ok:
                    if args.no_fallback:
                        raise RuntimeError("Video source stopped or returned an unreadable frame.")
                    print("Video source ended; continuing with simulated telemetry.")
                    capture.release()
                    source = "simulated"
                    continue
                polygon = normalized_roi(frame, points)
                found = detect(frame, detector_mode, detector, polygon)
                people = found
                count = len(found)
                confidence = sum(item[1] for item in found) / len(found) if found else 0.75
                source_kind = "live"
            frame_jpeg = draw_preview(frame, people, polygon, source_kind == "simulated")
            result = send(args, count, confidence, source_kind, frame_jpeg)
            coach = result.get("coach", {})
            print(f"{datetime.now().strftime('%H:%M:%S')} {args.coach}: {count}/{coach.get('capacity', '?')} "
                  f"({coach.get('status', 'sent')}) · {source_kind}")
            index += 1
            if args.max_updates > 0 and index >= args.max_updates:
                break
            time.sleep(max(0, args.interval - (time.monotonic() - started)))
    except KeyboardInterrupt:
        print("\nCamera producer stopped.")
    finally:
        if capture:
            capture.release()


if __name__ == "__main__":
    run()
