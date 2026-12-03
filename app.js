/* ============================================================
   현아님 비서실 — 화면 로직 (모던 카드형 UI)
   데이터 계층은 store.js 를 그대로 사용합니다.
   ============================================================ */

import { createStore, PEOPLE, ROOMS, getMe, setMe, isReservedMemoTitle, parseBriefingDate } from "./store.js";

const CONFIG = window.PICKLE_OFFICE || {};

/* 사용량 추정치가 담기는 예약 메모 제목 — 메모 탭에는 보이지 않는다 */
const USAGE_TITLE = "__usage__";
const USAGE_RESET_HOUR = 4; // 매일 04:00 (KST) 리셋 기준

/* 소설 탭이 읽는 예약 메모 제목 — 메모 탭에는 보이지 않는다
   __novel__status             : 진행상황 (현재 단계·완료 회차·다음 할 일)
   __novel__prompt_latest      : 최근 지시문
   __novel__prompt_YYYY-MM-DD  : 날짜별 지난 지시문 */
const NOVEL_PREFIX = "__novel__";
const NOVEL_STATUS_TITLE = "__novel__status";
const NOVEL_LATEST_TITLE = "__novel__prompt_latest";
const NOVEL_PROMPT_PREFIX = "__novel__prompt_";

/* ---------------- 상태 ---------------- */

const state = {
  view: "map",
  room: "대회의실",
  filter: "전체",
  data: { agents: [], messages: [], tasks: [], memos: [] },
  me: getMe(),
  editingTask: null,
  editingMemo: null,
  briefingDate: null,
  briefingSections: []
};

let store = null;
let roomMessages = [];
let novelPromptCopyText = ""; // 최근 지시문 카드의 복사 대상 (렌더 시 채움)

/* ---------------- 유틸 ---------------- */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.prototype.slice.call(root.querySelectorAll(sel));

function esc(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtTime(value) {
  const d = new Date(value);
  if (isNaN(d)) return "";
  return new Intl.DateTimeFormat("ko-KR", { hour: "numeric", minute: "2-digit", hour12: true }).format(d);
}

function fmtDate(value) {
  const d = new Date(value);
  if (isNaN(d)) return "";
  return new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "long", day: "numeric", weekday: "short" }).format(d);
}

function fmtRelative(value) {
  const d = new Date(value);
  if (isNaN(d)) return "–";
  const diff = Date.now() - d.getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return "방금 전";
  if (min < 60) return min + "분 전";
  const hour = Math.floor(min / 60);
  if (hour < 24) return hour + "시간 전";
  const day = Math.floor(hour / 24);
  if (day === 1) return "어제";
  if (day < 7) return day + "일 전";
  return new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric" }).format(d);
}

function raf(fn) {
  if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(fn);
  else setTimeout(fn, 0);
}

function scrollToTop() {
  try {
    window.scrollTo({ top: 0, behavior: "smooth" });
  } catch (err) {
    /* 스크롤을 지원하지 않는 환경 */
  }
}

/* ---------------- 아바타 ---------------- */

function fallbackAvatar(name) {
  const palette = {
    "현아": ["#fde7ee", "현", "#b83f61"],
    "오이": ["#efe9ff", "오", "#5b41c9"],
    "재현비서": ["#e2f6f0", "재", "#0d6d5f"]
  };
  const item = palette[name] || ["#eef2f8", "?", "#4b5866"];
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
    '<circle cx="32" cy="32" r="32" fill="' + item[0] + '"/>' +
    '<text x="32" y="43" font-size="27" text-anchor="middle" fill="' + item[2] + '" font-family="-apple-system,Segoe UI,sans-serif" font-weight="700">' + item[1] + "</text>" +
    "</svg>";
  return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
}
window.__avatarFallback = fallbackAvatar;

function avatarSrc(name) {
  const p = PEOPLE[name];
  return p ? p.avatar : fallbackAvatar(name);
}

function avatarHtml(name, className) {
  return (
    '<img class="' + className + '" src="' + avatarSrc(name) + '" alt="' + esc(name) + '" loading="lazy" data-name="' + esc(name) + '" ' +
    'onerror="this.onerror=null;this.src=window.__avatarFallback(this.dataset.name)" />'
  );
}

function toast(text) {
  const el = $("#toast");
  if (!el) return;
  el.textContent = text;
  el.classList.add("is-visible");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove("is-visible"), 2600);
}

/* ---------------- 복사 ---------------- */

function legacyCopy(value) {
  const area = document.createElement("textarea");
  area.value = value;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.top = "-2000px";
  area.style.left = "0";
  area.style.opacity = "0";
  document.body.appendChild(area);
  let ok = false;
  try {
    area.select();
    area.setSelectionRange(0, value.length);
    ok = document.execCommand("copy");
  } catch (err) {
    ok = false;
  }
  document.body.removeChild(area);
  if (!ok) throw new Error("copy-unavailable");
  return true;
}

function copyText(value) {
  const text = String(value == null ? "" : value);
  if (!text) return Promise.reject(new Error("empty"));
  const clip = typeof navigator !== "undefined" ? navigator.clipboard : null;
  if (clip && typeof clip.writeText === "function") {
    return clip.writeText(text).catch(() => legacyCopy(text));
  }
  try {
    return Promise.resolve(legacyCopy(text));
  } catch (err) {
    return Promise.reject(err);
  }
}

async function copyAndToast(value, okMessage) {
  try {
    await copyText(value);
    toast(okMessage || "복사했어요");
    return true;
  } catch (err) {
    toast("복사하지 못했어요. 내용을 길게 눌러 선택해 주세요");
    return false;
  }
}

/* ---------------- 멘션 ---------------- */

function parseMentions(body) {
  const found = new Set();
  const re = /@(all|오이|재현비서)/g;
  let m;
  while ((m = re.exec(body)) !== null) found.add(m[1]);
  return Array.from(found);
}

function highlightMentions(text) {
  return esc(text).replace(/@(all|오이|재현비서)/g, '<span class="mention-tag">@$1</span>');
}

function senderClass(sender) {
  return sender === "오이" ? "sender-oi" : sender === "재현비서" ? "sender-jaehyeon" : "sender-hyeona";
}

/* ---------------- 사용량 게이지 (추정) ---------------- */

/* 마지막 04:00(KST) 리셋 시각을 실제 UTC Date로 돌려준다 */
function lastResetAt(now = new Date()) {
  const kst = new Date(now.getTime() + 9 * 3600 * 1000);
  const dayOffset = kst.getUTCHours() < USAGE_RESET_HOUR ? -1 : 0;
  const resetUtcMs = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate() + dayOffset, USAGE_RESET_HOUR, 0, 0) - 9 * 3600 * 1000;
  return new Date(resetUtcMs);
}

