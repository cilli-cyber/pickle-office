/* ============================================================
   현아님 비서실 — 화면 로직
   ============================================================ */

import { createStore, PEOPLE, ROOMS, getMe, setMe, isReservedMemoTitle, parseBriefingDate } from "./store.js?v=20261203-2";

const CONFIG = window.PICKLE_OFFICE || {};

/* 사용량 추정치가 담기는 예약 메모 제목 — 메모 탭에는 보이지 않는다 */
const USAGE_TITLE = "__usage__";
const USAGE_RESET_HOUR = 4; // 매일 04:00 (KST) 리셋 기준

/* ---------------- 상태 ---------------- */

const state = {
  view: "map",
  room: "대회의실",
  filter: "전체",
  data: { agents: [], messages: [], tasks: [], memos: [] },
  me: getMe(),
  editingTask: null,
  editingMemo: null,
  briefingDate: null
};

let store = null;

/* ---------------- 유틸 ---------------- */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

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
  if (min < 60) return `${min}분 전`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour}시간 전`;
  const day = Math.floor(hour / 24);
  if (day === 1) return "어제";
  if (day < 7) return `${day}일 전`;
  return new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric" }).format(d);
}

function fallbackAvatar(name) {
  const palette = {
    "현아": ["#f9dfe6", "현"],
    "오이": ["#e7ddf6", "ㅇ"],
    "재현비서": ["#dcf0e6", "재"]
  };
  const [bg, ch] = palette[name] || ["#f6e9d2", "?"];
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">` +
    `<circle cx="32" cy="32" r="30" fill="${bg}" stroke="#c9a45c" stroke-width="2"/>` +
    `<text x="32" y="43" font-size="26" text-anchor="middle" fill="#6b4a2d" font-family="Georgia,serif">${ch}</text>` +
    `</svg>`;
  return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
}
window.__avatarFallback = fallbackAvatar;

function avatarSrc(name) {
  const p = PEOPLE[name];
  return p ? p.avatar : fallbackAvatar(name);
}

function avatarHtml(name, className) {
  return `<img class="${className}" src="${avatarSrc(name)}" alt="${esc(name)}" loading="lazy" data-name="${esc(name)}" onerror="this.onerror=null;this.src=window.__avatarFallback(this.dataset.name)" />`;
}

function toast(text) {
  const el = $("#toast");
  el.textContent = text;
  el.classList.add("is-visible");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove("is-visible"), 2600);
}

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
  } catch {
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
    total,
    used: known ? used : 0,
    unknown: !known,
    stale: known && stale,
    memo: entry.memo || "",
    updated: updatedOk ? updated : null
  };
}

function pipsHtml(usage) {
  const cells = [];
  for (let i = 0; i < usage.total; i++) {
    cells.push(`<i class="pip${!usage.unknown && !usage.stale && i < usage.used ? " is-on" : ""}"></i>`);
  }
  return `<span class="pips${usage.unknown ? " is-unknown" : ""}" aria-hidden="true">${cells.join("")}</span>`;
}

function usageText(usage) {
  if (usage.unknown) return "미확인";
  if (usage.stale) return `0/${usage.total}칸`;
  return `${usage.used}/${usage.total}칸`;
}

function usageAria(agentName, usage) {
  if (usage.unknown) return `${agentName} 사용량 추정 미확인`;
  if (usage.stale) return `${agentName} 사용량 추정 04시 리셋 후 기록 없음, ${usage.total}칸 중 0칸`;
  return `${agentName} 사용량 추정 ${usage.total}칸 중 ${usage.used}칸 사용`;
}

function renderUsage() {
  const list = $("#usageList");
  if (!list) return;
  const raw = usageRaw();
  const agents = state.data.agents || [];
  const targets = [
    { id: "oi", name: (agents.find((a) => a.id === "oi") || {}).name || CONFIG.mainSecretary || "오이" },
    { id: "jaehyeon", name: (agents.find((a) => a.id === "jaehyeon") || {}).name || CONFIG.partnerSecretary || "재현비서" }
  ];

  list.innerHTML = targets
    .map((t) => {
      const usage = usageFor(t.id, raw);
      const tag = usage.unknown ? "" : usage.stale ? `<span class="usage-tag">리셋 후 기록 없음</span>` : "";
      const tip = usage.unknown
        ? `${t.name}는 다른 분의 계정이라 오이가 잔량을 알 수 없어요`
        : [usage.memo, usage.updated ? `기록 ${fmtRelative(usage.updated)}` : ""].filter(Boolean).join(" · ");
      return `<span class="usage-item" title="${esc(tip)}" aria-label="${esc(usageAria(t.name, usage))}">` +
        `<b>${esc(t.name)}</b>${pipsHtml(usage)}` +
        `<span class="usage-num${usage.unknown ? " is-unknown" : ""}">${esc(usageText(usage))}</span>${tag}</span>`;
    })
    .join("");
}

