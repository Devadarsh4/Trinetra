import { mountRailScene, unmountRailScene } from "./scene.js?v=tri-2026-spatial-4";

const app = document.querySelector("#app");
function readStoredUser() {
  try{return JSON.parse(localStorage.getItem("tri-user")||"null");}
  catch{localStorage.removeItem("tri-user");localStorage.removeItem("tri-token");return null;}
}
const state = {
  token: localStorage.getItem("tri-token"),
  user: readStoredUser(),
  trains: [],
  alerts: [],
  notifications: [],
  watches: [],
  incidents: [],
  cameras: [],
  duties: [],
  feedback: [],
  users: [],
  notes: [],
  history: [],
  pastPredictions: null,
  historyFetchedAt: 0,
  viewDataFetchedAt: 0,
  page: "Home",
  journeyMode: "current",
  journeyDate: new Date().toISOString().slice(0,10),
  trainNumber: "12345",
  selectedCoach: "S1",
  socket: null,
  poller: null,
  cameraStream: null,
  cameraCaptureTimer: null,
  cameraCaptureBusy: false,
  cameraRequestId: 0,
  cameraStarting: false,
  livePulseCoach: "",
  livePulseTimer: null,
  cameraNodeInvite: null,
  cameraNodeToken: "",
  cameraNodeSession: null,
  cameraNodeCoach: "",
  cameraNodeStream: null,
  cameraNodeTimer: null,
  cameraNodeBusy: false,
  scenarioKey: "normal",
  scenario: null,
  scenarioTrainNumber: "",
  scenarioError: "",
  scenarioRefreshTimer: null,
  authMode: "signin",
};