/* 예약 메모 하나에 담긴 사용량 JSON을 읽는다 */
function usageRaw() {
  const row = (state.data.memos || []).find((m) => String(m.title || "").trim() === USAGE_TITLE);
  if (!row || !row.body) return null;
  try {
    const parsed = JSON.parse(row.body);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch (err) {
    return null;
  }
}

/* 한 비서의 표시용 사용량 — 미확인/리셋 후 기록 없음까지 구분한다 */
function usageFor(agentId, raw = usageRaw()) {
  const entry = (raw && raw.agents && raw.agents[agentId]) || {};
  const total = Number(entry.total) > 0 ? Math.round(Number(entry.total)) : 4;
  const updated = entry.updated_at ? new Date(entry.updated_at) : null;
  const updatedOk = updated && !isNaN(updated.getTime());
  const stale = !updatedOk || updated.getTime() < lastResetAt().getTime();
  const known = entry.used !== null && entry.used !== undefined && !isNaN(Number(entry.used));
  const used = known ? Math.max(0, Math.min(total, Math.round(Number(entry.used)))) : 0;
  return {
    total: total,
    used: known ? used : 0,
    unknown: !known,
    stale: known && stale,
    memo: entry.memo || "",
    updated: updatedOk ? updated : null
  };
}

function usageText(usage) {
  if (usage.unknown) return "미확인";
  if (usage.stale) return "0/" + usage.total;
  return usage.used + "/" + usage.total;
}

function usageAria(agentName, usage) {
  if (usage.unknown) return agentName + " 사용량 추정 미확인";
  if (usage.stale) return agentName + " 사용량 추정, 04시 리셋 후 기록 없음, " + usage.total + "칸 중 0칸";
  return agentName + " 사용량 추정, " + usage.total + "칸 중 " + usage.used + "칸 사용";
}

function meterHtml(usage, aria) {
  const pct = usage.unknown ? 0 : Math.round((usage.used / Math.max(1, usage.total)) * 100);
  const cls = "meter" + (usage.unknown ? " is-unknown" : "") + (usage.stale ? " is-stale" : "");
  return (
    '<span class="' + cls + '" role="progressbar" aria-valuemin="0" aria-valuemax="' + usage.total + '" ' +
    'aria-valuenow="' + (usage.unknown ? 0 : usage.used) + '" aria-valuetext="' + esc(aria) + '">' +
    '<i style="width:' + pct + '%"></i></span>'
  );
}

function renderUsage() {
  const list = $("#usageList");
  if (!list) return;
  const raw = usageRaw();
  const agents = state.data.agents || [];
  const targets = [
    { id: "oi", name: ((agents.find((a) => a.id === "oi") || {}).name) || CONFIG.mainSecretary || "오이" },
    { id: "jaehyeon", name: ((agents.find((a) => a.id === "jaehyeon") || {}).name) || CONFIG.partnerSecretary || "재현비서" }
  ];

  list.innerHTML = targets
    .map((t) => {
      const usage = usageFor(t.id, raw);
      const aria = usageAria(t.name, usage);
      const tip = usage.unknown
        ? t.name + "는 다른 분의 계정이라 오이가 잔량을 알 수 없어요"
        : [usage.memo, usage.updated ? "기록 " + fmtRelative(usage.updated) : ""].filter(Boolean).join(" · ");
      const tag = usage.unknown
        ? '<span class="usage-tag">타인 계정</span>'
        : usage.stale
          ? '<span class="usage-tag">리셋 후 기록 없음</span>'
          : "";
      return (
        '<div class="usage-item" role="group" aria-label="' + esc(aria) + '" title="' + esc(tip) + '">' +
        '<span class="usage-name">' + esc(t.name) + "</span>" +
        meterHtml(usage, aria) +
        '<span class="usage-num' + (usage.unknown ? " is-unknown" : "") + '">' + esc(usageText(usage)) + "</span>" +
        tag +
        "</div>"
      );
    })
    .join("");
}

/* ---------------- 라우팅 ---------------- */

function goto(target) {
  if (!target) return;
  let view = target;
  let room = null;

  if (String(target).indexOf("room") === 0) {
    view = "room";
    const q = String(target).split("?")[1];
    if (q) {
      const params = new URLSearchParams(q);
      room = params.get("room");
    }
  }
  if (String(target).indexOf("briefings") === 0) {
    view = "briefings";
    const day = String(target).split("/")[1];
    if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) state.briefingDate = day;
  }
  if (room && ROOMS.indexOf(room) !== -1) state.room = room;
  state.view = view;

  const hash =
    view === "room"
      ? "#room/" + encodeURIComponent(state.room)
      : view === "briefings" && state.briefingDate
        ? "#briefings/" + state.briefingDate
        : "#" + view;
  if (location.hash !== hash) history.replaceState(null, "", hash);

  applyView();
  scrollToTop();
  if (view === "room") {
    renderRoom();
    raf(scrollChatToEnd);
  }
  if (view === "briefings") renderBriefings();
  if (view === "novel") renderNovel();
}

function applyView() {
  document.body.dataset.view = state.view;
  let enteringRoom = false;
  $$(".view").forEach((el) => {
    const hide = el.dataset.view !== state.view;
    if (el.dataset.view === "room" && el.hidden && !hide) enteringRoom = true;
    el.hidden = hide;
  });
  $$(".tab-btn").forEach((el) => {
    const active = el.dataset.view === state.view;
    el.classList.toggle("is-active", active);
    if (active) el.setAttribute("aria-current", "page");
    else el.removeAttribute("aria-current");
  });
  if (enteringRoom) raf(scrollChatToEnd);
}

