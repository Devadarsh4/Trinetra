import bisect
import logging
from datetime import datetime, timedelta, timezone
from statistics import mean

from sqlalchemy import desc, select
from sqlalchemy.orm import Session, joinedload

from models import Alert, Coach, Snapshot, Train, TrainStop

logger = logging.getLogger(__name__)
_forecast_models = {}


def crowd_status(count: int, capacity: int) -> str:
    percent = count / max(capacity, 1) * 100
    if percent <= 50:
        return "Low"
    if percent <= 75:
        return "Moderate"
    if percent <= 100:
        return "High"
    return "Overcrowded"


def _xgboost_forecast(db: Session, coach: Coach, minutes: int, current_rate: float):
    try:
        from xgboost import XGBRegressor
    except ImportError:
        return None
    rows = db.scalars(
        select(Snapshot)
        .where(Snapshot.train_number == coach.train.number, Snapshot.coach_code == coach.code)
        .order_by(desc(Snapshot.captured_at))
        .limit(2500)
    ).all()
    rows = list(reversed(rows))
    if not rows:
        return None
    cache_key = (coach.train.number, coach.code, minutes)
    cached = _forecast_models.get(cache_key)
    times = [row.captured_at.replace(tzinfo=timezone.utc).timestamp()
             if row.captured_at.tzinfo is None else row.captured_at.timestamp() for row in rows]
    current_time = datetime.now(timezone.utc)
    minute = current_time.hour * 60 + current_time.minute
    current_features = [coach.occupancy, coach.occupancy / max(coach.capacity, 1) * 100,
                        current_rate, minute, coach.confidence]
    if cached and rows[-1].id - cached[0] < 100:
        return max(0, round(float(cached[1].predict([current_features])[0])))

    target_seconds = minutes * 60
    features, targets = [], []
    for index, row in enumerate(rows):
        future_index = bisect.bisect_left(times, times[index] + target_seconds)
        if future_index >= len(rows):
            continue
        delta = times[future_index] - times[index]
        if delta < target_seconds * 0.5 or delta > target_seconds * 1.5:
            continue
        prior_index = max(0, index - 5)
        elapsed = max((times[index] - times[prior_index]) / 60, 0.5)
        trend = (row.count - rows[prior_index].count) / elapsed
        minute = datetime.fromtimestamp(times[index], timezone.utc).hour * 60 + datetime.fromtimestamp(times[index], timezone.utc).minute
        features.append([row.count, row.occupancy_pct, trend, minute, row.confidence])
        targets.append(rows[future_index].count)
    if len(features) < 8:
        return None

    try:
        model = XGBRegressor(n_estimators=60, max_depth=3, learning_rate=0.06,
                             objective="reg:squarederror", n_jobs=1, verbosity=0)
        model.fit(features, targets)
        _forecast_models[cache_key] = (rows[-1].id, model)
        return max(0, round(float(model.predict([current_features])[0])))
    except (ValueError, RuntimeError) as exc:
        logger.warning("XGBoost training failed for %s/%s (+%sm): %s; using statistical forecast",
                       coach.train.number, coach.code, minutes, exc)
        return None


def get_predictions(db: Session, coach: Coach) -> dict:
    recent = db.scalars(
        select(Snapshot)
        .where(Snapshot.train_number == coach.train.number, Snapshot.coach_code == coach.code)
        .order_by(desc(Snapshot.captured_at))
        .limit(12)
    ).all()
    samples = list(reversed(recent))
    now = datetime.now(timezone.utc)
    latest = coach.updated_at
    if not samples or not latest:
        return {
            horizon: {
                "count": coach.occupancy,
                "occupancy_pct": round(coach.occupancy / max(coach.capacity, 1) * 100, 1),
                "confidence": 0.2,
                "fresh_at": None,
                "risk_score": min(100, round(coach.occupancy / max(coach.capacity, 1) * 100)),
                "anomaly": False,
                "reason": "No recent camera samples; showing the last saved count.",
            }
            for horizon in (15, 30, 60)
        }

    trend_samples = [samples[-1]]
    for previous in reversed(samples[:-1]):
        if (trend_samples[0].captured_at - previous.captured_at).total_seconds() > 5 * 60:
            break
        trend_samples.insert(0, previous)
    first, last = trend_samples[0], trend_samples[-1]
    last_at = last.captured_at if last.captured_at.tzinfo else last.captured_at.replace(tzinfo=timezone.utc)
    stale_seconds = max(0, (now - last_at).total_seconds())
    observed_minutes = max((last.captured_at - first.captured_at).total_seconds() / 60, 0)
    rate = 0 if observed_minutes < 1 else (
        (last.count - first.count) / observed_minutes * min(1, observed_minutes / 5)
    )
    if stale_seconds > 60:
        rate = 0
    noise = [abs(b.count - a.count) for a, b in zip(trend_samples, trend_samples[1:])]
    typical_step = mean(noise) if noise else 0
    anomaly = abs(last.count - first.count) >= max(12, typical_step * 4) and len(trend_samples) >= 3
    result = {}
    for minutes in (15, 30, 60):
        prediction = max(0, round(coach.occupancy + rate * minutes))
        model_prediction = _xgboost_forecast(db, coach, minutes, rate) if stale_seconds <= 60 else None
        if model_prediction is not None:
            prediction = model_prediction
        occupancy = prediction / max(coach.capacity, 1) * 100
        confidence = min(0.9, 0.32 + min(len(trend_samples), 10) * 0.02
                         + min(observed_minutes, 10) * 0.02 - minutes * 0.0015)
        if stale_seconds > 60:
            confidence *= max(0.05, 1 - (stale_seconds - 60) / 600)
        reason = "Recent counts are steady."
        if stale_seconds > 60:
            reason = "Camera telemetry is stale; forecast holds the last saved count."
        elif model_prediction is not None:
            reason = "Auto-trained XGBoost forecast using historical coach snapshots."
        elif anomaly:
            reason = "A sudden crowd change was detected in recent camera samples."
        elif rate > 0.15:
            reason = f"Boarding trend is adding about {rate:.1f} passengers per minute."
        elif rate < -0.15:
            reason = f"Deboarding trend is reducing the crowd by about {abs(rate):.1f} passengers per minute."
        result[minutes] = {
            "count": prediction,
            "occupancy_pct": round(occupancy, 1),
            "status": crowd_status(prediction, coach.capacity),
            "confidence": round(confidence, 2),
            "fresh_at": last_at.isoformat(),
            "risk_score": min(100, round(occupancy)),
            "anomaly": anomaly,
            "reason": reason,
        }
    return result