/* ---------------- 라우팅 ---------------- */

function goto(target) {
  let view = target;
  let room = null;
  if (target.startsWith("room")) {
    view = "room";
    const q = target.split("?")[1];
    if (q) {
      const params = new URLSearchParams(q);
      room = params.get("room");
    }
  }
  if (target.startsWith("briefings")) {
    view = "briefings";
    const day = target.split("/")[1];
    if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) state.briefingDate = day;
  }
  if (room && ROOMS.includes(room)) state.room = room;
  state.view = view;
  const hash =
    view === "room"
      ? `#room/${encodeURIComponent(state.room)}`
      : view === "briefings" && state.briefingDate
        ? `#briefings/${state.briefingDate}`
        : `#${view}`;
  if (location.hash !== hash) history.replaceState(null, "", hash);
  applyView();
}

function applyView() {
  let enteringRoom = false;
  $$(".view").forEach((el) => {
    const hide = el.dataset.view !== state.view;
    if (el.dataset.view === "room" && el.hidden && !hide) enteringRoom = true;
    el.hidden = hide;
  });
  if (enteringRoom) {
    requestAnimationFrame(() => {
      const win = $("#chatWindow");
      if (win) win.scrollTop = win.scrollHeight;
    });
  }
  $$(".ribbon-tab").forEach((el) => {
    el.classList.toggle("is-active", el.dataset.view === state.view);
  });
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function readHash() {
  const raw = decodeURIComponent(location.hash.replace(/^#/, ""));
  if (!raw) return;
  if (raw.startsWith("room")) {
    const room = raw.split("/")[1];
    if (room && ROOMS.includes(room)) state.room = room;
    state.view = "room";
  } else if (raw.startsWith("briefings")) {
    state.view = "briefings";
    const day = raw.split("/")[1];
    if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) state.briefingDate = day;
  } else if (["map", "tasks", "agents", "memos"].includes(raw)) {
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
  renderAgents();
  renderMemos();
  applyView();
}

function renderConnection() {
  const badge = $("#connectionBadge");
  const text = $(".badge-text", badge);
  const footer = $("#footerMode");
  if (store && store.mode === "supabase") {
    badge.dataset.mode = "online";
    text.textContent = "실시간 연결됨 · Supabase";
    footer.textContent = "실시간 연결 · 어느 기기에서든 같은 대화";
  } else {
    badge.dataset.mode = "local";
    text.textContent = "로컬 모드 · 이 기기에서만";
    footer.textContent = "로컬 모드 · 이 브라우저에만 저장됩니다";
  }
}

const ROOM_SPOTS = {
  "지휘실": { x: 20, y: 82 },
  "대회의실": { x: 57, y: 66 },
  "작업실": { x: 20, y: 46 },
  "라운지": { x: 79, y: 50 }
};

function renderMap() {
  const layer = $("#avatarLayer");
  const agents = state.data.agents || [];
  const byRoom = {};
  agents.forEach((a) => {
    const room = ROOMS.includes(a.room) ? a.room : "대회의실";
    (byRoom[room] = byRoom[room] || []).push(a);
  });

  layer.innerHTML = agents
    .map((agent) => {
      const room = ROOMS.includes(agent.room) ? agent.room : "대회의실";
      const spot = ROOM_SPOTS[room];
      const group = byRoom[room];
      const idx = group.indexOf(agent);
      const spread = (idx - (group.length - 1) / 2) * 7;
      const x = Math.max(6, Math.min(94, spot.x + spread));
      const y = spot.y;
      return (
        `<img class="map-avatar" src="${avatarSrc(agent.name)}" alt="${esc(agent.name)}" data-name="${esc(agent.name)}" ` +
        `onerror="this.onerror=null;this.src=window.__avatarFallback(this.dataset.name)" ` +
        `style="left:${x}%; top:${y}%" title="${esc(agent.name)} · ${esc(room)}" />` +
        `<span class="map-avatar-tag" style="left:${x}%; top:calc(${y}% + clamp(22px, 3vw, 36px))">${esc(agent.name)}</span>`
      );
    })
    .join("");

  $$(".room-occupants").forEach((el) => {
    const room = el.dataset.occupants;
    const list = byRoom[room] || [];
    el.innerHTML = list
      .map((a) => `<img src="${avatarSrc(a.name)}" alt="${esc(a.name)}" title="${esc(a.name)}" data-name="${esc(a.name)}" onerror="this.onerror=null;this.src=window.__avatarFallback(this.dataset.name)" />`)
      .join("");
  });

  $$(".room-hotspot").forEach((btn) => {
    btn.classList.toggle("is-current", btn.dataset.room === state.room);
  });

  const legend = $("#mapLegendAgents");
  legend.innerHTML = agents
    .map((a) => {
      const status = displayStatus(a);
      return `<span class="legend-agent">${avatarHtml(a.name, "legend-avatar")}<b>${esc(a.name)}</b> · ${esc(a.room || "–")} <span class="mini-status ${status.cls}">${status.label}</span></span>`;
    })
    .join("");

  const counts = {
    "대기 중": state.data.tasks.filter((t) => t.status === "대기 중").length,
    "진행 중": state.data.tasks.filter((t) => t.status === "진행 중").length
  };
  $("#mapLegendNote").textContent =
    `작업실: 대기 ${counts["대기 중"]}건 · 진행 ${counts["진행 중"]}건 · 마지막 대화 ${lastMessageText()}`;

  const sel = $("#myRoomSelect");
  if (sel) {
    const me = agents.find((a) => a.name === state.me) || agents.find((a) => a.id === "hyeona");
    if (me && sel.value !== me.room) sel.value = me.room || "지휘실";
  }
}

function lastMessageText() {
  const msgs = state.data.messages || [];
  if (!msgs.length) return "없음";
  const last = msgs[msgs.length - 1];
  return `${fmtRelative(last.created_at)} (${esc(last.sender)})`;
}

function displayStatus(agent) {
  const last = new Date(agent.last_seen || 0).getTime();
  const diff = Date.now() - last;
  if (diff < 6 * 60 * 1000) return { label: "온라인", cls: "online" };
  if (diff < 30 * 60 * 1000) return { label: "대기", cls: "waiting" };
  return { label: "오프라인", cls: "offline" };
}

function renderRoom() {
  $$(".room-chip").forEach((chip) => {
    chip.classList.toggle("is-active", chip.dataset.room === state.room);
  });

  const list = $("#chatList");
  const empty = $("#chatEmpty");
  const msgs = (state.data.messages || []).filter((m) => (m.room || "대회의실") === state.room);
  empty.hidden = msgs.length > 0;

  let lastDate = "";
  const html = [];
  msgs.forEach((m) => {
    const dateLabel = fmtDate(m.created_at);
    if (dateLabel !== lastDate) {
      lastDate = dateLabel;
      html.push(`<div class="chat-date">${esc(dateLabel)}</div>`);
    }
    const mine = m.sender === state.me;
    html.push(
      `<div class="message ${senderClass(m.sender)} ${mine ? "is-mine" : ""}">` +
        avatarHtml(m.sender, "message-avatar") +
        `<div class="message-body">` +
        `<div class="message-meta"><b>${esc(m.sender)}</b><span>${esc(fmtTime(m.created_at))}</span></div>` +
        `<div class="bubble">${highlightMentions(m.body)}</div>` +
        `</div></div>`
    );
  });

  const win = $("#chatWindow");
  const nearBottom = win.scrollHeight - win.scrollTop - win.clientHeight < 120;
  list.innerHTML = html.join("");
  if (nearBottom) win.scrollTop = win.scrollHeight;
}

function taskCard(task) {
  const statusCls = String(task.status || "대기 중").replace(/\s/g, "");
  const editing = state.editingTask === task.id;
  const result = task.result && task.result.trim()
    ? `<div class="task-result">${esc(task.result)}</div>`
    : "";

  const editBlock = editing
    ? `<form class="memo-edit" data-task-result="${esc(task.id)}">
         <textarea name="result" rows="2" maxlength="400" placeholder="결과 요약을 적어 주세요">${esc(task.result || "")}</textarea>
         <div class="task-actions">
           <button class="btn btn-gold" type="submit">저장</button>
           <button class="btn btn-ghost" type="button" data-cancel-task="${esc(task.id)}">취소</button>
         </div>
       </form>`
    : "";

  return `<article class="task-card status-${statusCls}">
    <div class="task-top">
      <h3 class="task-title">${esc(task.title)}</h3>
      <span class="status-pill ${statusCls}">${esc(task.status || "대기 중")}</span>
    </div>
    ${task.detail ? `<p class="task-detail">${esc(task.detail)}</p>` : ""}
    ${result}
    ${editBlock}
    <div class="task-meta">
      <span class="assignee">${avatarHtml(task.assignee, "assignee-avatar")} ${esc(task.assignee || "–")}</span>
      <span>요청 ${esc(fmtRelative(task.requested_at))}</span>
      ${task.updated_at && task.status === "완료" ? `<span>완료 ${esc(fmtRelative(task.updated_at))}</span>` : ""}
    </div>
    <div class="task-actions">
      <button class="btn btn-ghost" type="button" data-task-next="${esc(task.id)}">${nextStatusLabel(task.status)}</button>
      <button class="btn btn-ghost" type="button" data-task-result-edit="${esc(task.id)}">${task.result ? "결과 고치기" : "결과 적기"}</button>
      <button class="btn btn-ghost" type="button" data-task-delete="${esc(task.id)}">삭제</button>
    </div>
  </article>`;
}

function nextStatusLabel(status) {
  if (status === "대기 중") return "▶ 진행 시작";
  if (status === "진행 중") return "✓ 완료로";
  return "↺ 대기로";
}

function nextStatus(status) {
  if (status === "대기 중") return "진행 중";
  if (status === "진행 중") return "완료";
  return "대기 중";
}

function renderTasks() {
  const grid = $("#taskGrid");
  const tasks = state.data.tasks || [];
  const filtered = state.filter === "전체" ? tasks : tasks.filter((t) => t.status === state.filter);
  grid.innerHTML = filtered.map(taskCard).join("");
  $("#taskCount").textContent = `전체 ${tasks.length}건 · 보기 ${filtered.length}건`;
  $("#taskEmpty").hidden = filtered.length > 0;
  $$(".filter-chip").forEach((chip) => chip.classList.toggle("is-active", chip.dataset.filter === state.filter));
}

function statusDetail(agent, status) {
  const raw = String(agent.status || "").trim();
  if (!raw || raw === status.label) return "";
  /* 온라인/대기/오프라인 같은 상태어는 이미 계산해 보여 주므로 덧붙이지 않는다 */
  if (["온라인", "대기", "오프라인"].includes(raw)) return "";
  return " · " + raw;
}

function renderAgents() {
  const grid = $("#agentGrid");
  const agents = state.data.agents || [];
  const myMessages = (state.data.messages || []).filter((m) => m.sender === state.me).length;

  grid.innerHTML = agents
    .map((a) => {
      const status = displayStatus(a);
      const openTasks = (state.data.tasks || []).filter((t) => t.assignee === a.name && t.status !== "완료").length;
      const usage = usageFor(a.id);
      const usageRow = a.id === "oi" || a.id === "jaehyeon"
        ? `<div class="agent-usage" aria-label="${esc(usageAria(a.name, usage))}">
             <span class="agent-usage-label">사용량(추정)</span>
             ${pipsHtml(usage)}
             <span class="usage-num${usage.unknown ? " is-unknown" : ""}">${esc(usageText(usage))}</span>
             ${usage.unknown ? `<span class="usage-tag">타인 계정</span>` : usage.stale ? `<span class="usage-tag">04시 리셋 후 기록 없음</span>` : ""}
           </div>`
        : "";
      return `<article class="agent-card">
        <div class="agent-head">
          ${avatarHtml(a.name, "agent-portrait")}
          <div>
            <h3 class="agent-name">${esc(a.name)}</h3>
            <p class="agent-role">${esc(a.role || "")}</p>
          </div>
        </div>
        <span class="agent-status ${status.cls}"><span class="dot"></span>${status.label}${esc(statusDetail(a, status))}</span>
        <div class="agent-facts">
          <div><span>최근 확인</span><span>${esc(fmtRelative(a.last_seen))}</span></div>
          <div><span>지금 있는 방</span><span>${esc(a.room || "–")}</span></div>
          <div><span>감시 주기</span><span>${esc(a.watch_interval || "5분")}</span></div>
          <div><span>맡은 일</span><span>${openTasks}건 진행 중</span></div>
        </div>
        ${usageRow}
        ${usageRow ? `<p class="agent-usage-note">04시 리셋 · 추정치 · 실제 잔량은 앱 '내 피클' 탭</p>` : ""}
        <div class="agent-actions">
          <button class="btn btn-ghost" type="button" data-agent-touch="${esc(a.id)}">지금 확인함</button>
          ${
            a.id === "oi" || a.id === "jaehyeon"
              ? `<button class="btn btn-ghost" type="button" data-agent-move="${esc(a.id)}">자리 옮기기</button>`
              : ""
          }
        </div>
      </article>`;
    })
    .join("");

  // 현아 카드에 내 활동 수 표시용 (간단)
  const meCard = grid.querySelector(".agent-card:first-child");
  if (meCard && myMessages) meCard.dataset.mine = String(myMessages);
}

function realMemos() {
  return (state.data.memos || []).filter((m) => !isReservedMemoTitle(m.title));
}

function renderMemos() {
  const grid = $("#memoGrid");
  const memos = realMemos();
  $("#memoEmpty").hidden = memos.length > 0;

  grid.innerHTML = memos
    .map((m) => {
      if (state.editingMemo === m.id) {
        return `<article class="memo-card">
          <form class="memo-edit" data-memo-edit="${esc(m.id)}">
            <input type="text" name="title" maxlength="60" value="${esc(m.title || "")}" placeholder="제목" />
            <textarea name="body" rows="4" maxlength="1000" placeholder="내용">${esc(m.body || "")}</textarea>
            <div class="memo-buttons">
              <button class="btn btn-gold" type="submit">저장</button>
              <button class="btn btn-ghost" type="button" data-memo-cancel="${esc(m.id)}">취소</button>
            </div>
          </form>
        </article>`;
      }
      return `<article class="memo-card">
        <h3 class="memo-title">${esc(m.title || "(제목 없음)")}</h3>
        <p class="memo-body">${esc(m.body || "")}</p>
        <div class="memo-meta">
          <span class="who">${avatarHtml(m.author, "memo-avatar")} ${esc(m.author || "현아")} · ${esc(fmtRelative(m.updated_at || m.created_at))}</span>
          <span class="memo-buttons">
            <button type="button" data-memo-edit-btn="${esc(m.id)}">고치기</button>
            <button type="button" data-memo-delete="${esc(m.id)}">지우기</button>
          </span>
        </div>
      </article>`;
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

/* 브리핑 본문(Markdown-lite)을 문단·목록·인용·제목으로 나눠 그린다 */
function renderBriefingMd(text) {
  const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
  const html = [];
  let para = [];
  let list = null; // { tag: "ul" | "ol", start: 1, items: [{ html, sub }], child: { items: [] } | null }
  let quote = [];
  let pre = null; // 펜스 블록 줄 모음

  const flushPara = () => {
    if (para.length) {
      html.push(`<p>${para.map(mdInline).join("<br>")}</p>`);
      para = [];
    }
  };
  const flushChild = () => {
    if (list && list.child && list.child.items.length && list.items.length) {
      const last = list.items[list.items.length - 1];
      last.sub = `<ul class="sub-list">${list.child.items.map((i) => `<li>${i}</li>`).join("")}</ul>`;
      list.child = null;
    }
  };
  const flushList = () => {
    if (list) {
      flushChild();
      const attrs = list.tag === "ol" && list.start > 1 ? ` start="${list.start}"` : "";
      html.push(
        `<${list.tag}${attrs}>${list.items.map((i) => `<li>${i.html}${i.sub || ""}</li>`).join("")}</${list.tag}>`
      );
      list = null;
    }
  };
  const flushQuote = () => {
    if (quote.length) {
      html.push(`<blockquote>${quote.map(mdInline).join("<br>")}</blockquote>`);
      quote = [];
    }
  };
  const flushAll = () => {
    flushPara();
    flushList();
    flushQuote();
  };

  lines.forEach((raw) => {
    const line = raw.replace(/\s+$/, "");
    if (pre) {
      if (/^```/.test(line)) {
        html.push(`<pre>${esc(pre.join("\n"))}</pre>`);
        pre = null;
      } else pre.push(raw);
      return;
    }
    if (/^```/.test(line)) {
      flushAll();
      pre = [];
      return;
    }
    if (!line.trim()) {
      flushAll();
      return;
    }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      flushAll();
      const lv = Math.min(6, h[1].length + 1);
      html.push(`<h${lv}>${mdInline(h[2])}</h${lv}>`);
      return;
    }
    if (/^([-*_])\1{2,}$/.test(line.trim())) {
      flushAll();
      html.push("<hr>");
      return;
    }
    const q = line.match(/^>\s?(.*)$/);
    if (q) {
      flushPara();
      flushList();
      quote.push(q[1]);
      return;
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
        return;
      }
      if (list && list.tag === "ol") {
        flushChild();
        list.items.push({ html: mdInline(ol[3]), sub: "" });
        return;
      }
      flushList();
      list = { tag: "ol", start: Number.isFinite(num) ? num : 1, items: [{ html: mdInline(ol[3]), sub: "" }], child: null };
      return;
    }
    const ul = line.match(/^(\s*)[-•]\s+(.*)$/);
    if (ul) {
      flushPara();
      flushQuote();
      const indent = ul[1].length;
      if (list && indent >= 2) {
        list.child = list.child || { items: [] };
        list.child.items.push(mdInline(ul[2]));
        return;
      }
      if (list && list.tag === "ul") {
        flushChild();
        list.items.push({ html: mdInline(ul[2]), sub: "" });
        return;
      }
      flushList();
      list = { tag: "ul", start: 1, items: [{ html: mdInline(ul[2]), sub: "" }], child: null };
      return;
    }
    flushList();
    flushQuote();
    para.push(line);
  });

  flushPara();
  flushList();
  flushQuote();
  if (pre) html.push(`<pre>${esc(pre.join("\n"))}</pre>`);
  return html.join("\n");
}

const WEEKDAY_KR = ["일", "월", "화", "수", "목", "금", "토"];

function todayKst(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function briefingLabel(dateStr) {
  const [y, m, d] = String(dateStr).split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const weekday = WEEKDAY_KR[dt.getUTCDay()] || "";
  return {
    short: `${m}/${d}`,
    weekday,
    full: `${dateStr} (${weekday})`
  };
}

/* 날짜별 브리핑 행 — 최신 날짜가 앞 */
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

function renderBriefings() {
  const dates = $("#briefingDates");
  if (!dates) return;
  const sheet = $("#briefingSheet");
  const empty = $("#briefingEmpty");
  const copyBtn = $("#copyBriefing");
  const count = $("#briefingCount");
  const list = briefingsList();

  if (!list.length) {
    dates.innerHTML = "";
    sheet.hidden = true;
    empty.hidden = false;
    count.textContent = "";
    if (copyBtn) copyBtn.disabled = true;
    return;
  }

  if (!state.briefingDate || !list.some((b) => b.date === state.briefingDate)) {
    state.briefingDate = list[0].date;
  }
  const current = currentBriefing();
  sheet.hidden = false;
  empty.hidden = true;
  if (copyBtn) copyBtn.disabled = false;

  const today = todayKst();
  const yesterday = todayKst(new Date(Date.now() - 86400000));
  const total = list.length;
  count.textContent = `등록 ${total}일 · 최신 ${briefingLabel(list[0].date).short}`;

  dates.innerHTML = list
    .map((b) => {
      const lb = briefingLabel(b.date);
      const tag = b.date === today ? "<em>오늘</em>" : b.date === yesterday ? "<em>어제</em>" : "";
      const active = b.date === current.date;
      return (
        `<button class="date-chip${active ? " is-active" : ""}" data-briefing-date="${esc(b.date)}" role="tab" ` +
        `type="button" aria-selected="${active ? "true" : "false"}" title="${esc(lb.full)}">` +
        `<b>${esc(lb.short)}</b><span>${esc(lb.weekday)}</span>${tag}</button>`
      );
    })
    .join("");

  $("#briefingDateLabel").textContent = briefingLabel(current.date).full;
  $("#briefingBody").innerHTML = renderBriefingMd(current.body);
}

function copyBriefingText() {
  const b = currentBriefing();
  if (!b) return;
  return `☀️ ${briefingLabel(b.date).full} 아침 브리핑\n\n${String(b.body || "").trim()}`;
}

/* ---------------- 이벤트 ---------------- */

function wireEvents() {
  // 탭
  $$(".ribbon-tab").forEach((tab) => {
    tab.addEventListener("click", () => goto(tab.dataset.view));
  });

  // 오피스 맵
  $$(".room-hotspot").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.room = btn.dataset.room;
      goto(`room?room=${encodeURIComponent(state.room)}`);
    });
  });

  $$("[data-goto]").forEach((btn) => {
    btn.addEventListener("click", () => goto(btn.dataset.goto));
  });

  const recenter = $("#recenterMap");
  if (recenter) {
    recenter.addEventListener("click", () => {
      renderMap();
      toast("비서실 자리를 다시 그렸어요 ✨");
    });
  }

  const myRoom = $("#myRoomSelect");
  if (myRoom) {
    myRoom.addEventListener("change", async () => {
      const me = (state.data.agents || []).find((a) => a.name === state.me) || { id: "hyeona" };
      await store.touchAgent(me.id, { room: myRoom.value });
      toast(`내 자리를 ${myRoom.value}(으)로 옮겼어요`);
    });
  }

  // 회의실 방 전환
  $$(".room-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      state.room = chip.dataset.room;
      history.replaceState(null, "", `#room/${encodeURIComponent(state.room)}`);
      renderRoom();
      renderMap();
    });
  });

  // 멘션 버튼
  $$(".mention-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const input = $("#messageInput");
      const text = btn.dataset.mention;
      const start = input.selectionStart ?? input.value.length;
      const before = input.value.slice(0, start);
      const after = input.value.slice(input.selectionEnd ?? start);
      const sep = before && !/\s$/.test(before) ? " " : "";
      input.value = before + sep + text + after;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
  });

  // 메시지 전송
  const form = $("#messageForm");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = $("#messageInput");
    const body = input.value.trim();
    if (!body) return;
    const sender = $("#senderSelect").value;
    const mentions = parseMentions(body);
    input.value = "";
    try {
      await store.sendMessage({ room: state.room, sender, body, mentions });
      const targets = mentions.filter((m) => m !== "all" && m !== sender);
      if (targets.length) toast(`${targets.join(", ")}에게 전달했어요 · 감시 작업이 확인합니다`);
      else if (mentions.includes("all")) toast("모두에게 전달했어요 🔔");
    } catch (err) {
      toast("전송하지 못했어요: " + (err && err.message ? err.message : err));
    }
  });

  $("#messageInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      $("#messageForm").requestSubmit();
    }
  });

  $("#senderSelect").addEventListener("change", () => {
    state.me = $("#senderSelect").value;
    setMe(state.me);
    render();
  });

  // 작업실
  $$(".filter-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      state.filter = chip.dataset.filter;
      renderTasks();
    });
  });

  $("#taskGrid").addEventListener("click", async (e) => {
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
        patch.result = `${task.assignee || "비서"}가 실행하겠습니다 — ${fmtTime(new Date())} 시작`;
      }
      await store.updateTask(id, patch);
      toast(`${task.title} → ${nxt}`);
    }

    if (resultBtn) {
      state.editingTask = state.editingTask === resultBtn.dataset.taskResultEdit ? null : resultBtn.dataset.taskResultEdit;
      renderTasks();
    }

    if (cancelBtn) {
      state.editingTask = null;
      renderTasks();
    }

    if (delBtn) {
      const task = (state.data.tasks || []).find((t) => t.id === delBtn.dataset.taskDelete);
      if (!task) return;
      if (!confirm(`"${task.title}" 작업을 지울까요?`)) return;
      await store.deleteTask(task.id);
      toast("작업을 지웠어요");
    }
  });

  $("#taskGrid").addEventListener("submit", async (e) => {
    const form = e.target.closest("[data-task-result]");
    if (!form) return;
    e.preventDefault();
    const id = form.dataset.taskResult;
    const result = form.querySelector("textarea[name=result]").value.trim();
    state.editingTask = null;
    await store.updateTask(id, { result, status: "완료" });
    toast("결과를 남기고 완료로 옮겼어요 ✓");
  });

  $("#taskForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = $("#taskTitle").value.trim();
    if (!title) return;
    await store.addTask({
      title,
      detail: $("#taskDetail").value.trim(),
      assignee: $("#taskAssignee").value,
      status: $("#taskStatus").value
    });
    $("#taskTitle").value = "";
    $("#taskDetail").value = "";
    $("#newTaskBox").removeAttribute("open");
    state.filter = "전체";
    renderTasks();
    toast("작업을 등록했어요 📜");
  });

  // 비서현황
  $("#agentGrid").addEventListener("click", async (e) => {
    const touchBtn = e.target.closest("[data-agent-touch]");
    const moveBtn = e.target.closest("[data-agent-move]");
    if (touchBtn) {
      await store.touchAgent(touchBtn.dataset.agentTouch, { last_seen: new Date().toISOString() });
      toast("확인 시각을 새로 찍었어요");
    }
    if (moveBtn) {
      const agent = (state.data.agents || []).find((a) => a.id === moveBtn.dataset.agentMove);
      if (!agent) return;
      const idx = ROOMS.indexOf(agent.room);
      const nextRoom = ROOMS[(idx + 1) % ROOMS.length];
      await store.touchAgent(agent.id, { room: nextRoom });
      toast(`${agent.name} → ${nextRoom}`);
    }
  });

  // 메모
  $("#memoForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = $("#memoTitle").value.trim();
    const body = $("#memoBody").value.trim();
    if (!title && !body) return;
    await store.addMemo({ title, body, author: $("#memoAuthor").value });
    $("#memoTitle").value = "";
    $("#memoBody").value = "";
    toast("메모를 붙였어요 ✒️");
  });

  $("#memoGrid").addEventListener("click", async (e) => {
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
      if (!confirm(`"${memo.title || "이 메모"}"를 지울까요?`)) return;
      await store.deleteMemo(memo.id);
      toast("메모를 지웠어요");
    }
  });

  $("#memoGrid").addEventListener("submit", async (e) => {
    const form = e.target.closest("[data-memo-edit]");
    if (!form) return;
    e.preventDefault();
    const id = form.dataset.memoEdit;
    state.editingMemo = null;
    await store.updateMemo(id, {
      title: form.querySelector("input[name=title]").value.trim(),
      body: form.querySelector("textarea[name=body]").value.trim()
    });
    toast("메모를 고쳤어요");
  });

  // 아침 브리핑
  const briefingDates = $("#briefingDates");
  if (briefingDates) {
    briefingDates.addEventListener("click", (e) => {
      const chip = e.target.closest("[data-briefing-date]");
      if (!chip) return;
      state.briefingDate = chip.dataset.briefingDate;
      history.replaceState(null, "", `#briefings/${state.briefingDate}`);
      renderBriefings();
    });
  }

  const copyBriefingBtn = $("#copyBriefing");
  if (copyBriefingBtn) {
    copyBriefingBtn.addEventListener("click", async () => {
      const text = copyBriefingText();
      if (!text) {
        toast("복사할 브리핑이 없어요");
        return;
      }
      try {
        await navigator.clipboard.writeText(text);
        toast("브리핑 전체를 복사했어요 ☀️");
      } catch {
        toast("복사하지 못했어요. 본문을 길게 눌러 선택해 주세요");
      }
    });
  }

  window.addEventListener("hashchange", () => {
    readHash();
    renderBriefings();
    applyView();
  });

  // 초대 주소
  const copyBtn = $("#copyOfficeUrl");
  const urlCode = $("#officeUrl");
  if (urlCode) urlCode.textContent = location.origin + location.pathname;
  if (copyBtn) {
    copyBtn.addEventListener("click", async () => {
      const url = location.origin + location.pathname;
      try {
        await navigator.clipboard.writeText(url);
        toast("비서실 주소를 복사했어요 🎀");
      } catch {
        toast(url);
      }
    });
  }

  // 시계
  const tick = () => {
    const now = new Date();
    $("#headerClock").textContent = new Intl.DateTimeFormat("ko-KR", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).format(now);
  };
  tick();
  setInterval(tick, 15000);

  // 1분마다 상태 표시 갱신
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
    state.data = store.snapshot();
    render();
    if (source === "remote") {
      renderRoom();
    }
  });

  state.data = store.snapshot();

  if (store.mode !== "supabase" && store.fallbackReason) {
    console.warn("[비서실] 실시간 DB 대신 로컬 모드:", store.fallbackReason);
  }

  // 내 흔적 남기기
  const me = (state.data.agents || []).find((a) => a.name === state.me) || (state.data.agents || []).find((a) => a.id === "hyeona");
  if (me) {
    try {
      await store.touchAgent(me.id, { last_seen: new Date().toISOString() });
      state.data = store.snapshot();
    } catch {
      /* ignore */
    }
  }

  // 서명 표시
  const names = (state.data.agents || []).map((a) => a.name).join(" · ");
  if (names) $("#mapLegendNote").textContent = `오늘의 비서실 · ${names}`;

  render();

  // 발신자 기본값
  $("#senderSelect").value = state.me;

  // 주기적 heartbeat (2분)
  setInterval(async () => {
    if (document.hidden) return;
    const who = (state.data.agents || []).find((a) => a.name === state.me);
    if (!who) return;
    try {
      await store.touchAgent(who.id, { last_seen: new Date().toISOString() });
    } catch {
      /* ignore */
    }
  }, 120000);
}

boot().catch((err) => {
  console.error(err);
  const badge = $("#connectionBadge");
  badge.dataset.mode = "offline";
  $(".badge-text", badge).textContent = "연결 실패";
});