function readHash() {
  const raw = decodeURIComponent(location.hash.replace(/^#/, ""));
  if (!raw) return;
  if (raw.indexOf("room") === 0) {
    const room = raw.split("/")[1];
    if (room && ROOMS.indexOf(room) !== -1) state.room = room;
    state.view = "room";
  } else if (raw.indexOf("briefings") === 0) {
    state.view = "briefings";
    const day = raw.split("/")[1];
    if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) state.briefingDate = day;
  } else if (["map", "tasks", "agents", "memos", "novel"].indexOf(raw) !== -1) {
    state.view = raw;
  }
}

/* ---------------- 렌더 ---------------- */

function render() {
  renderConnection();
  renderUsage();
  renderMap();
  renderRoom();
  renderTasks();
  renderBriefings();
  renderNovel();
  renderAgents();
  renderMemos();
  applyView();
}

function renderConnection() {
  const badge = $("#connectionBadge");
  if (!badge) return;
  const text = $(".conn-text", badge);
  const footer = $("#footerMode");
  if (store && store.mode === "supabase") {
    badge.dataset.mode = "online";
    if (text) text.textContent = "실시간 연결";
    if (footer) footer.textContent = "실시간 연결 · 어느 기기에서든 같은 대화";
  } else {
    badge.dataset.mode = "local";
    if (text) text.textContent = "이 기기에서만";
    if (footer) footer.textContent = "로컬 모드 · 이 브라우저에만 저장됩니다";
  }
}

function agentsByRoom() {
  const byRoom = {};
  (state.data.agents || []).forEach((a) => {
    const room = ROOMS.indexOf(a.room) !== -1 ? a.room : "대회의실";
    if (!byRoom[room]) byRoom[room] = [];
    byRoom[room].push(a);
  });
  return byRoom;
}

function renderMap() {
  const agents = state.data.agents || [];
  const byRoom = agentsByRoom();

  $$(".room-occupants").forEach((el) => {
    const room = el.dataset.occupants;
    const list = byRoom[room] || [];
    if (!list.length) {
      el.innerHTML = '<span class="room-empty">비어 있음</span>';
      return;
    }
    el.innerHTML = list
      .map(
        (a) =>
          '<img src="' + avatarSrc(a.name) + '" alt="' + esc(a.name) + '" title="' + esc(a.name) + '" data-name="' + esc(a.name) +
          '" onerror="this.onerror=null;this.src=window.__avatarFallback(this.dataset.name)" />'
      )
      .join("");
  });

  $$(".room-hotspot").forEach((btn) => {
    btn.classList.toggle("is-current", btn.dataset.room === state.room && state.room !== "작업실");
  });

  const legend = $("#mapLegendAgents");
  if (legend) {
    legend.innerHTML = agents
      .map((a) => {
        const status = displayStatus(a);
        return (
          '<span class="legend-agent">' +
          avatarHtml(a.name, "legend-avatar") +
          "<b>" + esc(a.name) + "</b>" +
          '<span class="mini-status ' + status.cls + '">' + esc(status.label) + "</span>" +
          "</span>"
        );
      })
      .join("");
    if (!agents.length) legend.innerHTML = '<span class="room-empty">아직 등록된 비서가 없어요</span>';
  }

  const counts = {
    waiting: (state.data.tasks || []).filter((t) => t.status === "대기 중").length,
    doing: (state.data.tasks || []).filter((t) => t.status === "진행 중").length
  };
  const note = $("#mapLegendNote");
  if (note) {
    note.textContent = "작업실 · 대기 " + counts.waiting + "건 · 진행 " + counts.doing + "건 · 마지막 대화 " + lastMessageText();
  }

  const sel = $("#myRoomSelect");
  if (sel) {
    const me = agents.find((a) => a.name === state.me) || agents.find((a) => a.id === "hyeona");
    if (me && me.room && sel.value !== me.room) sel.value = me.room;
  }
}

function lastMessageText() {
  const msgs = state.data.messages || [];
  if (!msgs.length) return "없음";
  const last = msgs[msgs.length - 1];
  return fmtRelative(last.created_at) + " (" + last.sender + ")";
}

function displayStatus(agent) {
  const last = new Date(agent.last_seen || 0).getTime();
  const diff = Date.now() - last;
  if (diff < 6 * 60 * 1000) return { label: "온라인", cls: "online" };
  if (diff < 30 * 60 * 1000) return { label: "대기", cls: "waiting" };
  return { label: "오프라인", cls: "offline" };
}

/* ---------------- 회의실 ---------------- */

function renderRoom() {
  $$(".room-chip").forEach((chip) => {
    const active = chip.dataset.room === state.room;
    chip.classList.toggle("is-active", active);
    chip.setAttribute("aria-selected", active ? "true" : "false");
  });

  const list = $("#chatList");
  const empty = $("#chatEmpty");
  if (!list) return;

  const msgs = (state.data.messages || []).filter((m) => (m.room || "대회의실") === state.room);
  roomMessages = msgs;
  if (empty) empty.hidden = msgs.length > 0;

  let lastDate = "";
  const html = [];
  msgs.forEach((m, index) => {
    const dateLabel = fmtDate(m.created_at);
    if (dateLabel !== lastDate) {
      lastDate = dateLabel;
      html.push('<div class="chat-date">' + esc(dateLabel) + "</div>");
    }
    const mine = m.sender === state.me;
    html.push(
      '<div class="message ' + senderClass(m.sender) + (mine ? " is-mine" : "") + '">' +
        avatarHtml(m.sender, "message-avatar") +
        '<div class="message-body">' +
        '<div class="message-meta">' +
        "<b>" + esc(m.sender) + "</b>" +
        "<time datetime=\"" + esc(m.created_at || "") + "\">" + esc(fmtTime(m.created_at)) + "</time>" +
        '<button class="msg-copy" type="button" data-copy-msg="' + index + '" aria-label="이 메시지 복사" title="복사">' +
        '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M15 6.5V5.5A2 2 0 0 0 13 3.5H5.5a2 2 0 0 0-2 2V13a2 2 0 0 0 2 2h1"/></svg>' +
        "</button>" +
        "</div>" +
        '<div class="bubble">' + highlightMentions(m.body) + "</div>" +
        "</div></div>"
    );
  });

  const win = $("#chatWindow");
  const nearBottom = win ? win.scrollHeight - win.scrollTop - win.clientHeight < 140 : true;
  list.innerHTML = html.join("");
  if (win && nearBottom) win.scrollTop = win.scrollHeight;
}

function scrollChatToEnd() {
  const win = $("#chatWindow");
  if (!win) return;
  win.scrollTop = win.scrollHeight;
}

/* ---------------- 작업실 ---------------- */

function statusKey(status) {
  if (status === "진행 중") return "doing";
  if (status === "완료") return "done";
  return "waiting";
}

function nextStatus(status) {
  if (status === "대기 중") return "진행 중";
  if (status === "진행 중") return "완료";
  return "대기 중";
}

function nextStatusLabel(status) {
  if (status === "대기 중") return "▶ 진행 시작";
  if (status === "진행 중") return "✓ 완료로";
  return "↺ 대기로";
}

function taskCard(task) {
  const key = statusKey(task.status);
  const editing = state.editingTask === task.id;
  const result = task.result && String(task.result).trim()
    ? '<div class="task-result">' + esc(task.result) + "</div>"
    : "";

  const editBlock = editing
    ? '<form class="memo-edit" data-task-result="' + esc(task.id) + '">' +
        '<textarea name="result" rows="2" maxlength="400" placeholder="결과 요약을 적어 주세요">' + esc(task.result || "") + "</textarea>" +
        '<div class="task-actions">' +
        '<button class="btn btn-primary" type="submit">저장</button>' +
        '<button class="btn btn-ghost" type="button" data-cancel-task="' + esc(task.id) + '">취소</button>' +
        "</div></form>"
    : "";

  return (
    '<article class="task-card">' +
      '<div class="task-top">' +
      '<h3 class="task-title">' + esc(task.title) + "</h3>" +
      '<span class="status-pill status-' + key + '">' + esc(task.status || "대기 중") + "</span>" +
      "</div>" +
      (task.detail ? '<p class="task-detail">' + esc(task.detail) + "</p>" : "") +
      result +
      editBlock +
      '<div class="task-meta">' +
      '<span class="assignee">' + avatarHtml(task.assignee, "assignee-avatar") + esc(task.assignee || "–") + "</span>" +
      "<span>요청 " + esc(fmtRelative(task.requested_at)) + "</span>" +
      (task.updated_at && task.status === "완료" ? "<span>완료 " + esc(fmtRelative(task.updated_at)) + "</span>" : "") +
      "</div>" +
      '<div class="task-actions">' +
      '<button class="btn btn-ghost" type="button" data-task-next="' + esc(task.id) + '">' + nextStatusLabel(task.status) + "</button>" +
      '<button class="btn btn-ghost" type="button" data-task-result-edit="' + esc(task.id) + '">' + (task.result ? "결과 고치기" : "결과 적기") + "</button>" +
      '<button class="btn btn-ghost" type="button" data-copy-task="' + esc(task.id) + '">복사</button>' +
      '<button class="btn btn-ghost" type="button" data-task-delete="' + esc(task.id) + '">삭제</button>' +
      "</div>" +
      "</article>"
  );
}

function renderTasks() {
  const grid = $("#taskGrid");
  if (!grid) return;
  const tasks = state.data.tasks || [];
  const filtered = state.filter === "전체" ? tasks : tasks.filter((t) => t.status === state.filter);

  grid.innerHTML = filtered.map(taskCard).join("");

  const count = $("#taskCount");
  if (count) count.textContent = "전체 " + tasks.length + "건 · 보기 " + filtered.length + "건";

  const empty = $("#taskEmpty");
  if (empty) empty.hidden = filtered.length > 0;

  $$(".filter-chip").forEach((chip) => chip.classList.toggle("is-active", chip.dataset.filter === state.filter));
  $$(".chip-count").forEach((el) => {
    const key = el.dataset.count;
    el.textContent = String(key === "전체" ? tasks.length : tasks.filter((t) => t.status === key).length);
  });
}

/* ---------------- 비서현황 ---------------- */

function statusDetail(agent, status) {
  const raw = String(agent.status || "").trim();
  if (!raw || raw === status.label) return "";
  if (["온라인", "대기", "오프라인"].indexOf(raw) !== -1) return "";
  return " · " + raw;
}

function renderAgents() {
  const grid = $("#agentGrid");
  if (!grid) return;
  const agents = state.data.agents || [];

  grid.innerHTML = agents
    .map((a) => {
      const status = displayStatus(a);
      const openTasks = (state.data.tasks || []).filter((t) => t.assignee === a.name && t.status !== "완료").length;
      const hasUsage = a.id === "oi" || a.id === "jaehyeon";
      const usage = usageFor(a.id);
      const aria = usageAria(a.name, usage);
      const usageRow = hasUsage
        ? '<div class="agent-usage" role="group" aria-label="' + esc(aria) + '">' +
            '<span class="agent-usage-label">사용량(추정)</span>' +
            meterHtml(usage, aria) +
            '<span class="usage-num' + (usage.unknown ? " is-unknown" : "") + '">' + esc(usageText(usage)) + "</span>" +
            (usage.unknown
              ? '<span class="usage-tag">타인 계정</span>'
              : usage.stale
                ? '<span class="usage-tag">리셋 후 기록 없음</span>'
                : "") +
            "</div>"
        : "";

      return (
        '<article class="agent-card">' +
          '<div class="agent-head">' +
          avatarHtml(a.name, "agent-portrait") +
          "<div>" +
          '<h3 class="agent-name">' + esc(a.name) + "</h3>" +
          '<p class="agent-role">' + esc(a.role || "") + "</p>" +
          "</div></div>" +
          '<span class="agent-status ' + status.cls + '"><span class="dot" aria-hidden="true"></span>' + esc(status.label) + esc(statusDetail(a, status)) + "</span>" +
          '<div class="agent-facts">' +
          "<div><span>최근 확인</span><span>" + esc(fmtRelative(a.last_seen)) + "</span></div>" +
          "<div><span>지금 있는 방</span><span>" + esc(a.room || "–") + "</span></div>" +
          "<div><span>감시 주기</span><span>" + esc(a.watch_interval || "5분") + "</span></div>" +
          "<div><span>맡은 일</span><span>" + openTasks + "건 진행 중</span></div>" +
          "</div>" +
          usageRow +
          (usageRow ? '<p class="agent-usage-note">04시 리셋 · 추정치 · 실제 잔량은 앱 \'내 피클\' 탭</p>' : "") +
          '<div class="agent-actions">' +
          '<button class="btn btn-ghost" type="button" data-agent-touch="' + esc(a.id) + '">지금 확인함</button>' +
          (hasUsage
            ? '<button class="btn btn-ghost" type="button" data-agent-move="' + esc(a.id) + '">자리 옮기기</button>'
            : "") +
          "</div>" +
          "</article>"
      );
    })
    .join("");
}

/* ---------------- 메모 ---------------- */

function realMemos() {
  return (state.data.memos || []).filter((m) => !isReservedMemoTitle(m.title) && !isNovelMemoTitle(m.title));
}

function renderMemos() {
  const grid = $("#memoGrid");
  if (!grid) return;
  const memos = realMemos();
  const empty = $("#memoEmpty");
  if (empty) empty.hidden = memos.length > 0;

  grid.innerHTML = memos
    .map((m) => {
      if (state.editingMemo === m.id) {
        return (
          '<article class="memo-card">' +
            '<form class="memo-edit" data-memo-edit="' + esc(m.id) + '">' +
            '<input type="text" name="title" maxlength="60" value="' + esc(m.title || "") + '" placeholder="제목" />' +
            '<textarea name="body" rows="4" maxlength="1000" placeholder="내용">' + esc(m.body || "") + "</textarea>" +
            '<div class="memo-buttons">' +
            '<button class="btn btn-primary" type="submit">저장</button>' +
            '<button class="btn btn-ghost" type="button" data-memo-cancel="' + esc(m.id) + '">취소</button>' +
            "</div></form></article>"
        );
      }
      return (
        '<article class="memo-card">' +
          '<h3 class="memo-title">' + esc(m.title || "(제목 없음)") + "</h3>" +
          '<p class="memo-body">' + esc(m.body || "") + "</p>" +
          '<div class="memo-meta">' +
          '<span class="who">' + avatarHtml(m.author, "memo-avatar") + esc(m.author || "현아") + " · " + esc(fmtRelative(m.updated_at || m.created_at)) + "</span>" +
          '<span class="memo-buttons">' +
          '<button type="button" data-memo-edit-btn="' + esc(m.id) + '">고치기</button>' +
          '<button type="button" data-copy-memo="' + esc(m.id) + '">복사</button>' +
          '<button type="button" data-memo-delete="' + esc(m.id) + '">지우기</button>' +
          "</span></div></article>"
      );
    })
    .join("");
}

/* ---------------- 아침 브리핑 ---------------- */

/* Markdown-lite 한 줄 → 인라인 HTML (먼저 전부 이스케이프한 뒤 서식만 입힌다) */
function mdInline(text) {
  let s = esc(text);
  s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[\s(\u00b7])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>');
  return s;
}

/* 표 구분줄: | --- | :---: | 등 */
const MD_TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/;

function mdTableCells(line) {
  let s = String(line || "").trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) s = s.slice(0, -1);
  return s.split("|").map((c) => c.trim());
}