const icons = {
  Home:"home","My Journey":"ticket","Live Crowd":"crowd","AI Prediction":"spark","Route Insights":"route",
  Notifications:"bell",Feedback:"heart",Profile:"user","My Dashboard":"dashboard","My Train":"train",
  "Coach Monitoring":"coach","Station Crowd":"station",Alerts:"alert","Passenger Flow":"flow",
  "Incident Reports":"report","Duty Schedule":"clock",History:"history",Overview:"dashboard",
  "Live Monitoring":"camera","Coach Occupancy":"coach","AI Crowd Prediction":"spark",
  "Route & Station Analytics":"route","Historical Analytics":"history","Alerts & Notifications":"bell",
  "Camera Management":"camera","Passenger Feedback":"heart","Train/Coach/Station Management":"manage",
  "Staff & User Management":"team","Settings & Reports":"download",
};
const iconPaths = {
  brand:'<path d="M3 12c2.4-4.2 5.4-6.3 9-6.3s6.6 2.1 9 6.3c-2.4 4.2-5.4 6.3-9 6.3S5.4 16.2 3 12Z"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="4.3" r="1.1"/><circle cx="5.4" cy="15.9" r="1.1"/><circle cx="18.6" cy="15.9" r="1.1"/><path d="M5.5 12h3l1.3-1.8 2 3.6 1.4-1.8h5.3"/>',
  home:'<path d="m3 10 9-7 9 7"/><path d="M5.5 9v11h13V9M9 20v-6h6v6"/>',
  ticket:'<path d="M4 5h16v4a3 3 0 0 0 0 6v4H4v-4a3 3 0 0 0 0-6V5Z"/><path d="M12 5v2m0 3v2m0 3v2m0 3v1"/>',
  crowd:'<circle cx="9" cy="8" r="3"/><path d="M3.5 20v-1.2a5.5 5.5 0 0 1 11 0V20"/><path d="M16 5.4a3 3 0 0 1 0 5.8m2.5 2a4.5 4.5 0 0 1 2 3.8V20"/>',
  spark:'<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/><path d="m19 15 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z"/>',
  route:'<path d="M5 4a2 2 0 1 0 0 .1M19 20a2 2 0 1 0 0 .1"/><path d="M5 6v4a4 4 0 0 0 4 4h6a4 4 0 0 1 4 4v1"/><circle cx="12" cy="10" r="1.4"/>',
  bell:'<path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/>',
  heart:'<path d="M20.8 8.8c0 5.1-8.8 10-8.8 10s-8.8-4.9-8.8-10a4.7 4.7 0 0 1 8.8-2.3 4.7 4.7 0 0 1 8.8 2.3Z"/>',
  user:'<circle cx="12" cy="8" r="3.5"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>',
  dashboard:'<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
  train:'<path d="M7 3h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Z"/><path d="M5 13h14M8 7h3m5 0h.1M7 22l3-3m7 3-3-3"/><circle cx="8" cy="16.5" r=".7"/><circle cx="16" cy="16.5" r=".7"/>',
  coach:'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M4 12h16M8 8.5h2m4 0h2M7 19l-2 2m12-2 2 2"/><circle cx="8" cy="16" r=".7"/><circle cx="16" cy="16" r=".7"/>',
  station:'<path d="M4 20h16M6 20V9l6-5 6 5v11"/><path d="M9 20v-6h6v6m-7-8h.1m7.8 0h.1"/>',
  alert:'<path d="m12 3 9 16H3l9-16Z"/><path d="M12 9v4m0 3h.01"/>',
  comfort:'<path d="M12 3v3m0 12v3M3 12h3m12 0h3"/><path d="M7.5 7.5 9.6 9.6m4.8 4.8 2.1 2.1m0-9-2.1 2.1m-4.8 4.8-2.1 2.1"/><circle cx="12" cy="12" r="4"/>',
  platform:'<path d="M3 20h18M5 20V8l7-5 7 5v12"/><path d="M8 11h8M9 20v-5h6v5"/>',
  bellCheck:'<path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h12"/><path d="m15 17 2 2 4-4M10 21h2"/>',
  flow:'<path d="M4 7h15m-4-4 4 4-4 4M20 17H5m4-4-4 4 4 4"/><circle cx="7" cy="7" r="2"/><circle cx="17" cy="17" r="2"/>',
  report:'<path d="M6 3h9l4 4v14H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M14 3v5h5m-9 4h5m-5 4h5"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  history:'<path d="M4 8V3m0 5h5"/><path d="M5.5 7A8.5 8.5 0 1 1 4 13"/><path d="M12 7v5l4 2"/>',
  camera:'<path d="M4 7h3l1.5-2h7L17 7h3v12H4V7Z"/><circle cx="12" cy="13" r="3.5"/><circle cx="18" cy="9.5" r=".7"/>',
  sensor:'<path d="M3 12c2.4-4.2 5.4-6.3 9-6.3s6.6 2.1 9 6.3c-2.4 4.2-5.4 6.3-9 6.3S5.4 16.2 3 12Z"/><circle cx="12" cy="12" r="2.3"/><path d="M5 12h3l1.4-2 2 4 1.5-2H19"/><circle cx="12" cy="4" r="1"/>',
  coachExecutive:'<path d="M4 17V8a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v9H4Z"/><path d="M6 9h12v5H6zM7 17v2m10-2v2"/><path d="m12 6 .5 1.1 1.2.2-.9.8.2 1.2-1-.6-1 .6.2-1.2-.9-.8 1.2-.2L12 6Z"/>',
  coachChair:'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M4 12h16M8 8.5h2m4 0h2M7 19l-2 2m12-2 2 2"/><path d="M8 13v3m8-3v3"/>',
  coachSleeper:'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M4 12h16M7 8h4v3H7zm6 0h4v3h-4zM7 15h4v2H7zm6 0h4v2h-4z"/>',
  coachAc:'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M4 12h16M8 8h3m4 0h1M7 19l-2 2m12-2 2 2"/><path d="M12 13v5m-2-4 4 3m0-3-4 3"/>',
  coachGeneral:'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M4 12h16"/><circle cx="8" cy="9" r="1.2"/><circle cx="12" cy="9" r="1.2"/><circle cx="16" cy="9" r="1.2"/><path d="M6.5 17v-2a1.5 1.5 0 0 1 3 0v2m1-1v-1a1.5 1.5 0 0 1 3 0v1m1 1v-2a1.5 1.5 0 0 1 3 0v2"/>',
  horizon15:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2m2-9v4m-2-2h4"/>',
  horizon30:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2M8 4l1.5 2"/>',
  horizon60:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2M16 5l1.5-1.5"/>',
  search:'<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/>',
  team:'<circle cx="9" cy="8" r="3"/><path d="M3 20v-1a6 6 0 0 1 12 0v1m2-13a3 3 0 0 1 0 5.8M18 15a4.5 4.5 0 0 1 3 4.2"/>',
  manage:'<path d="M4 5h16v14H4z"/><path d="M4 10h16M9 5v14m6-14v14"/>',
  download:'<path d="M12 3v12m-5-5 5 5 5-5"/><path d="M4 17v4h16v-4"/>',
  pin:'<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2"/>',
};
const navByRole = {
  Passenger:["Home","My Journey","Live Crowd","AI Prediction","Route Insights","Notifications","Feedback","Profile"],
  Staff:["My Dashboard","My Train","Coach Monitoring","Station Crowd","Alerts","Passenger Flow","Incident Reports","Duty Schedule","History"],
  Admin:["Overview","Live Monitoring","Coach Occupancy","AI Crowd Prediction","Route & Station Analytics","Historical Analytics","Alerts & Notifications","Camera Management","Passenger Feedback","Train/Coach/Station Management","Staff & User Management","Settings & Reports"],
};

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
}
function fmtAge(seconds) {
  if (seconds == null) return "Awaiting camera";
  if (seconds < 3) return "Updated just now";
  if (seconds < 60) return `Updated ${seconds}s ago`;
  return `Updated ${Math.floor(seconds / 60)}m ago`;
}
function pctClass(status) {
  return status === "Overcrowded" ? "high" : status === "High" ? "high" : status === "Moderate" ? "warn" : "";
}
function icon(name, size = 20) {
  return `<svg class="svg-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name]||iconPaths.spark}</svg>`;
}
function brandMark(extra = "") { return `<span class="brand-mark ${extra}">${icon("brand",24)}</span>`; }
function coachIcon(code,size=18) {
  const type=code==="EC1"?"coachExecutive":/^S[1-4]$/.test(code)?"coachSleeper"
    :code==="A1"||code==="B1"?"coachAc":code==="GN"?"coachGeneral":"coachChair";
  return icon(type,size);
}
function pill(text, extra = "") {
  const marker = ["Low","Estimated","Approximately correct"].includes(text) ? "crowd"
    : ["Moderate","Warning"].includes(text) ? "alert"
      : ["High","Overcrowded","Critical"].includes(text) ? "alert"
        : ["Live","Simulated","Enabled"].includes(text) ? "camera"
        : "";
  return `<span class="pill ${esc(text)} ${extra}">${marker?icon(marker,12):""}<span>${esc(text)}</span></span>`;
}
function button(text, action, attrs = "", cls = "button secondary small-btn") {
  return `<button type="button" class="${cls}" data-action="${action}" ${attrs}>${text}</button>`;
}
function selectOptions(items, value, label = (item) => item, val = (item) => item) {
  return items.map((item) => `<option value="${esc(val(item))}" ${String(val(item)) === String(value) ? "selected" : ""}>${esc(label(item))}</option>`).join("");
}
function selectedTrain() {
  if(state.user?.role==="Admin"&&state.trainNumber==="all")return null;
  return state.trains.find((train) => train.number === state.trainNumber)
    || (state.user?.role==="Admin"?null:state.trains[0]);
}
function coachByCode(code) {
  return selectedTrain()?.coaches.find((coach) => coach.code === code);
}
function stat(label, value, foot) {
  const iconName = /coach/i.test(label) ? "coach" : /crowded|alert/i.test(label) ? "alert"
    : /station|route|flow/i.test(label) ? "route" : /history|window|accuracy|method|sample/i.test(label) ? "history"
      : /forecast|horizon|prediction/i.test(label) ? "spark" : /current data/i.test(label) ? "camera" : "crowd";
  return `<div class="card metric-card"><span class="metric-icon">${icon(iconName,21)}</span><div class="metric-label">${label}</div><div class="metric-value">${value}</div><div class="metric-foot">${foot}</div></div>`;
}
function pageHead(title, description, right = "") {
  return `<div class="page-head"><div class="page-title"><span class="page-emblem">${icon("brand",19)}</span><div><h1>${esc(title)}</h1><p>${esc(description)}</p></div></div>${right}</div>`;
}
function coachStrip(train) {
  if(!train?.coaches?.length)return "";
  return `<div class="coach-strip" aria-label="Train coach occupancy strip">${train.coaches.map(coach=>{
    const active=state.selectedCoach===coach.code?" active":"";
    return `<button type="button" class="coach-strip-item ${esc(coach.status)}${active}" data-action="select-coach" data-coach="${esc(coach.code)}" aria-pressed="${state.selectedCoach===coach.code}" title="${esc(coach.code)} · ${coach.occupancy_pct}% occupied"><span class="strip-code">${coachIcon(coach.code,16)}${esc(coach.code)}</span><span class="strip-meter"><i style="width:${Math.min(100,coach.occupancy_pct)}%"></i></span><small>${coach.occupancy_pct}%</small></button>`;
  }).join("")}</div>`;
}
function coachCards(train, recommend = true) {
  if (!train?.coaches?.length) return `<div class="empty">No coach telemetry has arrived yet.</div>`;
  const best = [...train.coaches].sort((a,b) => a.occupancy_pct - b.occupancy_pct)[0];
  return `${coachStrip(train)}<div class="coach-grid">${train.coaches.map((coach) => {
    const sourceBadge = coach.source === "live" ? pill("Live","live")
      : coach.source === "simulated" ? pill("Simulated","live") : pill("Estimated");
    const pulse=state.livePulseCoach===`${train.number}:${coach.code}`?" live-pulse":"";
    const watch=state.watches.find(item=>item.train_number===train.number&&item.coach_code===coach.code&&item.enabled);
    return `<article class="coach-card coach-${esc(coach.status)}${pulse}"><div class="coach-top"><span class="coach-code"><span class="coach-mini-icon">${coachIcon(coach.code,18)}</span>${esc(coach.code)}</span>${pill(coach.status)}</div>
      <div class="coach-load"><div class="metric-value">${coach.occupancy_pct}%</div><div class="coach-count">${coach.count}<span> / ${coach.capacity} riders</span></div></div>
      <div class="meter"><span class="${pctClass(coach.status)}" style="width:${Math.min(100,coach.occupancy_pct)}%"></span></div>
      <div class="coach-meta"><span>${sourceBadge}</span><span>${fmtAge(coach.age_seconds)}</span></div>
      <div class="coach-intelligence"><div class="coach-intelligence-item"><div class="coach-intelligence-label">${icon("comfort",14)}<span>Comfort score</span><b>${coach.comfort_score??"—"}</b></div><small>Based on occupancy and +30m forecast</small></div></div>
      ${recommend && best?.code === coach.code && coach.status === "Low" ? `<div class="rec">${icon("spark",14)} Smart pick · more room</div>` : ""}
      ${coach.status === "High" || coach.status === "Overcrowded" ? `<div class="rec crowd-warning">${icon("alert",14)} Crowd warning · consider another coach</div>` : ""}
      ${state.user?.role==="Passenger"?`<button type="button" class="coach-watch ${watch?"watching":""}" data-action="watch-coach" data-train="${esc(train.number)}" data-coach="${esc(coach.code)}" data-enabled="${watch?"false":"true"}">${icon(watch?"bellCheck":"bell",14)} ${watch?`Watching · ${watch.threshold_pct}%`:"Watch Coach · alert at 75%"}</button>`:""}
    </article>`;
  }).join("")}</div>`;
}
function platformGuide(train) {
  if(!train?.coaches?.length)return "";
  const preferredOrder=["GN","S1","S2","S3","S4","B1","A1"];
  const coaches=[...train.coaches].sort((a,b)=>{
    const rank=code=>{const index=preferredOrder.indexOf(code);return index<0?preferredOrder.length:index;};
    return rank(a.code)-rank(b.code)||a.code.localeCompare(b.code);
  });
  const best=[...coaches].sort((a,b)=>(b.comfort_score??0)-(a.comfort_score??0)
    ||a.occupancy_pct-b.occupancy_pct)[0];
  const now=new Date(), nowMinutes=now.getHours()*60+now.getMinutes();
  const stopTime=stop=>{
    const [hours,minutes]=(stop.arrival||stop.departure||"").split(":").map(Number);
    return Number.isFinite(hours)&&Number.isFinite(minutes)?hours*60+minutes:null;
  };
  const routeAhead=(train.stops||[]).slice(1);
  const upcoming=routeAhead.find(stop=>stopTime(stop)!=null&&stopTime(stop)>=nowMinutes)
    ||routeAhead[0]||(train.stops||[])[0];
  return `<section class="card platform-guide"><div class="platform-guide-head"><div><span class="eyebrow">PLATFORM COACH GUIDE</span><h2>Find your boarding zone</h2><p class="muted small">Scheduled coach order · confirm the platform display before boarding.</p></div>
    ${upcoming?`<div class="halt-window"><span>Next scheduled stop</span><strong>${esc(upcoming.station)}</strong><b>${upcoming.halt_minutes||0} min halt</b></div>`:""}</div>
    <div class="platform-rail"><div class="platform-entry">${icon("platform",18)}<span>FOB / entry gate</span><i></i></div><div class="platform-coaches"><span class="platform-engine">${icon("train",17)}Engine</span>
      ${coaches.map(coach=>`<button type="button" class="platform-coach ${coach.code===best?.code?"best-zone":""}" data-action="select-coach" data-coach="${esc(coach.code)}" title="${esc(coach.code)} · ${coach.occupancy_pct}% occupied"><span>${coachIcon(coach.code,16)}${esc(coach.code)}</span><i><b style="width:${Math.min(100,coach.occupancy_pct)}%"></b></i>${coach.code===best?.code?`<small>Best zone</small>`:""}</button>`).join("")}</div></div>
    <div class="best-boarding-note">${icon("comfort",16)} Best boarding zone: <strong>${esc(best?.code||"—")}</strong> · comfort ${best?.comfort_score??"—"}/100</div>
    <p class="field-hint">The entry-to-engine orientation is a guide only; coach order can vary by rake and station.</p></section>`;
}
function scenarioPanel() {
  const options=[["normal","Normal"],["weekend","Weekend Rush +25%"],["festival","Festival Surge +50%"],["connecting_delay","Connecting Train Delay"]];
  const result=state.scenarioTrainNumber===state.trainNumber?state.scenario:null;
  return `<section class="card scenario-panel"><div class="scenario-head"><div><span class="eyebrow">OPERATIONS PLAYGROUND</span><h2>What-if station surge simulator</h2><p class="muted small">Estimate station boarding impacts and coach risk against current occupancy.</p></div>
    <select class="select" name="scenario" aria-label="Select crowd scenario">${options.map(([value,label])=>`<option value="${value}" ${state.scenarioKey===value?"selected":""}>${label}</option>`).join("")}</select></div>
    ${state.scenarioError?`<div class="notice" role="status">${esc(state.scenarioError)}</div>`:result?`<p class="field-hint">${esc(result.service_position_note)}</p><div class="scenario-stations">${result.stations.map(stop=>`<article class="scenario-stop"><span class="scenario-station">${icon("station",16)}${esc(stop.station)}</span><b>${stop.scenario_boarding} board</b><span>${stop.scenario_halt_minutes} min halt</span><div class="scenario-risk ${stop.projected_train_occupancy_pct>75?"at-risk":""}">${stop.projected_train_occupancy_pct}% train occupancy</div>${stop.coaches_at_risk.length?`<small>At risk: ${stop.coaches_at_risk.map(item=>`${esc(item.code)} ${item.occupancy_pct}%`).join(" · ")}</small>`:`<small>No coach above 75% in this scenario</small>`}</article>`).join("")||`<div class="empty">No intermediate station flow is configured for this route.</div>`}</div>
      <div class="scenario-coaches">${result.coaches.map(coach=>`<div class="scenario-coach ${coach.at_risk?"at-risk":""}"><span>${coachIcon(coach.code,15)}${esc(coach.code)}</span><i><b style="width:${Math.min(100,coach.projected_pct)}%"></b></i><strong>${coach.projected_pct}%</strong></div>`).join("")}</div>
      <div class="scenario-actions"><strong>${icon("spark",15)} Preventive actions</strong>${result.recommendations.map(item=>`<p>${esc(item)}</p>`).join("")}</div>`:`<div class="empty">Loading scenario estimate…</div>`}
    </section>`;
}
function metrics(train) {
  if (!train) return "";
  const live = train.coaches.filter((c) => c.source === "live" || c.source === "simulated").length;
  const crowded = train.coaches.filter((c) => c.status === "High" || c.status === "Overcrowded").length;
  return `<div class="grid metrics">${stat("Passengers onboard",train.occupancy,`of ${train.capacity} coach capacity`)}${stat("Train occupancy",`${train.occupancy_pct}%`,train.status)}${stat("Coaches reporting",`${live}/${train.coaches.length}`,"live or simulated feeds")}${stat("Crowded coaches",crowded,crowded ? "Review crowd warnings" : "No high-crowd coaches")}</div>`;
}
function trendChart(rows, valueKey = "count") {
  if (!rows?.length) return `<div class="empty">Waiting for samples. Start the camera producer to populate a live trend.</div>`;
  const values = rows.map((row) => Number(row[valueKey] || 0));
  const max = Math.max(10,...values) * 1.15;
  const width = 720, height = 220, pad = 30;
  const points = values.map((value,index) => {
    const x = pad + index * (width - 2*pad) / Math.max(1,values.length-1);
    const y = height - pad - value / max * (height-2*pad);
    return `${x},${y}`;
  }).join(" ");
  const first = points.split(" ")[0].split(",")[0];
  const last = points.split(" ").at(-1).split(",")[0];
  return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Passenger count history">
    ${[0,1,2,3].map(i=>`<line class="gridline" x1="${pad}" y1="${pad+i*(height-2*pad)/3}" x2="${width-pad}" y2="${pad+i*(height-2*pad)/3}"/>`).join("")}
    <path class="area" d="M${points.replaceAll(" "," L")} L${last},${height-pad} L${first},${height-pad} Z"/>
    <polyline class="line" points="${points}"/>
    ${values.map((v,i)=>{const [x,y]=points.split(" ")[i].split(",");return `<circle class="point" cx="${x}" cy="${y}" r="3"><title>${v} passengers</title></circle>`}).join("")}
    <text x="${pad}" y="${height-7}">${esc(rows[0]?.captured_at ? new Date(rows[0].captured_at).toLocaleTimeString() : "")}</text>
    <text x="${width-pad}" y="${height-7}" text-anchor="end">${esc(rows.at(-1)?.captured_at ? new Date(rows.at(-1).captured_at).toLocaleTimeString() : "")}</text>
  </svg>`;
}
function renderLogin(error = "") {
  app.innerHTML = `<main class="login-page"><div class="login-layout">
    <section class="login-visual" aria-label="TriNetra live rail intelligence">
      <canvas class="rail-scene-canvas" aria-hidden="true" hidden></canvas>
      <div class="login-visual-brand">${brandMark()}<span>TRINETRA <small>LIVE RAIL INTELLIGENCE</small></span></div>
      <div class="visual-copy"><span class="eyebrow"><i></i> A clearer view of every journey</span><h2>Move with the<br><em>rhythm of the rails.</em></h2><p>Live coach occupancy, thoughtful crowd insights, and a calmer journey for every passenger.</p></div>
      <div class="train-art" aria-hidden="true"><div class="art-orbit orbit-a"></div><div class="art-orbit orbit-b"></div>
        <svg viewBox="0 0 620 390" role="presentation">
          <defs><linearGradient id="train-shell" x1="0" x2="1" y1="0" y2="1"><stop stop-color="#f8ffff"/><stop offset=".48" stop-color="#b9e8e5"/><stop offset="1" stop-color="#63b8b4"/></linearGradient><linearGradient id="train-glass" x1="0" x2="1"><stop stop-color="#123750"/><stop offset="1" stop-color="#316782"/></linearGradient><linearGradient id="rail-glow" x1="0" x2="1"><stop stop-color="#1ce0bd" stop-opacity=".1"/><stop offset=".5" stop-color="#1ce0bd"/><stop offset="1" stop-color="#1ce0bd" stop-opacity=".1"/></linearGradient></defs>
          <ellipse cx="314" cy="331" rx="230" ry="25" fill="#06283e" opacity=".35"/><path d="M75 328h468M111 350h408" stroke="url(#rail-glow)" stroke-width="3"/><path d="m140 328 18 22m45-22 16 22m46-22 12 22m48-22 8 22m50-22 4 22m50-22-1 22m50-22-6 22" stroke="#75cfc6" stroke-opacity=".55" stroke-width="2"/>
          <g class="train-float"><path d="M152 259V159c0-18 12-34 29-40l150-53c18-7 38-4 52 7l73 57c13 10 20 25 20 41v88c0 23-19 42-42 42H193c-23 0-41-19-41-42Z" fill="url(#train-shell)" stroke="#d7fffa" stroke-width="3"/>
            <path d="m190 126 141-49c11-4 23-2 32 5l52 40-226 5Z" fill="#eafffb"/><path d="M190 145h228v75H190z" fill="url(#train-glass)" stroke="#82d8d1" stroke-width="3"/><path d="M267 145v75m77-75v75" stroke="#87c8c8" stroke-width="4"/><path d="M181 235h284v29c0 17-14 31-31 31H211c-17 0-30-14-30-31z" fill="#f3fffd"/><path d="M181 235h284v9H181z" fill="#1cd0b0"/>
            <path d="M153 267h317v18c0 9-7 16-16 16H169c-9 0-16-7-16-16z" fill="#1a6379"/><circle cx="221" cy="297" r="19" fill="#102f4a"/><circle cx="221" cy="297" r="8" fill="#8ad2cd"/><circle cx="400" cy="297" r="19" fill="#102f4a"/><circle cx="400" cy="297" r="8" fill="#8ad2cd"/><path d="M159 227h19m281 0h19" stroke="#d9fff9" stroke-width="5" stroke-linecap="round"/><circle cx="450" cy="257" r="5" fill="#ffcc78"/>
          </g>
          <g class="signal-dot"><circle cx="474" cy="113" r="5" fill="#61f0cf"/><circle cx="474" cy="113" r="13" fill="none" stroke="#61f0cf" opacity=".35"/></g><circle cx="135" cy="180" r="4" fill="#d5fff9"/><circle cx="500" cy="190" r="3" fill="#d5fff9"/>
        </svg>
        <div class="art-chip chip-one"><span class="chip-pulse"></span> LIVE NETWORK</div><div class="art-chip chip-two">Coach insights <b>+15m</b></div>
      </div>
      <div class="visual-foot"><span>${icon("camera",15)} LIVE COACH CROWD</span><span>${icon("spark",15)} AI TIME-HORIZON FORECAST</span><span>${icon("team",15)} MULTI-ROLE OPERATIONS</span></div>
    </section>
    <section class="login-card"><div class="login-mobile-brand">${brandMark()}<span>TRINETRA</span></div>
      <span class="eyebrow login-eyebrow">YOUR JOURNEY, IN SIGHT</span><h1>Welcome aboard</h1><p class="login-intro">Sign in to explore your live rail dashboard.</p>
      <div class="auth-tabs" role="tablist" aria-label="Account access">
        <button type="button" class="${state.authMode==="signin"?"active":""}" role="tab" aria-selected="${state.authMode==="signin"}" data-action="auth-mode" data-mode="signin">Sign In</button>
        <button type="button" class="${state.authMode==="signup"?"active":""}" role="tab" aria-selected="${state.authMode==="signup"}" data-action="auth-mode" data-mode="signup">Sign Up</button>
      </div>
      ${error ? `<div class="login-error" role="alert"><span>!</span>${esc(error)}</div>` : ""}
      ${state.authMode==="signin"?`<form id="login-form"><div class="field"><label for="username">Username or email</label><input id="username" name="username" class="input" autocomplete="username" placeholder="Enter your username or email" required></div>
      <div class="field"><label for="password">Password</label><input id="password" name="password" class="input" type="password" autocomplete="current-password" placeholder="Enter your password" required></div>
      <button class="button login-submit" type="submit">Sign in securely <span>→</span></button></form>
      <div class="demo-heading"><span>QUICK DEMO ACCESS</span><i></i></div><div class="demo-accounts">
        <button type="button" class="demo-account" data-action="demo-login" data-username="passenger" data-password="passenger123"><span class="demo-icon">${icon("ticket",17)}</span><span><b>Passenger</b><small>Explore your journey</small></span><i>${icon("route",15)}</i></button>
        <button type="button" class="demo-account" data-action="demo-login" data-username="staff" data-password="staff123"><span class="demo-icon">${icon("station",17)}</span><span><b>Railway Staff</b><small>Operations dashboard</small></span><i>${icon("route",15)}</i></button>
        <button type="button" class="demo-account" data-action="demo-login" data-username="admin" data-password="admin123"><span class="demo-icon">${icon("spark",17)}</span><span><b>Railway Admin</b><small>Network overview</small></span><i>${icon("route",15)}</i></button>
      </div>`:`<form id="signup-form"><div class="field"><label for="signup-username">Username or email</label><input id="signup-username" name="username" class="input" autocomplete="username" placeholder="Choose a username or enter your email" required minlength="3" maxlength="80"></div>
      <div class="field"><label for="signup-display-name">Display name</label><input id="signup-display-name" name="display_name" class="input" autocomplete="name" placeholder="How should we address you?" required maxlength="120"></div>
      <div class="field"><label for="signup-password">Password</label><input id="signup-password" name="password" class="input" type="password" autocomplete="new-password" placeholder="At least 8 characters" required minlength="8" maxlength="128"></div>
      <button class="button login-submit" type="submit">Create passenger account <span>→</span></button><p class="small muted signup-note">Your account is created securely and opens the Passenger dashboard right away.</p></form>`}
    </section></div></main>`;
  mountRailScene(app);
  const scene=app.querySelector(".login-visual");
  if(scene){
    scene.addEventListener("pointermove",event=>{
      const bounds=scene.getBoundingClientRect();
      scene.style.setProperty("--parallax-x",`${((event.clientX-bounds.left)/bounds.width-.5)*16}px`);
      scene.style.setProperty("--parallax-y",`${((event.clientY-bounds.top)/bounds.height-.5)*10}px`);
    });
    scene.addEventListener("pointerleave",()=>{
      scene.style.setProperty("--parallax-x","0px");
      scene.style.setProperty("--parallax-y","0px");
    });
  }
}
function renderCameraNode(message="Choose a coach and start the camera.",failed=false) {
  const session=state.cameraNodeSession;
  app.innerHTML=`<main class="camera-node-page"><section class="camera-node-card"><div class="brand">${brandMark()}<div><div class="brand-name">TriNetra Camera Node</div><div class="brand-sub">Temporary, train-scoped camera link</div></div></div>
    ${session?`    <div class="camera-node-heading"><span class="eyebrow">LIVE COACH STREAMER</span><h1>${esc(session.train_number)} · ${esc(session.train_name)}</h1><p class="muted">Frames are processed by TriNetra and immediately update connected dashboards.</p></div>
      <div class="field"><label for="node-coach">Choose coach</label><select class="select" id="node-coach" name="node-coach">${selectOptions(session.coaches,state.cameraNodeCoach,c=>`${c.code} · ${c.capacity} capacity`,c=>c.code)}</select></div>
      <div class="camera-node-preview"><video id="camera-node-video" autoplay muted playsinline></video><span>${icon("camera",16)} LOCAL CAMERA PREVIEW</span></div>
      <div class="camera-node-actions"><button type="button" class="button" data-action="start-camera-node" ${state.cameraNodeStream?"disabled":""}>${icon("camera",16)} Allow camera &amp; go live</button><button type="button" class="button secondary" data-action="stop-camera-node" ${state.cameraNodeStream?"":"disabled"}>Stop stream</button></div>
      <p class="camera-node-status ${failed?"error":""}" id="camera-node-status" role="status">${esc(message)}</p>
      <div class="notice">Phone browsers block camera access from plain HTTP LAN links. Use a trusted HTTPS address; localhost works only on the device running TriNetra.</div>`
      :`<div class="notice ${failed?"login-error":""}" role="alert">${esc(message)}</div>`}
    <a class="camera-node-back" href="/">Return to TriNetra sign in</a></section></main>`;
  const video=app.querySelector("#camera-node-video");
  if(video&&state.cameraNodeStream){video.srcObject=state.cameraNodeStream;video.play().catch(()=>{});}
}
async function bootCameraNode() {
  state.cameraNodeToken=new URLSearchParams(location.search).get("token")||"";
  if(!state.cameraNodeToken){renderCameraNode("This link has no camera session token. Generate a fresh QR code in Camera Management.",true);return;}
  app.innerHTML=`<main class="camera-node-page"><section class="camera-node-card"><div class="empty">Checking secure camera link…</div></section></main>`;
  try{
    const response=await fetch("/api/camera-node/session",{headers:{"X-Camera-Session":state.cameraNodeToken}});
    const result=await response.json();
    if(!response.ok)throw new Error(result.detail||`Request failed (${response.status})`);
    state.cameraNodeSession=result;
    state.cameraNodeCoach=result.coaches[0]?.code||"";
    renderCameraNode();
  }catch(error){renderCameraNode(error.message,true);}
}
function cameraNodeStatus(message,failed=false) {
  const el=document.querySelector("#camera-node-status");
  if(el){el.textContent=message;el.classList.toggle("error",failed);}
}
async function sendCameraNodeFrame() {
  const session=state.cameraNodeSession, video=document.querySelector("#camera-node-video");
  if(!session||!state.cameraNodeStream||state.cameraNodeBusy||!video?.videoWidth)return;
  const coach=session.coaches.find(item=>item.code===state.cameraNodeCoach);
  if(!coach){cameraNodeStatus("Choose an enabled camera coach before streaming.",true);return;}
  state.cameraNodeBusy=true;
  try{
    const scale=Math.min(1,640/video.videoWidth), canvas=document.createElement("canvas");
    canvas.width=Math.round(video.videoWidth*scale);canvas.height=Math.round(video.videoHeight*scale);
    canvas.getContext("2d").drawImage(video,0,0,canvas.width,canvas.height);
    const frame_jpeg=canvas.toDataURL("image/jpeg",.62).split(",",2)[1];
    const response=await fetch("/api/telemetry/ingest",{
      method:"POST",
      headers:{"Content-Type":"application/json","X-Camera-Session":state.cameraNodeToken},
      body:JSON.stringify({train_number:session.train_number,coach_code:coach.code,camera_id:coach.camera_id,source:"live",frame_jpeg}),
    });
    const result=await response.json();
    if(!response.ok)throw new Error(result.detail||`Camera upload failed (${response.status})`);
    const current=result.coach;
    cameraNodeStatus(`Live · ${current.count} people · ${current.occupancy_pct}% occupied · updated ${new Date().toLocaleTimeString()}`);
  }catch(error){cameraNodeStatus(error.message,true);}
  finally{state.cameraNodeBusy=false;}
}
async function startCameraNode() {
  if(state.cameraNodeStream)return;
  if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia){
    cameraNodeStatus("This LAN link is not a secure camera context. Open it over HTTPS or use localhost on this device.",true);
    return;
  }
  try{
    const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"},width:{ideal:800},height:{ideal:600}},audio:false});
    state.cameraNodeStream=stream;
    const video=document.querySelector("#camera-node-video");
    if(!video)throw new Error("Camera preview is unavailable. Reopen this camera link.");
    video.srcObject=stream;
    await video.play();
    cameraNodeStatus("Camera connected. Sending frames for person detection…");
    await sendCameraNodeFrame();
    state.cameraNodeTimer=setInterval(sendCameraNodeFrame,1800);
    renderCameraNode(document.querySelector("#camera-node-status")?.textContent||"Camera connected.");
  }catch(error){
    stopCameraNode(false);
    const message=error.name==="NotAllowedError"
      ?"Camera permission was denied. Allow camera access for this HTTPS site in browser settings, then reload the link."
      :error.name==="NotFoundError"
        ?"No camera was found on this device."
        :error.name==="NotReadableError"
          ?"The camera is busy in another app. Close other camera apps and try again."
          :error.message;
    cameraNodeStatus(message,true);
  }
}
function stopCameraNode(showStatus=true) {
  clearInterval(state.cameraNodeTimer);state.cameraNodeTimer=null;
  state.cameraNodeStream?.getTracks().forEach(track=>track.stop());
  state.cameraNodeStream=null;
  const video=document.querySelector("#camera-node-video");
  if(video){video.pause();video.srcObject=null;}
  if(showStatus)cameraNodeStatus("Camera stream stopped.");
  const start=document.querySelector('[data-action="start-camera-node"]');
  const stop=document.querySelector('[data-action="stop-camera-node"]');
  if(start)start.disabled=false;
  if(stop)stop.disabled=true;
}
function shell(content) {
  unmountRailScene();
  const role = state.user.role;
  const links = navByRole[role] || navByRole.Passenger;
  app.innerHTML = `<div class="shell"><aside class="sidebar"><div class="brand">${brandMark()}<div><div class="brand-name">TriNetra</div><div class="brand-sub">Live rail intelligence</div></div></div>
    <div class="role-chip"><strong>${esc(role === "Admin" ? "Railway Admin" : role === "Staff" ? "Railway Staff" : "Passenger")}</strong><span>${esc(state.user.display_name)}</span></div>
    <nav class="nav">${links.map((link)=>`<button class="${state.page===link?"active":""}" data-action="navigate" data-page="${esc(link)}"><span class="icon">${icon(icons[link]||"spark",19)}</span>${esc(link)}</button>`).join("")}</nav>
    <div class="sidebar-foot">TriNetra live monitoring · local network</div></aside>
    <main class="main"><header class="topbar">${role==="Admin"?`<div class="topbar-network">${icon("train",19)}<span>Network view</span>${trainPicker()}</div>`:`<strong class="topbar-train">${icon("train",19)} ${esc(state.trainNumber)} <span>·</span> ${esc(selectedTrain()?.name||"Express")}</strong>`}<div class="top-right"><span class="live-indicator"><i class="dot"></i><span id="connection-label">Connecting</span></span><div class="avatar">${esc(state.user.display_name.slice(0,1).toUpperCase())}</div><button class="button secondary small-btn signout-button" data-action="logout">${icon("user",15)} Sign out</button></div></header>
    <section class="page">${content}</section></main></div>`;
  const shellRoot=app.querySelector(".shell");
  shellRoot.addEventListener("pointermove",event=>{
    const bounds=shellRoot.getBoundingClientRect();
    shellRoot.style.setProperty("--ambient-x",`${Math.round((event.clientX-bounds.left)/bounds.width*100)}%`);
    shellRoot.style.setProperty("--ambient-y",`${Math.round((event.clientY-bounds.top)/bounds.height*100)}%`);
  });
}
function trainPicker(includeAll = state.user?.role==="Admin") {
  const allOption=includeAll
    ?`<option value="all" ${state.trainNumber==="all"?"selected":""}>All monitored trains</option>`:"";
  return `<select class="select" name="train_number" aria-label="Select train">${allOption}${selectOptions(state.trains, state.trainNumber, t=>`${t.number} · ${t.name}`, t=>t.number)}</select>`;
}
function trainSearch() {
  return `<form id="train-search" class="search-row"><label class="train-search-input">${icon("search",19)}<input class="input" name="query" placeholder="Train, train number, source or destination" aria-label="Search trains"></label><label class="journey-date-input">${icon("clock",17)}<input class="input" type="date" name="journey_date" aria-label="Journey date" value="${esc(state.journeyDate)}"></label><button class="button search-button">${icon("search",17)} Search</button></form>`;
}
function alertFeed(items, staffActions = false) {
  if (!items.length) return `<div class="empty">No alerts right now. New crowd alerts appear here automatically.</div>`;
  return items.map((item)=>`<div class="alert-item"><div class="alert-symbol">${icon("alert",17)}</div><div class="alert-body"><strong>${esc(item.title)}</strong> ${pill(item.severity)}<p>${esc(item.message)} · ${new Date(item.created_at).toLocaleString()}</p>
    ${staffActions && item.status !== "resolved" ? `<div class="alert-actions">${button("Assign to me","alert-status",`data-id="${item.id}" data-status="assigned"`)}${button("Resolve","alert-status",`data-id="${item.id}" data-status="resolved"`,"button danger small-btn")}</div><form class="field" data-alert-form="${item.id}" style="display:none"><input class="input" name="notes" placeholder="Action notes"><button class="button small-btn">Save notes</button></form>` : `<span class="small muted">Status: ${esc(item.status)}${item.assigned_to?` · ${esc(item.assigned_to)}`:""}</span>`}</div></div>`).join("");
}
function passengerNotificationFeed() {
  if(!state.notifications.length)return `<div class="empty">No watched-coach alerts yet. Watch a coach to be notified when it reaches 75% occupancy.</div>`;
  return state.notifications.map(item=>`<div class="alert-item passenger-notification ${item.is_read?"read":""}"><div class="alert-symbol">${icon("bellCheck",17)}</div><div class="alert-body"><strong>${esc(item.title)}</strong><p>${esc(item.message)}</p><span class="small muted">${new Date(item.created_at).toLocaleString()}</span>${item.is_read?"":`<div class="alert-actions">${button("Mark read","mark-notification-read",`data-id="${item.id}"`)}</div>`}</div></div>`).join("");
}
function predictionsPage(train, admin = false) {
  const coach = coachByCode(state.selectedCoach) || train?.coaches[0];
  if (!coach) return `<div class="empty">No coach state found.</div>`;
  const predictions = coach.predictions || {};
  const horizonIcon = (key) => key === 0 ? "sensor" : key === 15 ? "horizon15" : key === 30 ? "horizon30" : "horizon60";
  return `<div class="grid two"><article class="card"><h2>${esc(coach.code)} crowd outlook</h2><p class="muted small">Statistical trend forecast · latest feed ${fmtAge(coach.age_seconds)}</p><div class="table-wrap"><table><thead><tr><th>Window</th><th>Expected crowd</th><th>Occupancy</th><th>Confidence</th><th>Risk</th></tr></thead><tbody>
      ${[[0,"Now",{count:coach.count,occupancy_pct:coach.occupancy_pct,confidence:coach.age_seconds!=null&&coach.age_seconds<=30?coach.confidence:null,risk_score:Math.min(100,coach.occupancy_pct),reason:"Latest observed count."}],...[15,30,60].map(m=>[m,`+${m}m`,predictions[m]||{}])].map(([key,label,item])=>`<tr><td><span class="horizon-label">${icon(horizonIcon(key),15)}<strong>${label}</strong></span></td><td>${item.count??"—"}</td><td>${item.occupancy_pct??"—"}%</td><td>${item.confidence!=null?Math.round(item.confidence*100)+"%":"—"}</td><td>${item.risk_score??"—"}/100</td></tr>`).join("")}
      </tbody></table></div></article><article class="card"><h2>Why the crowd may change</h2><div class="station-list">${[15,30,60].map((m)=>`<div class="station-row"><strong>+${m} min</strong><span>${esc(predictions[m]?.reason||"Waiting for more samples.")}</span><span class="anomaly-label">${predictions[m]?.anomaly?`${icon("alert",13)} Spike`:""}</span></div>`).join("")}</div><p class="freshness">Forecasts are statistical trend estimates, not guaranteed occupancy. Confidence is shown per horizon.</p></article></div>
    ${admin?`<div class="card" style="margin-top:16px"><div class="page-head"><div><h2>Observed crowd trend</h2><p>Recent camera snapshots</p></div><select class="select" name="coach_code">${selectOptions(train.coaches,coach.code,c=>c.code,c=>c.code)}</select></div>${trendChart(state.history)}</div>`:""}`;
}
function routePanel(train) {
  return `<div class="card"><h2>Station-by-station passenger flow</h2><p class="muted small">Estimated boarding, deboarding and post-station occupancy for ${esc(train?.number)}.</p>
    <div class="station-list route-timeline">${(train?.stops||[]).map((stop)=>`<div class="station-row"><strong class="station-node"><span>${icon("pin",15)}</span>${esc(stop.station)}</strong><span>${esc(stop.arrival)} · ${esc(stop.city)} · ${stop.halt_minutes||0} min halt</span><span class="${stop.net_change>=0?"positive":"negative"}">${icon("flow",13)} ${stop.net_change>=0?"+":""}${stop.net_change} net</span></div>`).join("")}</div></div>`;
}
function adminCameraPage(train) {
  const cameras = state.cameras;
  const camera = cameras.find(c=>String(c.id)===String(document.querySelector('[name="camera_id"]')?.value)) || cameras.find(c=>c.train_number===train?.number&&c.coach_code===state.selectedCoach) || cameras[0];
  return `${pageHead("Camera Management","Connect a webcam here or configure a camera producer. Live detections update coach occupancy.",`<div class="toolbar">${button("Refresh","refresh")}</div>`)}
    <div class="grid two"><div class="card"><h2>Camera sources</h2><div class="field"><label>Selected camera</label><select class="select" name="camera_id">${selectOptions(cameras,camera?.id,c=>`${c.name} · ${c.coach_code}`,c=>c.id)}</select></div>
      ${camera?`<form id="camera-form"><input type="hidden" name="camera_id" value="${camera.id}"><div class="field"><label>Display name</label><input class="input" name="name" value="${esc(camera.name)}"></div>
      <div class="form-row"><div class="field"><label>Source type</label><select class="select" name="source_type">${selectOptions(["webcam","video","rtsp","simulated"],camera.source_type)}</select></div><div class="field"><label>Enabled</label><select class="select" name="enabled"><option value="true" ${camera.enabled?"selected":""}>Enabled</option><option value="false" ${!camera.enabled?"selected":""}>Disabled</option></select></div></div>
      <div class="field"><label>Source path / RTSP URL</label><input class="input" name="source_url" value="${esc(camera.source_url||"")}" placeholder="0, video.mp4, or rtsp://…"></div>
      <div class="field"><label>ROI polygon · normalized x,y points (JSON)</label><textarea class="textarea" name="roi">${esc(JSON.stringify(camera.roi||[[0,0],[1,0],[1,1],[0,1]]))}</textarea></div>
      <button class="button">Save camera settings</button></form><p class="freshness">Last producer update: ${camera.last_seen?new Date(camera.last_seen).toLocaleString():"No frames yet"}</p>`:`<div class="empty">No cameras configured.</div>`}</div>
      <div class="card"><h2>Live coach preview · ${esc(camera?.coach_code||"")}</h2><p class="muted small">Annotated frames are only available to Staff and Admin. Telemetry counts are visible to all roles.</p>
        <div class="camera-frame" id="camera-preview"><span>Waiting for an annotated camera frame</span></div><div class="toolbar" style="margin-top:12px">${button("Refresh preview","frame-refresh")}</div>
        <p class="freshness">The camera machine sends JPEG preview frames to <code>/api/telemetry/ingest</code>.</p></div></div>
    <div class="card camera-node-invite"><div><span class="eyebrow">CAMERA NODE</span><h2>Connect a phone or second browser</h2><p class="muted small">Create a one-hour, train-scoped camera link. The phone chooses its coach and sends frames to this server for detection.</p><div class="toolbar"><select class="select" name="camera-node-train" aria-label="Train for camera node"><option value="" selected>Select a train</option>${selectOptions(state.trains,null,t=>`${t.number} · ${t.name}`,t=>t.number)}</select>${button("Generate QR link","generate-camera-link","","button")}</div></div>
      ${state.cameraNodeInvite?`<div class="camera-node-result"><img alt="QR code for ${esc(state.cameraNodeInvite.train_number)} camera node" src="data:image/svg+xml,${encodeURIComponent(state.cameraNodeInvite.qr_svg)}"><div><label for="camera-node-url">Quick-connect URL · expires in one hour</label><input id="camera-node-url" class="input" readonly value="${esc(state.cameraNodeInvite.url)}"><div class="toolbar">${button("Copy link","copy-camera-link")}<a class="button secondary small-btn" href="${esc(state.cameraNodeInvite.url)}" target="_blank" rel="noreferrer">Open node</a></div></div></div>${new URL(state.cameraNodeInvite.url).protocol==="https:"?"":`<div class="notice camera-node-http-warning">This QR link is plain HTTP, so a phone browser will block camera permission. Enable HTTPS using a certificate trusted by the phone, then regenerate the link. The phone and server must also be on the same network.</div>`}`:""}</div>
    ${camera?`<div class="card browser-camera-card"><div class="browser-camera-copy"><span class="eyebrow">CAMERA ON THIS DEVICE</span><h2>Use this browser's webcam</h2><p class="muted small">Grant camera permission to stream frames to ${esc(camera.coach_code)}. Person detection runs on the TriNetra server and updates every few seconds.</p><div class="toolbar"><button type="button" class="button" data-action="start-browser-camera">Allow camera &amp; go live</button><button type="button" class="button secondary" data-action="stop-browser-camera">Stop camera</button></div><p class="camera-capture-status" id="camera-capture-status" role="status">Camera is off. Your browser will ask permission when you start.</p></div><div class="browser-camera-view"><video id="browser-camera-video" autoplay muted playsinline></video><span class="camera-live-tag"><i></i> LOCAL PREVIEW</span></div></div>`:""}
    <div class="card" style="margin-top:16px"><h2>Producer setup</h2><p class="muted small">For a separate camera machine, run <code>python backend/camera_agent.py --api http://HOST:8000 --coach ${esc(camera?.coach_code||"S1")} --source 0</code>. For phone streaming, TriNetra must be reachable over HTTPS with a certificate trusted by the phone; set <code>TRINETRA_SSL_CERTFILE</code>, <code>TRINETRA_SSL_KEYFILE</code>, and <code>TRINETRA_PUBLIC_URL</code> before starting the server. A phone cannot grant camera access from an HTTP LAN address.</p></div>`;
}
function cameraTable() {
  return `<div class="table-wrap"><table><thead><tr><th>Camera / Coach</th><th>Type</th><th>State</th><th>Last seen</th><th>Source</th></tr></thead><tbody>${state.cameras.map(c=>`<tr><td>${esc(c.name)} · ${esc(c.coach_code)}</td><td>${esc(c.source_type)}</td><td>${c.enabled?pill("Enabled","live"):pill("Disabled")}</td><td>${c.last_seen?new Date(c.last_seen).toLocaleTimeString():"—"}</td><td>${esc(c.source_url||"local producer")}</td></tr>`).join("")}</tbody></table></div>`;
}
function incidentsView() {
  return `<div class="grid two"><div class="card"><h2>Report an incident</h2><form id="incident-form"><div class="field"><label>Category</label><select class="select" name="category"><option>Passenger safety</option><option>Medical assistance</option><option>Coach crowding</option><option>Equipment issue</option><option>Other</option></select></div><div class="field"><label>Coach (optional)</label><select class="select" name="coach_code"><option value="">Train-wide</option>${selectOptions(selectedTrain()?.coaches||[],null,c=>c.code,c=>c.code)}</select></div><div class="field"><label>Description</label><textarea class="textarea" name="description" required></textarea></div><button class="button">Submit incident report</button></form></div>
    <div class="card"><h2>Incident reports</h2>${state.incidents.length?`<div class="station-list">${state.incidents.map(i=>`<div class="alert-item"><div class="alert-symbol">${icon("report",16)}</div><div class="alert-body"><strong>${esc(i.category)} · ${esc(i.coach_code||"Train-wide")}</strong> ${pill(i.status)}<p>${esc(i.description)}</p><span class="small muted">Reported by ${esc(i.reported_by)}</span><form class="form-row" data-incident-form="${i.id}"><select class="select" name="status"><option ${i.status==="open"?"selected":""}>open</option><option ${i.status==="investigating"?"selected":""}>investigating</option><option ${i.status==="resolved"?"selected":""}>resolved</option></select><input class="input" name="action_notes" placeholder="Action notes" value="${esc(i.action_notes)}"><button class="button small-btn">Update</button></form></div></div>`).join("")}</div>`:`<div class="empty">No incident reports.</div>`}</div></div>`;
}
function staffPage(page, train) {
  const staffActions = page === "Alerts";
  if (page === "Alerts") return `${pageHead("Operational alerts","Acknowledge, assign and resolve crowd alerts with action notes.")}<div class="card">${alertFeed(state.alerts,staffActions)}</div>`;
  if (page === "Incident Reports") return `${pageHead(page,"Log passenger safety and operational incidents; keep the response status current.")}${incidentsView()}`;
  if (page === "History") return `${pageHead("Operational history","Persisted coach snapshots and internal control-room notes.")}<div class="grid two"><div class="card"><h2>Recent occupancy</h2>${trendChart(state.history)}<div class="table-wrap"><table><thead><tr><th>Time</th><th>Coach</th><th>Count</th><th>Source</th></tr></thead><tbody>${state.history.slice(-12).reverse().map(r=>`<tr><td>${new Date(r.captured_at).toLocaleTimeString()}</td><td>${esc(r.coach_code)}</td><td>${r.count}</td><td>${esc(r.source)}</td></tr>`).join("")}</tbody></table></div></div><div class="card"><h2>Control-room notes</h2><form id="note-form"><textarea class="textarea" name="note" placeholder="Add internal note…" required></textarea><button class="button" style="margin-top:8px">Save note</button></form><div class="station-list" style="margin-top:12px">${state.notes.map(n=>`<div class="station-row"><span>${new Date(n.created_at).toLocaleString()}</span><span>${esc(n.note)}</span><span>${esc(n.author)}</span></div>`).join("")||`<div class="empty">No notes yet.</div>`}</div></div></div>`;
  if (page === "Duty Schedule") return `${pageHead(page,"Your assigned control-room coverage.")}<div class="card"><div class="table-wrap"><table><thead><tr><th>Date</th><th>Train</th><th>Shift</th><th>Post</th></tr></thead><tbody>${state.duties.map(d=>`<tr><td>${esc(d.service_date)}</td><td>${esc(d.train_number)}</td><td>${esc(d.shift_start)}–${esc(d.shift_end)}</td><td>${esc(d.post)}</td></tr>`).join("")||`<tr><td colspan="4" class="muted">No duty assignments are scheduled for your account.</td></tr>`}</tbody></table></div></div>`;
  if (page === "Station Crowd") return `${pageHead(page,"Estimated passenger movement at every scheduled stop.")}${routePanel(train)}${scenarioPanel()}`;
  if (page === "Passenger Flow") return `${pageHead(page,"Boarding, deboarding and net change across the route.")}${routePanel(train)}${scenarioPanel()}<div class="card" style="margin-top:16px"><h2>Passenger feedback</h2><div class="notice">Passenger feedback is routed to Admin for review and trends.</div></div>`;
  if (page === "Coach Monitoring") return `${pageHead(page,"Live counts and camera freshness by coach.")}${coachCards(train,false)}`;
  if (page === "My Train") return `${pageHead(page,`${train?.name||"Train"} · ${train?.origin||""} to ${train?.destination||""}`,`<div class="toolbar">${trainPicker()}</div>`)}${metrics(train)}${coachCards(train,false)}`;
  return `${pageHead("My Dashboard","Operational status for your train and the latest passenger alerts.")}${metrics(train)}<div class="grid two"><div class="card"><h2>Coach monitoring</h2>${coachCards(train,false)}</div><div class="card"><h2>Active alerts</h2>${alertFeed(state.alerts,true)}</div></div>`;
}
function stationOptions(value="") {
  const stations=[...new Set(state.trains.flatMap(train=>(train.stops||[]).map(stop=>stop.station)))].sort();
  const missing=value&&!stations.includes(value)?`<option value="${esc(value)}" selected>${esc(value)}</option>`:"";
  return `<option value="">Unassigned</option>${missing}${selectOptions(stations,value)}`;
}
function userManagementPage() {
  const roleOptions=["Passenger","Staff"];
  return `${pageHead("Staff & User Management","Create, edit and deactivate Passenger and Staff accounts.")}<div class="grid two">
    <div class="card"><h2>Create a user or staff account</h2><form id="user-form">
      <div class="field"><label>Username</label><input class="input" name="username" required minlength="3" maxlength="80"></div>
      <div class="field"><label>Display name</label><input class="input" name="display_name" required maxlength="120"></div>
      <div class="field"><label>Initial password</label><input class="input" type="password" name="password" required minlength="8" maxlength="128"></div>
      <div class="field"><label>Role</label><select class="select" name="role">${selectOptions(roleOptions,"Passenger")}</select></div>
      <div class="form-row"><div class="field"><label>Assigned train · Staff only</label><select class="select" name="assigned_train"><option value="">Unassigned</option>${selectOptions(state.trains,null,t=>`${t.number} · ${t.name}`,t=>t.number)}</select></div>
      <div class="field"><label>Assigned station · Staff only</label><select class="select" name="assigned_station">${stationOptions()}</select></div></div>
      <button class="button">Create account</button></form></div>
    <div class="card"><h2>Registered accounts</h2><div class="user-account-list">${state.users.map(user=>`<article class="user-account">
      <div class="user-account-summary"><div><strong>${esc(user.display_name)}</strong><small>${esc(user.username)} · ${esc(user.role)}</small></div>${pill(user.active?"Active":"Inactive")}</div>
      ${user.role==="Admin"?`<p class="small muted">Administrator accounts are protected from editing here.</p>`:`<details><summary>Edit account</summary><form class="user-edit-form" data-user-form="${user.id}">
        <div class="form-row"><div class="field"><label>Username</label><input class="input" name="username" value="${esc(user.username)}" required minlength="3" maxlength="80"></div>
        <div class="field"><label>Display name</label><input class="input" name="display_name" value="${esc(user.display_name)}" required maxlength="120"></div></div>
        <div class="form-row"><div class="field"><label>Role</label><select class="select" name="role">${selectOptions(roleOptions,user.role)}</select></div>
        <div class="field"><label>Account status</label><select class="select" name="active"><option value="true" ${user.active?"selected":""}>Active</option><option value="false" ${!user.active?"selected":""}>Deactivated</option></select></div></div>
        <div class="form-row"><div class="field"><label>Assigned train · Staff only</label><select class="select" name="assigned_train"><option value="">Unassigned</option>${selectOptions(state.trains,user.assigned_train,t=>`${t.number} · ${t.name}`,t=>t.number)}</select></div>
        <div class="field"><label>Assigned station · Staff only</label><select class="select" name="assigned_station">${stationOptions(user.assigned_station||"")}</select></div></div>
        <div class="field"><label>Reset password · optional</label><input class="input" type="password" name="password" minlength="8" maxlength="128" autocomplete="new-password"></div>
        <button class="button small-btn">Save account</button></form></details>`}
      </article>`).join("")||`<div class="empty">No accounts are registered.</div>`}</div></div></div>
    <div class="grid two" style="margin-top:16px"><div class="card"><h2>Assign staff duty</h2><form id="duty-form"><div class="field"><label>Staff member</label><select class="select" name="username">${selectOptions(state.users.filter(u=>u.role==="Staff"&&u.active),null,u=>u.display_name,u=>u.username)}</select></div><div class="field"><label>Train</label>${trainPicker(false)}</div><div class="field"><label>Service date</label><input class="input" type="date" name="service_date" value="${new Date().toISOString().slice(0,10)}" required></div><div class="form-row"><div class="field"><label>Shift starts</label><input class="input" type="time" name="shift_start" value="16:00" required></div><div class="field"><label>Shift ends</label><input class="input" type="time" name="shift_end" value="00:00" required></div></div><div class="field"><label>Duty post</label><input class="input" name="post" value="Operations control room" required></div><button class="button">Assign duty</button></form></div>
    <div class="card"><h2>Scheduled duties</h2><div class="table-wrap"><table><thead><tr><th>Staff</th><th>Date</th><th>Train</th><th>Shift</th></tr></thead><tbody>${state.duties.map(d=>`<tr><td>${esc(d.display_name)}</td><td>${esc(d.service_date)}</td><td>${esc(d.train_number)}</td><td>${esc(d.shift_start)}–${esc(d.shift_end)}</td></tr>`).join("")||`<tr><td colspan="4" class="muted">No duty assignments found.</td></tr>`}</tbody></table></div></div></div>`;
}
function networkOverview() {
  const occupancy=state.trains.reduce((sum,train)=>sum+train.occupancy,0);
  const capacity=state.trains.reduce((sum,train)=>sum+train.capacity,0);
  const coaches=state.trains.flatMap(train=>train.coaches||[]);
  const reporting=coaches.filter(coach=>coach.source==="live"||coach.source==="simulated").length;
  const crowded=coaches.filter(coach=>coach.status==="High"||coach.status==="Overcrowded").length;
  const pct=capacity?Number((occupancy/capacity*100).toFixed(1)):0;
  return `${pageHead("Admin Overview","Network-wide occupancy, alerts and monitored services.")}<div class="grid metrics">
    ${stat("Passengers onboard",occupancy,`across ${state.trains.length} monitored trains`)}
    ${stat("Network occupancy",`${pct}%`,`${capacity} total coach capacity`)}
    ${stat("Coaches reporting",`${reporting}/${coaches.length}`,"live or simulated feeds")}
    ${stat("Crowded coaches",crowded,crowded?"Review network crowd warnings":"No high-crowd coaches")}
    </div><div class="grid two"><div class="card"><h2>Monitored trains</h2><div class="network-train-list">${state.trains.map(train=>`<article class="network-train-row">
      <div><strong>${esc(train.number)} · ${esc(train.name)}</strong><p>${esc(train.origin)} → ${esc(train.destination)}</p></div>
      <div class="network-train-load"><b>${train.occupancy_pct}%</b><span>${train.occupancy}/${train.capacity} passengers · ${train.coaches.length} coaches</span></div>
      <button type="button" class="button secondary small-btn" data-action="choose-train" data-train="${esc(train.number)}">Open train</button>
      </article>`).join("")||`<div class="empty">No trains are configured.</div>`}</div></div>
      <div class="card"><h2>Latest network alerts</h2>${alertFeed(state.alerts,true)}</div></div>
      <div class="card" style="margin-top:16px"><h2>Network cameras</h2>${cameraTable()}</div>`;
}
function adminTrainSelection(page, description) {
  return `${pageHead(page,description)}<div class="card train-selection-prompt"><span class="eyebrow">NETWORK-WIDE SELECTION</span><h2>Choose a train to inspect</h2>
    <p class="muted">Use the network selector in the top bar or open a service below. The selection applies across Admin pages.</p>
    <div class="network-train-list">${state.trains.map(train=>`<article class="network-train-row"><div><strong>${esc(train.number)} · ${esc(train.name)}</strong><p>${esc(train.origin)} → ${esc(train.destination)}</p></div><div class="network-train-load"><b>${train.occupancy_pct}%</b><span>${train.coaches.length} coaches · ${train.occupancy}/${train.capacity}</span></div><button type="button" class="button secondary small-btn" data-action="choose-train" data-train="${esc(train.number)}">Select</button></article>`).join("")||`<div class="empty">No trains are configured.</div>`}</div></div>`;
}
function adminPage(page, train) {
  if(page==="Overview"&&!train)return networkOverview();
  const trainScopedPages={
    "Live Monitoring":"Live coach counts and restricted camera previews for the selected train.",
    "Coach Occupancy":"Coach capacities and occupancy metrics for the selected train.",
    "AI Crowd Prediction":"Coach forecasts and station surge scenarios for the selected train.",
    "Route & Station Analytics":"Station flow and route analytics for the selected train.",
    "Historical Analytics":"Historical samples and prediction accuracy for the selected train.",
    "Settings & Reports":"Select a monitored train before exporting its persisted snapshots.",
  };
  if(!train&&trainScopedPages[page])return adminTrainSelection(page,trainScopedPages[page]);
  if (page === "Camera Management") return adminCameraPage(train);
  if (page === "Alerts & Notifications") return `${pageHead(page,"All system crowd alerts and their operational status.")}<div class="card">${alertFeed(state.alerts,true)}</div>`;
  if (page === "Passenger Feedback") return `${pageHead(page,"Review passenger-reported occupancy accuracy.")}<div class="card"><div class="table-wrap"><table><thead><tr><th>When</th><th>Coach</th><th>Rating</th><th>Comment</th><th>Passenger</th></tr></thead><tbody>${state.feedback.map(f=>`<tr><td>${new Date(f.created_at).toLocaleString()}</td><td>${esc(f.coach_code)}</td><td>${esc(f.rating)}</td><td>${esc(f.comment||"—")}</td><td>${esc(f.submitted_by)}</td></tr>`).join("")||`<tr><td colspan="5" class="muted">No passenger feedback submitted.</td></tr>`}</tbody></table></div></div>`;
  if (page === "Staff & User Management") return userManagementPage();
  if (page === "Train/Coach/Station Management") return `${pageHead(page,"Grow your monitored network and manage coach and route details.",`<div class="toolbar">${trainPicker()}</div>`)}
    <div class="grid two train-admin-grid"><div class="card train-create-card"><div class="section-heading"><span class="section-icon">${icon("train",20)}</span><div><h2>Add a train to TriNetra</h2><p class="muted small">New trains are ready for live camera telemetry as soon as they are created.</p></div></div>
      <form id="train-form"><div class="form-row"><div class="field"><label>Train number</label><input class="input" name="number" placeholder="e.g. 22439" required minlength="2" maxlength="20"></div><div class="field"><label>Train name / service</label><input class="input" name="name" placeholder="Vande Bharat Express" required minlength="2"></div></div>
      <div class="form-row"><div class="field"><label>Origin station</label><input class="input" name="origin" placeholder="New Delhi" required></div><div class="field"><label>Destination station</label><input class="input" name="destination" placeholder="Varanasi Junction" required></div></div>
      <div class="field"><label>Coach labels · comma separated</label><input class="input" name="coach_codes" value="EC1, C1, C2, C3, C4, D1, D2" required><span class="field-hint">Each coach starts at 0% occupancy with a default capacity of 72.</span></div>
      <div class="field"><label>Intermediate stops · comma separated</label><input class="input" name="route_stations" placeholder="Kanpur Central, Prayagraj Junction"><span class="field-hint">Origin and destination are added automatically; stop times can be updated later.</span></div>
      <button class="button add-train-button">${icon("train",17)} Add train</button></form></div>
      <div class="card train-directory-card"><div class="section-heading"><span class="section-icon blue">${icon("route",20)}</span><div><h2>Monitored routes</h2><p class="muted small">${state.trains.length} services available across role dashboards.</p></div></div>
        <div class="train-directory">${state.trains.map(item=>`<button type="button" class="train-route-row ${item.number===state.trainNumber?"selected":""}" data-action="choose-train" data-train="${esc(item.number)}"><span class="route-number">${esc(item.number)}</span><span class="route-info"><b>${esc(item.name)}</b><small>${esc(item.origin)} <span>→</span> ${esc(item.destination)}</small></span><span class="route-load">${item.occupancy_pct}%</span></button>`).join("")}</div></div></div>
    ${train?`<div class="card train-detail-card"><div class="page-head"><div><h2>${esc(train.number)} · ${esc(train.name)}</h2><p>${esc(train.origin)} → ${esc(train.destination)}</p></div>${pill(train.status||"Estimated")}</div>${coachCards(train,false)}<h2 class="route-heading">${icon("route",18)} Route stations</h2>${routePanel(train)}</div>`:`<div class="card train-detail-card"><h2>All monitored routes</h2><p class="muted">Choose a route from the network selector or route list to inspect its coach and station details.</p></div>`}`;
  if (page === "Settings & Reports") return `${pageHead(page,"Export persisted occupancy history for analysis.")}<div class="card"><h2>Historical snapshot export</h2><p class="muted small">CSV contains stored coach counts, capacity, source, confidence and capture timestamps.</p><button class="button" data-action="export-csv">Download CSV</button></div>`;
  if (page === "Coach Occupancy") return `${pageHead(page,"Adjust configurable capacity and review observed occupancy.")}<div class="grid two"><div class="card"><h2>Coach capacities</h2><div class="table-wrap"><table><thead><tr><th>Coach</th><th>Count</th><th>Capacity</th><th>Comfort</th><th>Status</th><th></th></tr></thead><tbody>${(train?.coaches||[]).map(c=>`<tr><td><strong>${esc(c.code)}</strong></td><td>${c.count}</td><td><input class="input" style="width:90px" type="number" min="1" max="1000" value="${c.capacity}" data-capacity="${esc(c.code)}"></td><td>${c.comfort_score??"—"}/100</td><td>${pill(c.status)}</td><td>${button("Save","save-capacity",`data-coach="${esc(c.code)}"`)}</td></tr>`).join("")}</tbody></table></div></div><div class="card"><h2>Occupancy by coach</h2>${coachCards(train,false)}</div></div>`;
  if (page === "AI Crowd Prediction") return `${pageHead(page,"Trend-based crowd projections with confidence, risk and anomaly explanations.",`<div class="toolbar"><select class="select" name="coach_code">${selectOptions(train?.coaches||[],state.selectedCoach,c=>c.code,c=>c.code)}</select></div>`)}${predictionsPage(train,true)}${scenarioPanel()}`;
  if (page === "Route & Station Analytics") return `${pageHead(page,"Update station passenger-flow estimates and review projected coach load.")}<div class="grid metrics">${stat("Route stops",train?.stops?.length||0,"scheduled stations")}${stat("Passenger flow",train?.stops?.reduce((a,s)=>a+s.boarding+s.deboarding,0)||0,"estimated boardings + exits")}${stat("Current passengers",train?.occupancy||0,`${train?.occupancy_pct||0}% occupancy`)}${stat("Historical samples",state.analytics?.sample_count||0,"persisted snapshots")}</div>
    ${scenarioPanel()}<div class="card"><h2>Station flow management</h2><p class="muted small">Edit expected boarding/deboarding values; post-station occupancy is recalculated cumulatively.</p><div class="table-wrap"><table><thead><tr><th>Stop</th><th>Arrival</th><th>Boarding</th><th>Deboarding</th><th>Post-stop load</th><th></th></tr></thead><tbody>${(train?.stops||[]).map(s=>`<tr><td>${esc(s.station)}</td><td>${esc(s.arrival)}</td><td><input class="input" type="number" min="0" value="${s.boarding}" data-flow="${s.sequence}" data-field="boarding" style="width:95px"></td><td><input class="input" type="number" min="0" value="${s.deboarding}" data-flow="${s.sequence}" data-field="deboarding" style="width:95px"></td><td>${s.post_station_occupancy}</td><td>${button("Save","save-flow",`data-sequence="${s.sequence}"`)}</td></tr>`).join("")}</tbody></table></div></div><div style="margin-top:16px">${routePanel(train)}</div>`;
  if (page === "Live Monitoring") return `${pageHead(page,"Live coach state and restricted annotated camera preview.",`<div class="toolbar"><select class="select" name="coach_code">${selectOptions(train?.coaches||[],state.selectedCoach,c=>c.code,c=>c.code)}</select></div>`)}<div class="grid two"><div class="card"><h2>Coach occupancy</h2>${coachCards(train,false)}</div><div class="card"><h2>Annotated preview</h2><div class="camera-frame" id="camera-preview"><span>Loading latest camera image…</span></div><div class="toolbar" style="margin-top:10px">${button("Refresh frame","frame-refresh")}</div></div></div>`;
  if (page === "Historical Analytics") return `${pageHead(page,"Historical sample distribution and current prediction outlook.")}${predictionsPage(train,true)}<div class="card" style="margin-top:16px"><h2>Hourly and weekday analytics</h2><div class="grid two"><div><h3>Average occupancy by recorded hour (UTC)</h3><div class="table-wrap"><table><thead><tr><th>Hour</th><th>Samples</th><th>Avg occupancy</th></tr></thead><tbody>${(state.analytics?.hourly_counts||[]).map(h=>`<tr><td>${String(h.hour).padStart(2,"0")}:00</td><td>${h.samples}</td><td>${h.average_occupancy_pct}%</td></tr>`).join("")||`<tr><td colspan="3" class="muted">No historical camera samples.</td></tr>`}</tbody></table></div></div><div><h3>Weekday vs weekend samples</h3>${Object.entries(state.analytics?.weekday_weekend||{}).map(([label,info])=>`<div class="station-row"><strong>${esc(label)}</strong><span>${info.samples} samples</span><span>${info.average_occupancy_pct==null?"—":`${info.average_occupancy_pct}% avg`}</span></div>`).join("")}</div></div></div><div class="card" style="margin-top:16px"><h2>+15 minute prediction backtest</h2><p class="muted small">Accuracy is calculated only from completed historical windows.</p><div class="grid metrics" style="margin-top:14px">${stat("Completed windows",state.pastPredictions?.sample_count??0,"recorded forecasts")}${stat("Backtest accuracy",state.pastPredictions?.accuracy_pct!=null?`${state.pastPredictions.accuracy_pct}%`:"—",state.pastPredictions?.accuracy_pct!=null?`MAE ${state.pastPredictions.mean_absolute_error} passengers`:"Not enough history")}${stat("Horizon","+15m","statistical backtest")}${stat("Method","Trend","retrospective actual comparison")}</div>${state.pastPredictions?.predictions?.length?`<div class="table-wrap"><table><thead><tr><th>Coach</th><th>Forecast made</th><th>Predicted</th><th>Actual</th><th>Error</th></tr></thead><tbody>${state.pastPredictions.predictions.slice(-25).reverse().map(r=>`<tr><td>${esc(r.coach_code)}</td><td>${new Date(r.predicted_at).toLocaleString()}</td><td>${r.predicted_count}</td><td>${r.actual_count}</td><td>${r.absolute_error}</td></tr>`).join("")}</tbody></table></div>`:`<div class="empty">Run a camera or simulated producer long enough to create completed forecast windows.</div>`}</div>`;
  return `${pageHead("Admin Overview","Live network state, system alerts and service health.")}${metrics(train)}<div class="grid two"><div class="card"><h2>Live coach occupancy</h2>${coachCards(train,false)}</div><div class="card"><h2>Latest alerts</h2>${alertFeed(state.alerts,true)}<div class="toolbar">${button("Camera management","navigate",`data-page="Camera Management"`)}</div></div></div><div class="card" style="margin-top:16px"><h2>Network cameras</h2>${cameraTable()}</div>`;
}
function passengerPage(page, train) {
  const selected = coachByCode(state.selectedCoach) || train?.coaches[0];
  if (page === "Home") return `${pageHead("Where Is My Train?","Find your train and choose the least crowded coach.",`<div class="toolbar">${trainPicker()}</div>`)}
    <div class="card"><div class="search-row">${trainSearch()}</div><div class="tabs"><button class="${state.journeyMode==="current"?"active":""}" data-action="journey-mode" data-mode="current">Current Monitoring</button><button class="${state.journeyMode==="past"?"active":""}" data-action="journey-mode" data-mode="past">Past Prediction</button></div>
    ${state.searchMessage?`<div class="notice">${esc(state.searchMessage)}</div>`:""}
    ${state.journeyMode==="current"?`${metrics(train)}${platformGuide(train)}<h2 style="margin:22px 0 12px">Choose a coach</h2>${coachCards(train)}`:`<h2>Past prediction vs actual</h2><p class="muted small">Retrospective +15 minute trend forecast compared with the nearest recorded actual count; confidence and accuracy appear only when enough history exists.</p><div class="toolbar" style="margin:12px 0"><select class="select" name="coach_code">${selectOptions(train?.coaches||[],state.selectedCoach,c=>c.code,c=>c.code)}</select></div>
      <div class="grid metrics">${stat("Backtest samples",state.pastPredictions?.sample_count??0,"completed 15-minute windows")}${stat("Backtest accuracy",state.pastPredictions?.accuracy_pct!=null?`${state.pastPredictions.accuracy_pct}%`:"—",state.pastPredictions?.accuracy_pct!=null?`MAE ${state.pastPredictions.mean_absolute_error} passengers`:"Not enough history")}${stat("Forecast horizon","+15m","statistical backtest")}${stat("Current data",selected?.source==="live"?"Live":selected?.source==="simulated"?"Simulated":"Estimated",fmtAge(selected?.age_seconds))}</div>
      ${state.pastPredictions?.sample_count?`<div class="card"><h3>Coach ${esc(state.selectedCoach)} · backtest results</h3><div class="table-wrap"><table><thead><tr><th>Forecast made</th><th>Actual target</th><th>Predicted</th><th>Actual</th><th>Error</th><th>Confidence</th></tr></thead><tbody>${state.pastPredictions.predictions.filter(r=>r.coach_code===state.selectedCoach).slice(-20).reverse().map(r=>`<tr><td>${new Date(r.predicted_at).toLocaleString()}</td><td>${new Date(r.target_at).toLocaleTimeString()}</td><td>${r.predicted_count}</td><td>${r.actual_count}</td><td>${r.absolute_error}</td><td>${Math.round(r.confidence*100)}%</td></tr>`).join("")||`<tr><td colspan="6">No completed windows for this coach yet.</td></tr>`}</tbody></table></div></div>`:`<div class="notice">No completed +15 minute prediction windows yet. Keep a camera or simulated producer running so saved history can be backtested.</div>`}
      <h3 style="margin:18px 0 8px">Recorded actual history</h3>${trendChart(state.history)}<div class="table-wrap"><table><thead><tr><th>Captured</th><th>Coach</th><th>Actual count</th><th>Occupancy</th><th>Data source</th></tr></thead><tbody>${state.history.slice(-15).reverse().map(r=>`<tr><td>${new Date(r.captured_at).toLocaleString()}</td><td>${esc(r.coach_code)}</td><td>${r.count}</td><td>${r.occupancy_pct}%</td><td>${esc(r.source)}</td></tr>`).join("")||`<tr><td colspan="5" class="muted">No historical camera samples yet. The initial seeded counts are estimates, not historical observations.</td></tr>`}</tbody></table></div>`}
    </div>`;
  if (page === "My Journey") return `${pageHead(page,"Your saved train and coach preferences.")}<div class="grid two"><div class="card"><h2>Journey details</h2><div class="field"><label>Train</label>${trainPicker()}</div><div class="field"><label>Preferred coach</label><select class="select" name="coach_code">${selectOptions(train?.coaches||[],state.selectedCoach,c=>c.code,c=>c.code)}</select></div><p class="muted small">${esc(train?.origin)} → ${esc(train?.destination)} · ${train?.stops?.length||0} scheduled stops</p><button class="button" data-action="save-journey">Save journey</button></div><div class="card"><h2>Journey status</h2>${selected?coachCards({...train,coaches:[selected]},false):`<div class="empty">Select a coach.</div>`}</div></div>`;
  if (page === "Live Crowd") return `${pageHead(page,"Simple coach-wise occupancy. No camera footage or detector logs are shown.")}${metrics(train)}${coachCards(train)}`;
  if (page === "AI Prediction") return `${pageHead(page,"Current occupancy and +15, +30 and +60 minute trend estimates.",`<div class="toolbar"><select class="select" name="coach_code">${selectOptions(train?.coaches||[],state.selectedCoach,c=>c.code,c=>c.code)}</select></div>`)}${predictionsPage(train)}`;
  if (page === "Route Insights") return `${pageHead(page,"Estimated boarding, deboarding and net crowd change by station.")}${routePanel(train)}`;
  if (page === "Notifications") return `${pageHead(page,"Passenger-friendly crowd warnings and your watched-coach alerts.")}<div class="card"><h2>Watched coaches</h2>${passengerNotificationFeed()}</div><div class="card" style="margin-top:16px"><h2>Train crowd alerts</h2>${alertFeed(state.alerts.filter(a=>a.status!=="resolved"))}</div>`;
  if (page === "Feedback") return `${pageHead(page,"Help improve occupancy estimates by reporting what you see.")}<div class="card"><form id="feedback-form"><div class="form-row"><div class="field"><label>Train</label>${trainPicker()}</div><div class="field"><label>Coach</label><select class="select" name="coach_code">${selectOptions(train?.coaches||[],state.selectedCoach,c=>c.code,c=>c.code)}</select></div></div><div class="field"><label>How accurate was the crowd estimate?</label><div class="feedback-buttons">${["Higher than shown","Lower than shown","Approximately correct"].map(r=>`<label class="pill"><input type="radio" name="rating" value="${r}" required>${r}</label>`).join("")}</div></div><div class="field"><label>Optional comment</label><textarea class="textarea" name="comment"></textarea></div><button class="button">Send feedback</button></form></div>`;
  return `${pageHead(page,"Your TriNetra passenger profile.")}<div class="card"><div class="avatar">${esc(state.user.display_name.slice(0,1))}</div><h2 style="margin-top:12px">${esc(state.user.display_name)}</h2><p class="muted">${esc(state.user.username)} · Passenger</p><p class="small muted">Local account · saved journey ${esc(state.trainNumber)} / ${esc(state.selectedCoach)}</p><button class="button secondary" data-action="logout">Sign out</button></div>`;
}
function render() {
  if (!state.token || !state.user) return renderLogin();
  const train = selectedTrain();
  const content = state.user.role === "Admin" ? adminPage(state.page,train)
    : state.user.role === "Staff" ? staffPage(state.page,train) : passengerPage(state.page,train);
  shell(content);
  if (state.user.role === "Admin" && ["Live Monitoring","Camera Management"].includes(state.page)) loadFrame();
  setConnectionLabel(state.socket?.readyState === WebSocket.OPEN ? "Live updates" : "Polling fallback");
}
function setConnectionLabel(text) {
  const el=document.querySelector("#connection-label");
  if(el){el.textContent=text;el.closest(".live-indicator")?.classList.toggle("connected",text==="Live updates");}
}
function scenarioPageActive() {
  return state.user?.role==="Admin"
    ?["AI Crowd Prediction","Route & Station Analytics"].includes(state.page)
    :state.user?.role==="Staff"&&["Station Crowd","Passenger Flow"].includes(state.page);
}
async function loadScenario(renderAfter=false) {
  if(!scenarioPageActive()||!state.token||state.trainNumber==="all")return;
  const trainNumber=state.trainNumber, scenarioKey=state.scenarioKey;
  try{
    const result=await api(`/api/scenarios/${encodeURIComponent(trainNumber)}?scenario=${encodeURIComponent(scenarioKey)}`);
    if(state.trainNumber!==trainNumber||state.scenarioKey!==scenarioKey)return;
    state.scenario=result;
    state.scenarioTrainNumber=trainNumber;
    state.scenarioError="";
  }catch(error){if(state.trainNumber===trainNumber&&state.scenarioKey===scenarioKey)state.scenarioError=error.message;}
  if(renderAfter&&scenarioPageActive()&&state.trainNumber===trainNumber&&state.scenarioKey===scenarioKey)render();
}
function scheduleScenarioRefresh() {
  if(!scenarioPageActive())return;
  clearTimeout(state.scenarioRefreshTimer);
  state.scenarioRefreshTimer=setTimeout(()=>loadScenario(true),500);
}
async function api(path, options = {}) {
  const headers = {...(options.headers||{})};
  if (state.token) headers.Authorization=`Bearer ${state.token}`;
  if (options.body && !(options.body instanceof FormData)) headers["Content-Type"]="application/json";
  const response = await fetch(path,{...options,headers});
  if (!response.ok) {
    const body=await response.json().catch(()=>({}));
    if(response.status===401 && state.token){logout(false);renderLogin("Your session expired. Please sign in.");}
    throw new Error(body.detail||`Request failed (${response.status})`);
  }
  if(response.status===204) return null;
  const type=response.headers.get("content-type")||"";
  return type.includes("application/json")?response.json():response;
}
function toast(message) {
  const existing=document.querySelector(".toast"); if(existing) existing.remove();
  const el=document.createElement("div");el.className="toast";el.textContent=message;document.body.appendChild(el);
  setTimeout(()=>el.remove(),3600);
}
async function loadData(shouldRender = true) {
  if (!state.token) return;
  try {
    const allAdminTrains=state.user.role==="Admin"&&state.trainNumber==="all";
    const livePath=allAdminTrains?"/api/live"
      :`/api/live?train_number=${encodeURIComponent(state.trainNumber)}`;
    const [trains, live] = await Promise.all([api("/api/trains"),api(livePath)]);
    state.trains=trains;
    if(!allAdminTrains&&!state.trainNumber){
      state.trainNumber=live.trains[0]?.number||trains[0]?.number||"12345";
    }
    state.alerts=live.alerts;
    const codes=selectedTrain()?.coaches.map(c=>c.code)||[];
    if(!codes.includes(state.selectedCoach)) state.selectedCoach=codes[0]||"S1";
    const needsHistory = state.page === "History" || state.page === "AI Crowd Prediction"
      || state.page === "Historical Analytics" || (state.page === "Home" && state.journeyMode === "past");
    if(needsHistory&&selectedTrain()&&(Date.now()-state.historyFetchedAt>10000)){
      state.history=await api(`/api/history?train_number=${encodeURIComponent(state.trainNumber)}&limit=100`);
      if(state.user.role==="Passenger" && state.page==="Home"){
        state.pastPredictions=await api(`/api/history/predictions?train_number=${encodeURIComponent(state.trainNumber)}&horizon_minutes=15`);
      }
      if(state.user.role==="Admin" && state.page==="Historical Analytics"){
        state.pastPredictions=await api(`/api/history/predictions?train_number=${encodeURIComponent(state.trainNumber)}&horizon_minutes=15`);
      }
      state.historyFetchedAt=Date.now();
    }
    if(state.user.role==="Passenger"&&Date.now()-state.viewDataFetchedAt>10000){
      const [watches,notifications]=await Promise.all([api("/api/watches"),api("/api/notifications")]);
      state.watches=watches;state.notifications=notifications;
      state.viewDataFetchedAt=Date.now();
    }
    if(state.user.role!=="Passenger" && Date.now()-state.viewDataFetchedAt>10000){
      const tasks=[];
      if(state.user.role==="Staff"||state.user.role==="Admin") tasks.push(api("/api/incidents").then(v=>state.incidents=v));
      if(state.trainNumber!=="all")tasks.push(api(`/api/notes?train_number=${state.trainNumber}`).then(v=>state.notes=v));
      if(state.user.role==="Staff"||state.user.role==="Admin") tasks.push(api("/api/duties").then(v=>state.duties=v));
      if(state.user.role==="Admin") tasks.push(api("/api/cameras").then(v=>state.cameras=v),api("/api/feedback").then(v=>state.feedback=v),api("/api/users").then(v=>state.users=v),api("/api/analytics").then(v=>state.analytics=v));
      await Promise.all(tasks);
      state.viewDataFetchedAt=Date.now();
    }
    if(scenarioPageActive()&&(state.scenarioTrainNumber!==state.trainNumber||!state.scenario)){
      await loadScenario(false);
    }
    if(shouldRender&&!state.cameraStream) render();
  } catch(error) {
    if(shouldRender) toast(error.message);
    else throw error;
  }
}
function connectSocket() {
  if (!state.token) return;
  if(state.socket) state.socket.close();
  const protocol=location.protocol==="https:"?"wss:":"ws:";
  const socket=new WebSocket(`${protocol}//${location.host}/ws/live?token=${encodeURIComponent(state.token)}`);
  state.socket=socket;
  socket.addEventListener("open",()=>{setConnectionLabel("Live updates");socket.send("subscribe");});
  socket.addEventListener("message",async(event)=>{
    try {
      const message=JSON.parse(event.data);
      if(message.type==="telemetry"){
        const train=state.trains.find(item=>item.number===message.train_number);
        const coach=train?.coaches.find(item=>item.code===message.coach.code);
        if(coach)Object.assign(coach,message.coach);
        state.livePulseCoach=`${message.train_number}:${message.coach.code}`;
        clearTimeout(state.livePulseTimer);
        state.livePulseTimer=setTimeout(()=>{
          state.livePulseCoach="";
          if(!state.cameraStream&&!document.activeElement?.matches("input,select,textarea"))render();
        },850);
        if(train){
          train.occupancy=train.coaches.reduce((sum,item)=>sum+item.count,0);
          train.capacity=train.coaches.reduce((sum,item)=>sum+item.capacity,0);
          train.occupancy_pct=Number((train.occupancy/Math.max(train.capacity,1)*100).toFixed(1));
          train.status=train.occupancy_pct>100?"Overcrowded":train.occupancy_pct>75?"High":train.occupancy_pct>50?"Moderate":"Low";
        }
        if(message.active_alert){
          const index=state.alerts.findIndex(item=>item.id===message.active_alert.id);
          const previous=state.alerts[index];
          const value={...previous,...message.active_alert,
            assigned_to:message.active_alert.assigned_to??previous?.assigned_to,
            action_notes:message.active_alert.action_notes??previous?.action_notes};
          if(index>=0)state.alerts[index]=value;else state.alerts.unshift(value);
        }
        scheduleScenarioRefresh();
        if(!state.cameraStream&&!document.activeElement?.matches("input,select,textarea"))render();
      }else if(message.type==="alert"){
        const index=state.alerts.findIndex(item=>item.id===message.alert.id);
        if(message.alert.status==="resolved"){if(index>=0)state.alerts.splice(index,1);}
        else if(index>=0)state.alerts[index]={...state.alerts[index],...message.alert};
        else state.alerts.unshift(message.alert);
        if(!state.cameraStream&&!document.activeElement?.matches("input,select,textarea"))render();
      }else if(message.type==="notification"){
        const notification=message.notification;
        if(!state.notifications.some(item=>item.id===notification.id)){
          state.notifications.unshift(notification);
          toast(notification.message);
          if(!document.activeElement?.matches("input,select,textarea"))render();
        }
      }
    }catch(error){console.error("Live update handling failed",error);}
  });
  socket.addEventListener("close",()=>setConnectionLabel("Polling fallback"));
  socket.addEventListener("error",()=>setConnectionLabel("Polling fallback"));
  clearInterval(state.poller);
  state.poller=setInterval(()=>{if(state.socket?.readyState!==WebSocket.OPEN)loadData(true);},2500);
  clearInterval(state.heartbeat);
  state.heartbeat=setInterval(()=>{if(state.socket?.readyState===WebSocket.OPEN)state.socket.send("ping");},25000);
}
function logout(show = true) {
  stopBrowserCamera(false);
  localStorage.removeItem("tri-token");localStorage.removeItem("tri-user");
  state.token=null;state.user=null;state.socket?.close();clearInterval(state.poller);
  clearInterval(state.heartbeat);
  state.viewDataFetchedAt=0;state.historyFetchedAt=0;state.trains=[];state.alerts=[];
  state.authMode="signin";
  if(show) renderLogin();
}
async function loadFrame() {
  const selectedCameraId=document.querySelector('[name="camera_id"]')?.value;
  const camera=state.cameras.find(item=>String(item.id)===String(selectedCameraId))
    ||state.cameras.find(c=>c.train_number===state.trainNumber&&c.coach_code===state.selectedCoach);
  const target=document.querySelector("#camera-preview");
  if(!camera||!target)return;
  try {
    const data=await api(`/api/cameras/${camera.id}/frame`);
    if(!document.body.contains(target))return;
    target.innerHTML=data.frame_jpeg?`<img alt="Annotated ${esc(state.selectedCoach)} camera preview" src="data:image/jpeg;base64,${data.frame_jpeg}">`:`<span>No annotated frame has arrived for this coach</span>`;
  }catch(error){target.innerHTML=`<span>${esc(error.message)}</span>`;}
}
function cameraStatus(message, failed = false) {
  const status=document.querySelector("#camera-capture-status");
  if(status){status.textContent=message;status.classList.toggle("error",failed);}
}
async function sendBrowserCameraFrame(cameraId) {
  const video=document.querySelector("#browser-camera-video");
  if(!state.cameraStream||state.cameraCaptureBusy||!video?.videoWidth)return;
  state.cameraCaptureBusy=true;
  try{
    const scale=Math.min(1,800/video.videoWidth);
    const canvas=document.createElement("canvas");
    canvas.width=Math.round(video.videoWidth*scale);canvas.height=Math.round(video.videoHeight*scale);
    canvas.getContext("2d").drawImage(video,0,0,canvas.width,canvas.height);
    const frame_jpeg=canvas.toDataURL("image/jpeg",0.68).split(",",2)[1];
    const result=await api(`/api/cameras/${cameraId}/capture`,{method:"POST",body:JSON.stringify({frame_jpeg})});
    const coach=result.coach;
    cameraStatus(`Live · ${coach.count} people detected · ${coach.occupancy_pct}% occupied · ${new Date().toLocaleTimeString()}`);
  }catch(error){cameraStatus(error.message,true);}
  finally{state.cameraCaptureBusy=false;}
}
async function startBrowserCamera() {
  if(state.cameraStream||state.cameraStarting)return;
  const camera=state.cameras.find(item=>String(item.id)===String(document.querySelector('[name="camera_id"]')?.value));
  if(!camera)throw new Error("Choose a configured camera before starting.");
  if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia){
    throw new Error("This page cannot access a webcam over an insecure LAN address. Open TriNetra on localhost, enable HTTPS, or run the camera producer on this device.");
  }
  stopBrowserCamera(false);
  const requestId=++state.cameraRequestId;
  state.cameraStarting=true;
  try{
    const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"},width:{ideal:800},height:{ideal:600}},audio:false});
    if(requestId!==state.cameraRequestId){stream.getTracks().forEach(track=>track.stop());return;}
    state.cameraStream=stream;
    const video=document.querySelector("#browser-camera-video");
    if(!video)throw new Error("Camera preview is unavailable. Reopen Camera Management and try again.");
    video.srcObject=stream;
    await video.play();
    cameraStatus("Camera connected. Sending live frames for person detection…");
    await sendBrowserCameraFrame(camera.id);
    state.cameraCaptureTimer=setInterval(()=>sendBrowserCameraFrame(camera.id),1800);
  }catch(error){
    if(requestId===state.cameraRequestId)stopBrowserCamera(false);
    throw error;
  }finally{
    if(requestId===state.cameraRequestId)state.cameraStarting=false;
  }
}
function stopBrowserCamera(showStatus = true) {
  state.cameraRequestId++;state.cameraStarting=false;
  clearInterval(state.cameraCaptureTimer);state.cameraCaptureTimer=null;
  if(state.cameraStream)state.cameraStream.getTracks().forEach(track=>track.stop());
  state.cameraStream=null;
  const video=document.querySelector("#browser-camera-video");
  if(video){video.pause();video.srcObject=null;}
  if(showStatus)cameraStatus("Camera stopped.");
}
async function onLogin(form) {
  const data=Object.fromEntries(new FormData(form));
  try {
    data.username=data.username.trim();
    const result=await api("/api/auth/login",{method:"POST",body:JSON.stringify(data)});
    await completeLogin(result);
  } catch(error){logout(false);state.authMode="signin";renderLogin(error.message);}
}
async function completeLogin(result) {
  state.token=result.access_token;state.user=result.user;
  localStorage.setItem("tri-token",state.token);localStorage.setItem("tri-user",JSON.stringify(state.user));
  state.page=state.user.role==="Admin"?"Overview":state.user.role==="Staff"?"My Dashboard":"Home";
  state.trainNumber=state.user.role==="Admin"?"all"
    :state.user.assigned_train||localStorage.getItem("tri-train")||"12345";
  state.viewDataFetchedAt=0;state.historyFetchedAt=0;state.scenario=null;state.scenarioTrainNumber="";
  state.authMode="signin";
  await loadData(false);connectSocket();render();
}
async function submitForm(form) {
  const data=Object.fromEntries(new FormData(form));
  try{
    if(form.id==="login-form") return onLogin(form);
    if(form.id==="signup-form"){
      data.username=data.username.trim();
      const result=await api("/api/auth/signup",{method:"POST",body:JSON.stringify(data)});
      await completeLogin(result);
      return;
    }
    if(form.id==="train-search"){
      const q=(data.query||"").trim().toLowerCase();
      const match=q?state.trains.find(t=>`${t.number} ${t.name} ${t.origin} ${t.destination}`.toLowerCase().includes(q)):selectedTrain();
      state.journeyDate=data.journey_date||state.journeyDate;
      if(match){state.trainNumber=match.number;state.searchMessage=`Showing ${match.number} · ${match.name}, ${match.origin} to ${match.destination} · ${new Date(`${state.journeyDate}T00:00:00`).toLocaleDateString()}.`;state.viewDataFetchedAt=0;state.historyFetchedAt=0;await loadData();}
      else {state.searchMessage="No matching train found in the monitored network.";render();}
      return;
    }
    if(form.id==="feedback-form"){await api("/api/feedback",{method:"POST",body:JSON.stringify(data)});toast("Thanks — your feedback was saved.");}
    if(form.id==="incident-form"){await api("/api/incidents",{method:"POST",body:JSON.stringify(data)});toast("Incident report submitted.");}
    if(form.id==="note-form"){await api("/api/notes",{method:"POST",body:JSON.stringify(data)});toast("Control-room note saved.");}
    if(form.id==="camera-form"){
      const id=data.camera_id;delete data.camera_id;
      data.enabled=data.enabled==="true";
      try{data.roi=JSON.parse(data.roi);}catch{throw new Error("ROI must be valid JSON point pairs.");}
      await api(`/api/cameras/${id}`,{method:"PATCH",body:JSON.stringify(data)});toast("Camera configuration saved.");
    }
    if(form.id==="train-form"){
      data.coach_codes=data.coach_codes.split(",").map(code=>code.trim()).filter(Boolean);
      data.route_stations=data.route_stations.split(",").map(station=>station.trim()).filter(Boolean);
      const created=await api("/api/trains",{method:"POST",body:JSON.stringify(data)});
      state.trainNumber=created.number;state.selectedCoach=created.coaches[0]?.code||"C1";
      toast(`${created.number} · ${created.name} added to monitored routes.`);
    }
    if(form.id==="user-form"){
      data.assigned_train=data.assigned_train||null;
      data.assigned_station=data.assigned_station||null;
      await api("/api/users",{method:"POST",body:JSON.stringify(data)});toast("Account created.");
    }
    if(form.dataset.userForm){
      data.active=data.active==="true";
      if(!data.password)delete data.password;
      await api(`/api/users/${form.dataset.userForm}`,{method:"PATCH",body:JSON.stringify(data)});toast("Account updated.");
    }
    if(form.id==="duty-form"){await api("/api/duties",{method:"POST",body:JSON.stringify(data)});toast("Staff duty assigned.");}
    if(form.dataset.alertForm){
      await api(`/api/alerts/${form.dataset.alertForm}`,{method:"PATCH",body:JSON.stringify({status:form.dataset.status||"assigned",action_notes:data.notes||""})});toast("Alert action saved.");
    }
    if(form.dataset.incidentForm){await api(`/api/incidents/${form.dataset.incidentForm}`,{method:"PATCH",body:JSON.stringify(data)});toast("Incident updated.");}
    state.viewDataFetchedAt=0;state.historyFetchedAt=0;
    await loadData();
  }catch(error){
    if(form.id==="signup-form"){logout(false);state.authMode="signup";renderLogin(error.message);return;}
    toast(error.message);
  }
}
document.addEventListener("submit",(event)=>{
  const form=event.target.closest("form");if(!form)return;event.preventDefault();submitForm(form);
});
document.addEventListener("change",async(event)=>{
  const target=event.target;
  if(target.name==="scenario"){state.scenarioKey=target.value;state.scenario=null;await loadScenario(true);}
  if(target.name==="node-coach"){stopCameraNode(false);state.cameraNodeCoach=target.value;renderCameraNode();}
  if(target.name==="train_number"){state.trainNumber=target.value;state.page==="Home"&&(state.searchMessage="");state.viewDataFetchedAt=0;state.historyFetchedAt=0;await loadData();}
  if(target.name==="coach_code"){state.selectedCoach=target.value;render();}
  if(target.name==="camera_id"){stopBrowserCamera(false);render();}
  if(target.type==="radio"&&target.name==="rating")target.closest(".feedback-buttons").querySelectorAll(".pill").forEach(label=>label.style.outline=label.contains(target)?"2px solid #276ef1":"");
});
document.addEventListener("click",async(event)=>{
  const btn=event.target.closest("[data-action]");if(!btn)return;
  const action=btn.dataset.action;
  try{
    if(action==="auth-mode"){state.authMode=btn.dataset.mode;renderLogin();return;}
    else if(action==="navigate"){stopBrowserCamera(false);state.page=btn.dataset.page;await loadData(false);render();}
    else if(action==="logout")logout();
    else if(action==="choose-train"){
      state.trainNumber=btn.dataset.train;state.viewDataFetchedAt=0;state.historyFetchedAt=0;
      await loadData(false);render();
    }
    else if(action==="select-coach"){
      state.selectedCoach=btn.dataset.coach;localStorage.setItem("tri-coach",state.selectedCoach);render();
    }
    else if(action==="demo-login"){
      const form=document.querySelector("#login-form");
      form.elements.username.value=btn.dataset.username;
      form.elements.password.value=btn.dataset.password;
      await onLogin(form);
    }
    else if(action==="generate-camera-link"){
      const trainNumber=document.querySelector('[name="camera-node-train"]')?.value;
      if(!trainNumber)throw new Error("Select a train with an enabled camera.");
      state.cameraNodeInvite=await api("/api/camera-node/session",{method:"POST",body:JSON.stringify({train_number:trainNumber})});
      render();
    }
    else if(action==="copy-camera-link"){
      const url=state.cameraNodeInvite?.url;
      if(!url)throw new Error("Generate a camera link first.");
      if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(url);
      else {const input=document.querySelector("#camera-node-url");input?.select();document.execCommand("copy");}
      toast("Camera link copied.");
    }
    else if(action==="watch-coach"){
      const result=await api(`/api/watches/${encodeURIComponent(btn.dataset.train)}/${encodeURIComponent(btn.dataset.coach)}`,{
        method:"PUT",body:JSON.stringify({enabled:btn.dataset.enabled==="true"}),
      });
      const index=state.watches.findIndex(item=>item.train_number===result.train_number&&item.coach_code===result.coach_code);
      if(index>=0)state.watches[index]=result;else state.watches.push(result);
      render();
    }
    else if(action==="mark-notification-read"){
      const item=await api(`/api/notifications/${btn.dataset.id}/read`,{method:"PATCH"});
      const index=state.notifications.findIndex(entry=>entry.id===item.id);
      if(index>=0)state.notifications[index]=item;
      render();
    }
    else if(action==="start-camera-node")await startCameraNode();
    else if(action==="stop-camera-node")stopCameraNode();
    else if(action==="start-browser-camera"){
      try{await startBrowserCamera();}
      catch(error){cameraStatus(error.message,true);toast(error.message);}
    }
    else if(action==="stop-browser-camera")stopBrowserCamera();
    else if(action==="journey-mode"){state.journeyMode=btn.dataset.mode;await loadData(false);render();}
    else if(action==="refresh"){state.viewDataFetchedAt=0;state.historyFetchedAt=0;await loadData();toast("Live data refreshed.");}
    else if(action==="frame-refresh")await loadFrame();
    else if(action==="save-journey"){localStorage.setItem("tri-train",state.trainNumber);localStorage.setItem("tri-coach",state.selectedCoach);toast("Journey preferences saved.");}
    else if(action==="export-csv"){
      const response=await api(`/api/export.csv?train_number=${encodeURIComponent(state.trainNumber)}`);
      const url=URL.createObjectURL(await response.blob());
      const link=document.createElement("a");link.href=url;link.download=`trinetra-${state.trainNumber}-history.csv`;link.click();URL.revokeObjectURL(url);
    }
    else if(action==="alert-status"){
      const form=document.querySelector(`[data-alert-form="${btn.dataset.id}"]`);
      if(btn.dataset.status==="assigned"){form.style.display="flex";form.dataset.status="assigned";form.dataset.alertForm=btn.dataset.id;}
      else {await api(`/api/alerts/${btn.dataset.id}`,{method:"PATCH",body:JSON.stringify({status:"resolved",action_notes:"Resolved from the operations dashboard."})});await loadData();}
    }else if(action==="save-capacity"){
      const input=document.querySelector(`[data-capacity="${btn.dataset.coach}"]`);
      await api(`/api/coaches/${state.trainNumber}/${btn.dataset.coach}`,{method:"PATCH",body:JSON.stringify({capacity:Number(input.value)})});toast("Coach capacity updated.");await loadData();
    }else if(action==="save-flow"){
      const sequence=btn.dataset.sequence;
      const boarding=Number(document.querySelector(`[data-flow="${sequence}"][data-field="boarding"]`).value);
      const deboarding=Number(document.querySelector(`[data-flow="${sequence}"][data-field="deboarding"]`).value);
      await api(`/api/trains/${state.trainNumber}/stops/${sequence}/flow`,{method:"PATCH",body:JSON.stringify({boarding,deboarding})});
      toast("Station passenger flow updated.");await loadData();
    }
  }catch(error){toast(error.message);}
});
window.addEventListener("pagehide",()=>{stopBrowserCamera(false);stopCameraNode(false);});
async function boot(){
  if(location.pathname==="/camera-node"){await bootCameraNode();return;}
  state.trainNumber=localStorage.getItem("tri-train")||state.trainNumber;
  state.selectedCoach=localStorage.getItem("tri-coach")||state.selectedCoach;
  if(!state.token||!state.user){renderLogin();return;}
  try{
    state.user=await api("/api/auth/me");
    localStorage.setItem("tri-user",JSON.stringify(state.user));
    state.page=state.user.role==="Admin"?"Overview":state.user.role==="Staff"?"My Dashboard":"Home";
    state.trainNumber=state.user.role==="Admin"?"all"
      :state.user.assigned_train||localStorage.getItem("tri-train")||"12345";
    await loadData(false);connectSocket();render();
  }catch(error){logout(false);renderLogin(`Could not restore your session: ${error.message}`);}
}
boot();