def coach_payload(db: Session, coach: Coach) -> dict:
    updated = coach.updated_at
    if updated and updated.tzinfo is None:
        updated = updated.replace(tzinfo=timezone.utc)
    age = max(0, int((datetime.now(timezone.utc) - updated).total_seconds())) if updated else None
    predictions = get_predictions(db, coach)
    occupancy_pct = round(coach.occupancy / max(coach.capacity, 1) * 100, 1)
    forecast_pct = predictions[30]["occupancy_pct"]
    surge_pct = max(0, forecast_pct - occupancy_pct)
    comfort_score = max(0, min(100, round(
        100 - occupancy_pct * 0.25 - forecast_pct * 0.25 - surge_pct * 0.1
    )))
    return {
        "code": coach.code,
        "capacity": coach.capacity,
        "count": coach.occupancy,
        "occupancy_pct": round(coach.occupancy / max(coach.capacity, 1) * 100, 1),
        "status": coach.status,
        "comfort_score": comfort_score,
        "confidence": coach.confidence,
        "source": coach.source,
        "updated_at": updated.isoformat() if updated else None,
        "age_seconds": age,
        "predictions": predictions,
    }


def halt_duration(arrival: str, departure: str) -> int:
    try:
        arrive_at = datetime.strptime(arrival, "%H:%M")
        depart_at = datetime.strptime(departure, "%H:%M")
    except (TypeError, ValueError):
        return 0
    if depart_at < arrive_at:
        depart_at += timedelta(days=1)
    return max(0, int((depart_at - arrive_at).total_seconds() // 60))


def train_payload(db: Session, train: Train) -> dict:
    coaches = [coach_payload(db, c) for c in sorted(train.coaches, key=lambda x: x.id)]
    total = sum(c["count"] for c in coaches)
    capacity = sum(c["capacity"] for c in coaches)
    updated = [c["age_seconds"] for c in coaches if c["age_seconds"] is not None]
    stops = sorted(train.stops, key=lambda stop: stop.sequence)
    route_occupancy = total
    route_stops = []
    for stop in stops:
        route_occupancy = max(0, route_occupancy + stop.boarding - stop.deboarding)
        route_stops.append({
            "station": stop.station.name,
            "city": stop.station.city,
            "sequence": stop.sequence,
            "arrival": stop.arrival,
            "departure": stop.departure,
            "halt_minutes": halt_duration(stop.arrival, stop.departure),
            "boarding": stop.boarding,
            "deboarding": stop.deboarding,
            "net_change": stop.boarding - stop.deboarding,
            "post_station_occupancy": route_occupancy,
        })
    return {
        "number": train.number,
        "name": train.name,
        "origin": train.origin,
        "destination": train.destination,
        "occupancy": total,
        "capacity": capacity,
        "occupancy_pct": round(total / max(capacity, 1) * 100, 1),
        "status": crowd_status(total, capacity),
        "age_seconds": min(updated) if updated else None,
        "coaches": coaches,
        "stops": route_stops,
    }


def update_alert(db: Session, train_number: str, coach: Coach, status: str):
    if status not in ("High", "Overcrowded"):
        return
    severity = "Critical" if status == "Overcrowded" else "High"
    active = db.scalar(
        select(Alert).where(
            Alert.train_number == train_number,
            Alert.coach_code == coach.code,
            Alert.status.in_(("open", "assigned")),
        )
    )
    message = f"{coach.code} is at {round(coach.occupancy / max(coach.capacity, 1) * 100)}% capacity ({coach.occupancy}/{coach.capacity})."
    if active:
        active.severity = severity
        active.message = message
    else:
        db.add(Alert(train_number=train_number, coach_code=coach.code, severity=severity,
                     title=f"{status} crowd in {coach.code}", message=message))


def snapshots_for(db: Session, train_number: str, coach_code: str | None = None, limit: int = 300):
    query = select(Snapshot).where(Snapshot.train_number == train_number)
    if coach_code:
        query = query.where(Snapshot.coach_code == coach_code)
    return db.scalars(query.order_by(desc(Snapshot.captured_at)).limit(min(max(limit, 1), 1000))).all()