function isMdTableRow(line) {
  const s = String(line || "").trim();
  return s.indexOf("|") !== -1 && !/^```/.test(s);
}

function mdTableAlign(cell) {
  const c = String(cell || "").trim();
  const left = c.startsWith(":");
  const right = c.endsWith(":");
  if (left && right) return ' style="text-align:center"';
  if (right) return ' style="text-align:right"';
  return "";
}

function mdTableHtml(header, aligns, rows) {
  const th = header.map((c, i) => "<th" + (aligns[i] || "") + ">" + mdInline(c) + "</th>").join("");
  const tb = rows.length
    ? "<tbody>" +
      rows
        .map((r) => "<tr>" + header.map((_, i) => "<td" + (aligns[i] || "") + ">" + mdInline(r[i] == null ? "" : r[i]) + "</td>").join("") + "</tr>")
        .join("") +
      "</tbody>"
    : "";
  return '<div class="md-table"><table><thead><tr>' + th + "</tr></thead>" + tb + "</table></div>";
}

/* 브리핑 본문(Markdown-lite)을 문단·목록·인용·제목·표로 나눠 그린다 */
function renderBriefingMd(text) {
  const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
  const html = [];
  let para = [];
  let list = null;
  let quote = [];
  let pre = null;

  const flushPara = () => {
    if (para.length) {
      html.push("<p>" + para.map(mdInline).join("<br>") + "</p>");
      para = [];
    }
  };
  const flushChild = () => {
    if (list && list.child && list.child.items.length && list.items.length) {
      const last = list.items[list.items.length - 1];
      last.sub = '<ul class="sub-list">' + list.child.items.map((i) => "<li>" + i + "</li>").join("") + "</ul>";
      list.child = null;
    }
  };
  const flushList = () => {
    if (list) {
      flushChild();
      const attrs = list.tag === "ol" && list.start > 1 ? ' start="' + list.start + '"' : "";
      html.push(
        "<" + list.tag + attrs + ">" + list.items.map((i) => "<li>" + i.html + (i.sub || "") + "</li>").join("") + "</" + list.tag + ">"
      );
      list = null;
    }
  };
  const flushQuote = () => {
    if (quote.length) {
      html.push("<blockquote>" + quote.map(mdInline).join("<br>") + "</blockquote>");
      quote = [];
    }
  };
  const flushAll = () => {
    flushPara();
    flushList();
    flushQuote();
  };

  for (let li = 0; li < lines.length; li += 1) {
    const raw = lines[li];
    const line = raw.replace(/\s+$/, "");
    if (pre) {
      if (/^```/.test(line)) {
        html.push("<pre>" + esc(pre.join("\n")) + "</pre>");
        pre = null;
      } else pre.push(raw);
      continue;
    }
    if (/^```/.test(line)) {
      flushAll();
      pre = [];
      continue;
    }
    if (!line.trim()) {
      flushAll();
      continue;
    }
    /* 표: 머리줄 다음이 구분줄일 때만 표로 본다 */
    if (isMdTableRow(line) && li + 1 < lines.length && MD_TABLE_SEP.test(lines[li + 1])) {
      flushAll();
      const header = mdTableCells(line);
      const aligns = mdTableCells(lines[li + 1]).map(mdTableAlign);
      const rows = [];
      let j = li + 2;
      while (j < lines.length && isMdTableRow(lines[j]) && !MD_TABLE_SEP.test(lines[j])) {
        rows.push(mdTableCells(lines[j]));
        j += 1;
      }
      html.push(mdTableHtml(header, aligns, rows));
      li = j - 1;
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      flushAll();
      const lv = Math.min(6, h[1].length + 1);
      html.push("<h" + lv + ">" + mdInline(h[2]) + "</h" + lv + ">");
      continue;
    }
    if (/^([-*_])\1{2,}$/.test(line.trim())) {
      flushAll();
      html.push("<hr>");
      continue;
    }
    const q = line.match(/^>\s?(.*)$/);
    if (q) {
      flushPara();
      flushList();
      quote.push(q[1]);
      continue;
    }
    const ol = line.match(/^(\s*)(\d+)[.)]\s+(.*)$/);
    if (ol) {
      flushPara();
      flushQuote();
      const indent = ol[1].length;
      const num = Number(ol[2]);
      if (list && indent >= 2) {
        list.child = list.child || { items: [] };
        list.child.items.push(mdInline(ol[3]));
        continue;
      }
      if (list && list.tag === "ol") {
        flushChild();
        list.items.push({ html: mdInline(ol[3]), sub: "" });
        continue;
      }
      flushList();
      list = { tag: "ol", start: Number.isFinite(num) ? num : 1, items: [{ html: mdInline(ol[3]), sub: "" }], child: null };
      continue;
    }
    const ul = line.match(/^(\s*)[-•]\s+(.*)$/);
    if (ul) {
      flushPara();
      flushQuote();
      const indent = ul[1].length;
      if (list && indent >= 2) {
        list.child = list.child || { items: [] };
        list.child.items.push(mdInline(ul[2]));
        continue;
      }
      if (list && list.tag === "ul") {
        flushChild();
        list.items.push({ html: mdInline(ul[2]), sub: "" });
        continue;
      }
      flushList();
      list = { tag: "ul", start: 1, items: [{ html: mdInline(ul[2]), sub: "" }], child: null };
      continue;
    }
    flushList();
    flushQuote();
    para.push(line);
  }

  flushPara();
  flushList();
  flushQuote();
  if (pre) html.push("<pre>" + esc(pre.join("\n")) + "</pre>");
  return html.join("\n");
}

const WEEKDAY_KR = ["일", "월", "화", "수", "목", "금", "토"];

function todayKst(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function briefingLabel(dateStr) {
  const parts = String(dateStr).split("-").map(Number);
  const y = parts[0];
  const m = parts[1] || 1;
  const d = parts[2] || 1;
  const dt = new Date(Date.UTC(y, m - 1, d));
  const weekday = WEEKDAY_KR[dt.getUTCDay()] || "";
  return {
    short: m + "/" + d,
    weekday: weekday,
    full: dateStr + " (" + weekday + ")"
  };
}

function briefingsList() {
  return (state.data.memos || [])
    .map((m) => ({ ...m, date: parseBriefingDate(m.title) }))
    .filter((m) => m.date && String(m.body || "").trim())
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

function currentBriefing() {
  const list = briefingsList();
  if (!list.length) return null;
  return list.find((b) => b.date === state.briefingDate) || list[0];
}

/* 본문에서 복사용 평문을 뽑는다 (블록 단위 줄바꿈 유지) */
function plainText(node) {
  if (!node) return "";
  if (node.nodeType === 3) return String(node.nodeValue || "").replace(/\s+/g, " ");
  if (node.nodeType !== 1) return "";
  const tag = node.tagName.toUpperCase();
  if (tag === "BR" || tag === "HR") return "\n";
  if (tag === "PRE") return String(node.textContent || "") + "\n\n";
  if (tag === "LI") return "- " + childText(node) + "\n";
  if (tag === "P" || tag === "BLOCKQUOTE" || /^H[1-6]$/.test(tag)) return childText(node).trim() + "\n\n";
  if (tag === "UL" || tag === "OL") return childText(node) + "\n";
  return childText(node);
}

function childText(node) {
  return Array.prototype.map.call(node.childNodes, plainText).join("");
}

function normalizeText(value) {
  return String(value || "")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/* 섹션 카드로 나누고 제목 옆에 복사 버튼을 붙인다 */
function buildBriefingBody(container, markdown) {
  container.innerHTML = renderBriefingMd(markdown);
  state.briefingSections = [];

  const groups = [];
  let current = null;
  Array.prototype.slice.call(container.childNodes).forEach((node) => {
    const isHeading = node.nodeType === 1 && (node.tagName === "H2" || node.tagName === "H3");
    if (isHeading) {
      current = { heading: node, nodes: [node] };
      groups.push(current);
    } else {
      if (!current) {
        current = { heading: null, nodes: [] };
        groups.push(current);
      }
      current.nodes.push(node);
    }
  });

  groups.forEach((group, index) => {
    const text = normalizeText(group.nodes.map(plainText).join(""));
    state.briefingSections[index] = text;
    if (!group.heading) return;

    const section = document.createElement("section");
    section.className = "bsec";
    container.insertBefore(section, group.nodes[0]);
    group.nodes.forEach((node) => section.appendChild(node));

    const heading = group.heading;
    const label = document.createElement("span");
    while (heading.firstChild) label.appendChild(heading.firstChild);
    heading.appendChild(label);

    const button = document.createElement("button");
    button.type = "button";
    button.className = "sec-copy";
    button.setAttribute("data-sec-copy", String(index));
    button.setAttribute("aria-label", "이 섹션 복사");
    button.textContent = "복사";
    heading.appendChild(button);
  });
}

function renderBriefings() {
  const dates = $("#briefingDates");
  if (!dates) return;
  const sheet = $("#briefingSheet");
  const body = $("#briefingBody");
  const empty = $("#briefingEmpty");
  const copyBtn = $("#copyBriefing");
  const count = $("#briefingCount");
  const label = $("#briefingDateLabel");
  const list = briefingsList();

  if (!list.length) {
    dates.innerHTML = "";
    if (sheet) sheet.hidden = true;
    if (empty) empty.hidden = false;
    if (count) count.textContent = "";
    if (copyBtn) copyBtn.disabled = true;
    state.briefingSections = [];
    return;
  }

  if (!state.briefingDate || !list.some((b) => b.date === state.briefingDate)) {
    state.briefingDate = list[0].date;
  }
  const current = currentBriefing();
  if (sheet) sheet.hidden = false;
  if (empty) empty.hidden = true;
  if (copyBtn) copyBtn.disabled = false;

  const today = todayKst();
  const yesterday = todayKst(new Date(Date.now() - 86400000));
  if (count) count.textContent = "등록 " + list.length + "일 · 최신 " + briefingLabel(list[0].date).short;

  dates.innerHTML = list
    .map((b) => {
      const lb = briefingLabel(b.date);
      const badge = b.date === today ? "<em>오늘</em>" : b.date === yesterday ? "<em>어제</em>" : "";
      const active = b.date === current.date;
      return (
        '<button class="date-chip' + (active ? " is-active" : "") + '" data-briefing-date="' + esc(b.date) + '" role="tab" ' +
        'type="button" aria-selected="' + (active ? "true" : "false") + '" title="' + esc(lb.full) + '">' +
        "<b>" + esc(lb.short) + "</b><span>" + esc(lb.weekday) + "</span>" + badge + "</button>"
      );
    })
    .join("");

  if (label) label.textContent = briefingLabel(current.date).full;
  if (body) buildBriefingBody(body, current.body);
}

function briefingPlainText() {
  const body = $("#briefingBody");
  if (!body) return "";
  return normalizeText(Array.prototype.map.call(body.childNodes, plainText).join(""));
}

function copyBriefingText() {
  const b = currentBriefing();
  if (!b) return "";
  const rendered = briefingPlainText();
  const source = rendered || String(b.body || "").trim();
  return "☀️ " + briefingLabel(b.date).full + " 아침 브리핑\n\n" + source;
}

/* ---------------- 📖 소설 ---------------- */

function isNovelMemoTitle(title) {
  return String(title || "").trim().startsWith(NOVEL_PREFIX);
}

function novelRows() {
  return (state.data.memos || []).filter((m) => isNovelMemoTitle(m.title));
}

function novelRow(title) {
  const key = String(title || "").trim();
  return novelRows().find((m) => String(m.title || "").trim() === key) || null;
}

function parseNovelPromptDate(title) {
  const raw = String(title || "").trim();
  if (!raw.startsWith(NOVEL_PROMPT_PREFIX)) return null;
  const date = raw.slice(NOVEL_PROMPT_PREFIX.length);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
}

/* 날짜별 지난 지시문 — 최신순 */
function novelPromptList() {
  return novelRows()
    .map((m) => ({ ...m, date: parseNovelPromptDate(m.title) }))
    .filter((m) => m.date && String(m.body || "").trim())
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

/* 지시문 본문 첫머리에서 제목감 한 줄을 뽑는다 (# 제목 / 제목: … / **제목**) */
function promptTitleFromBody(body) {
  const lines = String(body || "").replace(/\r\n?/g, "\n").split("\n");
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const h = line.match(/^#{1,6}\s+(.+)$/);
    if (h) return h[1].replace(/\*\*/g, "").trim();
    const m = line.match(/^제목\s*[:：]\s*(.+)$/);
    if (m) return m[1].replace(/\*\*/g, "").trim();
    const b = line.match(/^\*\*(.+?)\*\*$/);
    if (b) return b[1].trim();
    return "";
  }
  return "";
}

function novelStamp(value) {
  const d = new Date(value);
  if (isNaN(d.getTime())) return "";
  return fmtDate(d) + " · " + fmtTime(d);
}

/* 첫머리 제목 줄은 카드/아코디언 제목으로 쓰고 본문에서는 빼서 중복을 없앤다 */
function promptBodyWithoutHeading(body) {
  const source = String(body || "");
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const idx = lines.findIndex((l) => l.trim());
  if (idx === -1) return "";
  if (!/^#{1,6}\s+/.test(lines[idx].trim())) return source.trim();
  const rest = lines.slice(idx + 1).join("\n").trim();
  return rest || source.trim();
}

/* 복사 직후 버튼 글자를 잠깐 바꿔 완료를 알린다 */
function flashButtonLabel(btn, label) {
  if (!btn) return;
  if (!btn.dataset.plainLabel) btn.dataset.plainLabel = btn.textContent;
  btn.textContent = label;
  btn.classList.add("is-copied");
  clearTimeout(btn._flash);
  btn._flash = setTimeout(() => {
    btn.textContent = btn.dataset.plainLabel || btn.textContent;
    btn.classList.remove("is-copied");
  }, 1800);
}

function renderNovel() {
  const statusCard = $("#novelStatusCard");
  const promptCard = $("#novelPromptCard");
  if (!statusCard || !promptCard) return;

  const status = novelRow(NOVEL_STATUS_TITLE);
  const statusBody = String((status && status.body) || "").trim();

  const prompts = novelPromptList();
  const latest = novelRow(NOVEL_LATEST_TITLE);
  const latestBody = String((latest && latest.body) || "").trim();
  /* prompt_latest 가 없으면 가장 최근 날짜 지시문을 대신 보여 준다 */
  const fallback = !latestBody && prompts.length ? prompts[0] : null;
  const prompt = latestBody ? latest : fallback;
  const promptText = prompt ? String(prompt.body || "").trim() : "";
  novelPromptCopyText = promptText;

  const past = prompts.filter((p) => !prompt || p.id !== prompt.id);
  const hasAny = !!(statusBody || prompt || past.length);

  const emptyBox = $("#novelEmpty");
  if (emptyBox) emptyBox.hidden = hasAny;
  statusCard.hidden = !hasAny;
  promptCard.hidden = !hasAny;

  /* 진행상황 카드 */
  const statusBodyEl = $("#novelStatusBody");
  const statusStamp = $("#novelStatusStamp");
  if (statusBodyEl) {
    if (statusBody) {
      statusBodyEl.classList.remove("is-empty");
      statusBodyEl.innerHTML = renderBriefingMd(statusBody);
    } else {
      statusBodyEl.classList.add("is-empty");
      statusBodyEl.innerHTML =
        '<p class="novel-placeholder">아직 진행상황이 올라오지 않았어요. 비서가 <code>__novel__status</code> 메모를 남기면 지금 단계 · 완료 회차 · 다음 할 일이 이 카드에 보여요.</p>';
    }
  }
  if (statusStamp) statusStamp.textContent = statusBody ? "업데이트 " + fmtRelative(status.updated_at || status.created_at) : "";

  /* 최근 지시문 카드 */
  const promptTitleEl = $("#novelPromptTitle");
  const promptMetaEl = $("#novelPromptMeta");
  const promptBodyEl = $("#novelPromptBody");
  const copyBtn = $("#copyNovelPrompt");

  if (prompt) {
    const heading = promptTitleFromBody(prompt.body);
    if (promptTitleEl) promptTitleEl.textContent = heading || "최근 지시문";
    const stampText = novelStamp(prompt.updated_at || prompt.created_at);
    const rel = fmtRelative(prompt.updated_at || prompt.created_at);
    const bits = [];
    if (stampText) bits.push(stampText);
    if (rel && rel !== "–") bits.push(rel);
    if (fallback) bits.push("최신 날짜 지시문에서 가져옴");
    if (promptMetaEl) promptMetaEl.textContent = bits.join(" · ");
    if (promptBodyEl) promptBodyEl.innerHTML = renderBriefingMd(promptBodyWithoutHeading(promptText));
    if (copyBtn) copyBtn.disabled = false;
  } else {
    if (promptTitleEl) promptTitleEl.textContent = "최근 지시문";
    if (promptMetaEl) promptMetaEl.textContent = "";
    if (promptBodyEl)
      promptBodyEl.innerHTML =
        '<p class="novel-placeholder">아직 최근 지시문이 없어요. <code>__novel__prompt_latest</code> 메모가 올라오면 여기서 바로 복사할 수 있어요.</p>';
    if (copyBtn) copyBtn.disabled = true;
  }

  /* 지난 지시문 — 아코디언 */
  const pastBox = $("#novelPast");
  if (pastBox) {
    pastBox.hidden = past.length === 0;
    const count = $("#novelPastCount");
    if (count) count.textContent = past.length ? past.length + "건 · 최신순" : "";
    const list = $("#novelPastList");
    if (list) {
      /* 실시간 갱신으로 다시 그려도 펼쳐 둔 항목은 그대로 펼쳐 둔다 */
      const openIds = new Set(
        Array.prototype.slice.call(list.querySelectorAll(".novel-past-item[open]")).map((el) => el.dataset.novelId)
      );
      list.innerHTML = past
        .map((p) => {
          const label = briefingLabel(p.date);
          const name = promptTitleFromBody(p.body) || "지시문";
          return (
            '<details class="novel-past-item" data-novel-id="' + esc(p.id) + '">' +
            '<summary class="novel-past-sum">' +
            '<span class="novel-past-date">' + esc(label.short) + " <em>" + esc(label.weekday) + "</em></span>" +
            '<span class="novel-past-name">' + esc(name) + "</span>" +
            '<span class="chev" aria-hidden="true">▾</span>' +
            "</summary>" +
            '<div class="novel-past-body">' +
            '<div class="briefing-body novel-body">' + renderBriefingMd(promptBodyWithoutHeading(p.body)) + "</div>" +
            '<div class="novel-past-actions">' +
            '<button class="btn btn-ghost" type="button" data-copy-novel-prompt="' + esc(p.id) + '">📋 복사</button>' +
            '<span class="novel-past-meta">' + esc(novelStamp(p.updated_at || p.created_at)) + "</span>" +
            "</div></div></details>"
          );
        })
        .join("");
      if (openIds.size) {
        Array.prototype.slice.call(list.querySelectorAll(".novel-past-item")).forEach((el) => {
          if (openIds.has(el.dataset.novelId)) el.open = true;
        });
      }
    }
  }
}

/* ---------------- 이벤트 ---------------- */

function insertAtCursor(input, text) {
  const start = input.selectionStart == null ? input.value.length : input.selectionStart;
  const end = input.selectionEnd == null ? start : input.selectionEnd;
  const before = input.value.slice(0, start);
  const after = input.value.slice(end);
  const sep = before && !/\s$/.test(before) ? " " : "";
  input.value = before + sep + text + after;
  const pos = input.value.length;
  input.focus();
  try {
    input.setSelectionRange(pos, pos);
  } catch (err) {
    /* ignore */
  }
}

function wireEvents() {
  /* 탭 */
  $$(".tab-btn").forEach((tab) => {
    tab.addEventListener("click", () => goto(tab.dataset.view));
  });

  /* 오피스 맵 */
  $$(".room-hotspot").forEach((btn) => {
    btn.addEventListener("click", () => {
      const room = btn.dataset.room;
      if (room === "작업실") {
        goto("tasks");
        return;
      }
      state.room = room;
      goto("room?room=" + encodeURIComponent(room));
    });
  });

  const recenter = $("#recenterMap");
  if (recenter) {
    recenter.addEventListener("click", () => {
      renderMap();
      toast("비서실 자리를 다시 그렸어요");
    });
  }

  const myRoom = $("#myRoomSelect");
  if (myRoom) {
    myRoom.addEventListener("change", async () => {
      const me = (state.data.agents || []).find((a) => a.name === state.me) || (state.data.agents || []).find((a) => a.id === "hyeona");
      if (!me) {
        toast("내 자리를 옮기려면 비서현황에 내 카드가 있어야 해요");
        return;
      }
      try {
        await store.touchAgent(me.id, { room: myRoom.value });
        toast("내 자리를 " + myRoom.value + "(으)로 옮겼어요");
      } catch (err) {
        toast("자리를 옮기지 못했어요: " + (err && err.message ? err.message : err));
      }
    });
  }

  /* 회의실 */
  $$(".room-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      state.room = chip.dataset.room;
      history.replaceState(null, "", "#room/" + encodeURIComponent(state.room));
      renderRoom();
      renderMap();
    });
  });

  $$(".mention-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const input = $("#messageInput");
      if (!input) return;
      insertAtCursor(input, btn.dataset.mention);
    });
  });

  const form = $("#messageForm");
  if (form) {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = $("#messageInput");
      const body = input.value.trim();
      if (!body) return;
      const senderSelect = $("#senderSelect");
      const sender = senderSelect ? senderSelect.value : state.me;
      const mentions = parseMentions(body);
      input.value = "";
      try {
        await store.sendMessage({ room: state.room, sender: sender, body: body, mentions: mentions });
        const targets = mentions.filter((m) => m !== "all" && m !== sender);
        if (targets.length) toast(targets.join(", ") + "에게 전달했어요 · 감시 작업이 확인합니다");
        else if (mentions.indexOf("all") !== -1) toast("모두에게 전달했어요");
        else toast("보냈어요");
        raf(scrollChatToEnd);
      } catch (err) {
        input.value = body;
        toast("전송하지 못했어요: " + (err && err.message ? err.message : err));
      }
    });
  }

  const messageInput = $("#messageInput");
  if (messageInput) {
    messageInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (form) form.requestSubmit();
      }
    });
  }

  const senderSelect = $("#senderSelect");
  if (senderSelect) {
    senderSelect.addEventListener("change", () => {
      state.me = senderSelect.value;
      setMe(state.me);
      render();
    });
  }

  /* 작업실 */
  $$(".filter-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      state.filter = chip.dataset.filter;
      renderTasks();
    });
  });

  const taskGrid = $("#taskGrid");
  if (taskGrid) {
    taskGrid.addEventListener("click", async (e) => {
      const nextBtn = e.target.closest("[data-task-next]");
      const resultBtn = e.target.closest("[data-task-result-edit]");
      const cancelBtn = e.target.closest("[data-cancel-task]");
      const delBtn = e.target.closest("[data-task-delete]");

      if (nextBtn) {
        const id = nextBtn.dataset.taskNext;
        const task = (state.data.tasks || []).find((t) => t.id === id);
        if (!task) return;
        const nxt = nextStatus(task.status);
        const patch = { status: nxt };
        if (nxt === "진행 중" && !task.result) {
          patch.result = (task.assignee || "비서") + "가 실행하겠습니다 — " + fmtTime(new Date()) + " 시작";
        }
        try {
          await store.updateTask(id, patch);
          toast(task.title + " → " + nxt);
        } catch (err) {
          toast("상태를 바꾸지 못했어요: " + (err && err.message ? err.message : err));
        }
      }

      if (resultBtn) {
        const id = resultBtn.dataset.taskResultEdit;
        state.editingTask = state.editingTask === id ? null : id;
        renderTasks();
      }

      if (cancelBtn) {
        state.editingTask = null;
        renderTasks();
      }

      if (delBtn) {
        const task = (state.data.tasks || []).find((t) => t.id === delBtn.dataset.taskDelete);
        if (!task) return;
        if (!confirm('"' + task.title + '" 작업을 지울까요?')) return;
        try {
          await store.deleteTask(task.id);
          toast("작업을 지웠어요");
        } catch (err) {
          toast("지우지 못했어요: " + (err && err.message ? err.message : err));
        }
      }
    });

    taskGrid.addEventListener("submit", async (e) => {
      const target = e.target.closest("[data-task-result]");
      if (!target) return;
      e.preventDefault();
      const id = target.dataset.taskResult;
      const area = target.querySelector("textarea[name=result]");
      const result = area ? area.value.trim() : "";
      state.editingTask = null;
      try {
        await store.updateTask(id, { result: result, status: "완료" });
        toast("결과를 남기고 완료로 옮겼어요");
      } catch (err) {
        toast("저장하지 못했어요: " + (err && err.message ? err.message : err));
      }
    });
  }

  const taskForm = $("#taskForm");
  if (taskForm) {
    taskForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const titleInput = $("#taskTitle");
      const detailInput = $("#taskDetail");
      const title = titleInput.value.trim();
      if (!title) return;
      try {
        await store.addTask({
          title: title,
          detail: detailInput.value.trim(),
          assignee: $("#taskAssignee").value,
          status: $("#taskStatus").value
        });
        titleInput.value = "";
        detailInput.value = "";
        const box = $("#newTaskBox");
        if (box) box.removeAttribute("open");
        state.filter = "전체";
        renderTasks();
        toast("작업을 등록했어요");
      } catch (err) {
        toast("등록하지 못했어요: " + (err && err.message ? err.message : err));
      }
    });
  }

  /* 비서현황 */
  const agentGrid = $("#agentGrid");
  if (agentGrid) {
    agentGrid.addEventListener("click", async (e) => {
      const touchBtn = e.target.closest("[data-agent-touch]");
      const moveBtn = e.target.closest("[data-agent-move]");

      if (touchBtn) {
        try {
          await store.touchAgent(touchBtn.dataset.agentTouch, { last_seen: new Date().toISOString() });
          toast("확인 시각을 새로 찍었어요");
        } catch (err) {
          toast("확인 시각을 남기지 못했어요");
        }
      }

      if (moveBtn) {
        const agent = (state.data.agents || []).find((a) => a.id === moveBtn.dataset.agentMove);
        if (!agent) return;
        const idx = ROOMS.indexOf(agent.room);
        const nextRoom = ROOMS[(idx + 1) % ROOMS.length];
        try {
          await store.touchAgent(agent.id, { room: nextRoom });
          toast(agent.name + " → " + nextRoom);
        } catch (err) {
          toast("자리를 옮기지 못했어요");
        }
      }
    });
  }

  /* 메모 */
  const memoForm = $("#memoForm");
  if (memoForm) {
    memoForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const titleInput = $("#memoTitle");
      const bodyInput = $("#memoBody");
      const title = titleInput.value.trim();
      const body = bodyInput.value.trim();
      if (!title && !body) return;
      try {
        await store.addMemo({ title: title, body: body, author: $("#memoAuthor").value });
        titleInput.value = "";
        bodyInput.value = "";
        toast("메모를 붙였어요");
      } catch (err) {
        toast("메모를 붙이지 못했어요: " + (err && err.message ? err.message : err));
      }
    });
  }

  const memoGrid = $("#memoGrid");
  if (memoGrid) {
    memoGrid.addEventListener("click", async (e) => {
      const editBtn = e.target.closest("[data-memo-edit-btn]");
      const delBtn = e.target.closest("[data-memo-delete]");
      const cancelBtn = e.target.closest("[data-memo-cancel]");

      if (editBtn) {
        state.editingMemo = editBtn.dataset.memoEditBtn;
        renderMemos();
      }
      if (cancelBtn) {
        state.editingMemo = null;
        renderMemos();
      }
      if (delBtn) {
        const memo = (state.data.memos || []).find((m) => m.id === delBtn.dataset.memoDelete);
        if (!memo) return;
        if (!confirm('"' + (memo.title || "이 메모") + '"를 지울까요?')) return;
        try {
          await store.deleteMemo(memo.id);
          toast("메모를 지웠어요");
        } catch (err) {
          toast("지우지 못했어요: " + (err && err.message ? err.message : err));
        }
      }
    });

    memoGrid.addEventListener("submit", async (e) => {
      const target = e.target.closest("[data-memo-edit]");
      if (!target) return;
      e.preventDefault();
      const id = target.dataset.memoEdit;
      const titleInput = target.querySelector("input[name=title]");
      const bodyInput = target.querySelector("textarea[name=body]");
      state.editingMemo = null;
      try {
        await store.updateMemo(id, {
          title: titleInput ? titleInput.value.trim() : "",
          body: bodyInput ? bodyInput.value.trim() : ""
        });
        toast("메모를 고쳤어요");
      } catch (err) {
        toast("고치지 못했어요: " + (err && err.message ? err.message : err));
      }
    });
  }

  /* 아침 브리핑 */
  const briefingDates = $("#briefingDates");
  if (briefingDates) {
    briefingDates.addEventListener("click", (e) => {
      const chip = e.target.closest("[data-briefing-date]");
      if (!chip) return;
      state.briefingDate = chip.dataset.briefingDate;
      history.replaceState(null, "", "#briefings/" + state.briefingDate);
      renderBriefings();
    });
  }

  const copyBriefingBtn = $("#copyBriefing");
  if (copyBriefingBtn) {
    copyBriefingBtn.addEventListener("click", () => {
      const text = copyBriefingText();
      if (!text) {
        toast("복사할 브리핑이 없어요");
        return;
      }
      copyAndToast(text, "브리핑 전체를 복사했어요");
    });
  }

  /* 📖 소설: 최근 지시문 원클릭 복사 */
  const copyNovelBtn = $("#copyNovelPrompt");
  if (copyNovelBtn) {
    copyNovelBtn.addEventListener("click", () => {
      if (!novelPromptCopyText) {
        toast("복사할 지시문이 없어요");
        return;
      }
      copyAndToast(novelPromptCopyText, "지시문을 복사했어요").then((ok) => {
        if (ok) flashButtonLabel(copyNovelBtn, "✅ 복사했어요");
      });
    });
  }

  /* 복사 버튼 모음 */
  document.addEventListener("click", (e) => {
    const secBtn = e.target.closest("[data-sec-copy]");
    if (secBtn) {
      const index = Number(secBtn.dataset.secCopy);
      const text = state.briefingSections[index];
      if (!text) toast("복사할 내용이 없어요");
      else copyAndToast(text, "이 섹션을 복사했어요");
      return;
    }

    const msgBtn = e.target.closest("[data-copy-msg]");
    if (msgBtn) {
      const index = Number(msgBtn.dataset.copyMsg);
      const msg = roomMessages[index];
      if (!msg) return;
      const text = msg.sender + " · " + fmtTime(msg.created_at) + "\n" + String(msg.body || "");
      copyAndToast(text, "메시지를 복사했어요");
      return;
    }

    const taskBtn = e.target.closest("[data-copy-task]");
    if (taskBtn) {
      const task = (state.data.tasks || []).find((t) => t.id === taskBtn.dataset.copyTask);
      if (!task) return;
      const text = [task.title, task.detail, task.result, "상태: " + (task.status || "대기 중") + " · 담당: " + (task.assignee || "-")]
        .filter(Boolean)
        .join("\n");
      copyAndToast(text, "작업 카드를 복사했어요");
      return;
    }

    const memoBtn = e.target.closest("[data-copy-memo]");
    if (memoBtn) {
      const memo = (state.data.memos || []).find((m) => m.id === memoBtn.dataset.copyMemo);
      if (!memo) return;
      const text = [memo.title, memo.body].filter(Boolean).join("\n\n");
      copyAndToast(text, "메모를 복사했어요");
      return;
    }

    const novelBtn = e.target.closest("[data-copy-novel-prompt]");
    if (novelBtn) {
      const memo = (state.data.memos || []).find((m) => m.id === novelBtn.dataset.copyNovelPrompt);
      const text = String((memo && memo.body) || "").trim();
      if (!text) {
        toast("복사할 지시문이 없어요");
        return;
      }
      copyAndToast(text, "지난 지시문을 복사했어요").then((ok) => {
        if (ok) flashButtonLabel(novelBtn, "✅ 복사했어요");
      });
      return;
    }
  });

  window.addEventListener("hashchange", () => {
    readHash();
    renderBriefings();
    renderNovel();
    applyView();
  });

  /* 초대 주소 */
  const copyBtn = $("#copyOfficeUrl");
  const urlCode = $("#officeUrl");
  const officeUrl = location.origin + location.pathname;
  if (urlCode) urlCode.textContent = officeUrl;
  if (copyBtn) {
    copyBtn.addEventListener("click", () => copyAndToast(officeUrl, "비서실 주소를 복사했어요"));
  }

  /* 시계 */
  const tick = () => {
    const clock = $("#headerClock");
    if (!clock) return;
    const now = new Date();
    clock.textContent = new Intl.DateTimeFormat("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false }).format(now);
    clock.setAttribute("datetime", now.toISOString());
  };
  tick();
  setInterval(tick, 15000);

  /* 1분마다 상태 표시 갱신 */
  setInterval(() => {
    if (document.hidden) return;
    renderMap();
    renderAgents();
  }, 60000);
}

/* ---------------- 부팅 ---------------- */

async function boot() {
  readHash();
  wireEvents();

  store = await createStore(CONFIG, (source) => {
    if (!store) return;
    state.data = store.snapshot();
    render();
    if (source === "remote" && state.view === "room") raf(scrollChatToEnd);
  });

  state.data = store.snapshot();

  if (store.mode !== "supabase" && store.fallbackReason) {
    console.warn("[비서실] 실시간 DB 대신 로컬 모드:", store.fallbackReason);
  }

  /* 내 흔적 남기기 */
  const me =
    (state.data.agents || []).find((a) => a.name === state.me) ||
    (state.data.agents || []).find((a) => a.id === "hyeona");
  if (me) {
    try {
      await store.touchAgent(me.id, { last_seen: new Date().toISOString() });
      state.data = store.snapshot();
    } catch (err) {
      /* ignore */
    }
  }

  render();
  raf(scrollChatToEnd);

  /* 발신자 기본값 */
  const senderSelect = $("#senderSelect");
  if (senderSelect) senderSelect.value = state.me;

  /* 주기적 heartbeat (2분) */
  setInterval(async () => {
    if (document.hidden) return;
    const who = (state.data.agents || []).find((a) => a.name === state.me);
    if (!who) return;
    try {
      await store.touchAgent(who.id, { last_seen: new Date().toISOString() });
    } catch (err) {
      /* ignore */
    }
  }, 120000);
}

boot().catch((err) => {
  console.error(err);
  const badge = $("#connectionBadge");
  if (badge) {
    badge.dataset.mode = "offline";
    const text = $(".conn-text", badge);
    if (text) text.textContent = "연결 실패";
  }
  toast("비서실을 여는 중 문제가 생겼어요");
});
