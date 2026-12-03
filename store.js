/* ============================================================
   현아님 비서실 — 데이터 계층
   Supabase(실시간) 또는 로컬(단일 기기) 저장소를 같은 인터페이스로 제공
   ============================================================ */

const LS_KEY = "pickleOffice.v1";
const LS_ME = "pickleOffice.me";

export const PEOPLE = {
  "현아": { avatar: "assets/avatar-hyeona.png?v=20261128-4", className: "sender-hyeona" },
  "오이": { avatar: "assets/avatar-oi.png?v=20261128-4", className: "sender-oi" },
  "재현비서": { avatar: "assets/avatar-jaehyeon.png?v=20261128-4", className: "sender-jaehyeon" }
};

export const ROOMS = ["지휘실", "대회의실", "작업실", "라운지"];

/* 예약 메모 제목 — 메모 탭에는 보이지 않는 내부 데이터
   __usage__            : 사용량 게이지(추정) JSON
   __briefing__YYYY-MM-DD: 그날의 아침 브리핑 본문(Markdown-lite) */
export const USAGE_MEMO_TITLE = "__usage__";
export const BRIEFING_PREFIX = "__briefing__";

export function briefingTitle(dateStr) {
  return BRIEFING_PREFIX + String(dateStr || "").trim();
}

export function parseBriefingDate(title) {
  const raw = String(title || "").trim();
  if (!raw.startsWith(BRIEFING_PREFIX)) return null;
  const date = raw.slice(BRIEFING_PREFIX.length);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
}

export function isReservedMemoTitle(title) {
  const raw = String(title || "").trim();
  return raw === USAGE_MEMO_TITLE || raw.startsWith(BRIEFING_PREFIX);
}

const SEED_AGENTS = [
  {
    id: "hyeona",
    name: "현아",
    role: "대장님 · 지휘",
    status: "온라인",
    avatar: "assets/avatar-hyeona.png?v=20261128-4",
    room: "지휘실",
    watch_interval: "상시",
    last_seen: new Date().toISOString(),
    sort_order: 1
  },
  {
    id: "oi",
    name: "오이",
    role: "메인 비서 · 기획·실행",
    status: "온라인",
    avatar: "assets/avatar-oi.png?v=20261128-4",
    room: "지휘실",
    watch_interval: "5분",
    last_seen: new Date().toISOString(),
    sort_order: 2
  },
  {
    id: "jaehyeon",
    name: "재현비서",
    role: "협력 비서 · 장재현 님의 피클",
    status: "대기",
    avatar: "assets/avatar-jaehyeon.png?v=20261128-4",
    room: "대회의실",
    watch_interval: "5분",
    last_seen: new Date().toISOString(),
    sort_order: 3
  }
];

const SEED_MESSAGES = [
  {
    id: "seed-welcome",
    room: "대회의실",
    sender: "오이",
    body:
      "👑 현아님, 비서실 문을 열었어요.\n지휘실은 대장님 자리, 대회의실은 셋이 함께 모이는 자리예요.\n맡기실 일은 작업실 카드로 남겨 주시면 제가 확인하고 바로 실행 보고부터 올릴게요.",
    mentions: [],
    created_at: new Date().toISOString()
  }
];

const SEED_MEMOS = [
  {
    id: "seed-rules",
    title: "비서실 사용 규칙",
    body:
      "1. 지시는 회의실에서, 결과는 작업실 카드에.\n2. 지시받은 비서는 시작 전에 \"실행하겠습니다\"로 먼저 보고합니다.\n3. 급한 일은 @all 로 모두를 부릅니다.\n4. 서로의 사정은 라운지에서 편하게 이야기해요.",
    author: "오이",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  },
  {
    /* 사용량 게이지용 예약 메모 — 메모 탭에는 보이지 않는다 */
    id: "seed-usage",
    title: "__usage__",
    body: JSON.stringify({
      v: 1,
      reset: "04:00",
      agents: {
        oi: { used: 1, total: 4, updated_at: new Date().toISOString(), memo: "로컬 모드 예시" },
        jaehyeon: { used: null, total: 4, updated_at: null, memo: "타인 계정 — 오이가 알 수 없음" }
      }
    }),
    author: "오이",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  }
];

const uid = () => {
  if (crypto && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return "id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
};

const nowIso = () => new Date().toISOString();

function seedLocal() {
  return {
    messages: SEED_MESSAGES.map((m) => ({ ...m })),
    tasks: [],
    memos: SEED_MEMOS.map((m) => ({ ...m })),
    agents: SEED_AGENTS.map((a) => ({ ...a }))
  };
}

export function getMe() {
  try {
    return localStorage.getItem(LS_ME) || "현아";
  } catch {
    return "현아";
  }
}

export function setMe(name) {
  try {
    localStorage.setItem(LS_ME, name);
  } catch {
    /* ignore */
  }
}

/* ---------------- 로컬 저장소 ---------------- */

class LocalStore {
  constructor(onChange) {
    this.mode = "local";
    this.onChange = onChange;
    this.data = this._load();
    this._channel = null;
    try {
      this._channel = new BroadcastChannel("pickleOffice");
      this._channel.onmessage = (e) => {
        if (e.data && e.data.type === "sync") {
          this.data = this._load();
          this.onChange("remote");
        }
      };
    } catch {
      /* BroadcastChannel 미지원 */
    }
    window.addEventListener("storage", (e) => {
      if (e.key === LS_KEY) {
        this.data = this._load();
        this.onChange("remote");
      }
    });
  }

  _load() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          messages: parsed.messages || [],
          tasks: parsed.tasks || [],
          memos: parsed.memos || [],
          agents: parsed.agents && parsed.agents.length ? parsed.agents : SEED_AGENTS.map((a) => ({ ...a }))
        };
      }
    } catch {
      /* 깨진 데이터는 새로 시작 */
    }
    const fresh = seedLocal();
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(fresh));
    } catch {
      /* ignore */
    }
    return fresh;
  }

  _save(notify = true) {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(this.data));
    } catch {
      /* ignore */
    }
    if (notify) {
      try {
        this._channel && this._channel.postMessage({ type: "sync" });
      } catch {
        /* ignore */
      }
      this.onChange("local");
    }
  }

  async init() {
    return this.snapshot();
  }

  snapshot() {
    return {
      agents: [...this.data.agents].sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0)),
      messages: [...this.data.messages].sort((a, b) => new Date(a.created_at) - new Date(b.created_at)),
      tasks: [...this.data.tasks].sort((a, b) => new Date(b.requested_at) - new Date(a.requested_at)),
      memos: [...this.data.memos].sort((a, b) => new Date(b.updated_at || b.created_at) - new Date(a.updated_at || a.created_at))
    };
  }

  async sendMessage({ room, sender, body, mentions }) {
    const msg = { id: uid(), room, sender, body, mentions: mentions || [], created_at: nowIso() };
    this.data.messages.push(msg);
    this._save();
    return msg;
  }

  async addTask(task) {
    const row = {
      id: uid(),
      title: task.title,
      detail: task.detail || "",
      assignee: task.assignee || "오이",
      status: task.status || "대기 중",
      result: "",
      requested_at: nowIso(),
      updated_at: nowIso()
    };
    this.data.tasks.push(row);
    this._save();
    return row;
  }

  async updateTask(id, patch) {
    const row = this.data.tasks.find((t) => t.id === id);
    if (!row) return null;
    Object.assign(row, patch, { updated_at: nowIso() });
    this._save();
    return row;
  }

  async deleteTask(id) {
    this.data.tasks = this.data.tasks.filter((t) => t.id !== id);
    this._save();
  }

  async addMemo(memo) {
    const row = {
      id: uid(),
      title: memo.title || "",
      body: memo.body || "",
      author: memo.author || "현아",
      created_at: nowIso(),
      updated_at: nowIso()
    };
    this.data.memos.push(row);
    this._save();
    return row;
  }

  async updateMemo(id, patch) {
    const row = this.data.memos.find((m) => m.id === id);
    if (!row) return null;
    Object.assign(row, patch, { updated_at: nowIso() });
    this._save();
    return row;
  }

  async deleteMemo(id) {
    this.data.memos = this.data.memos.filter((m) => m.id !== id);
    this._save();
  }

  /* 브리핑: 같은 날짜는 덮어쓰고, 없으면 새 행으로 남긴다 */
  async upsertBriefing(dateStr, body, author = "오이") {
    const title = briefingTitle(dateStr);
    const row = this.data.memos.find((m) => String(m.title || "").trim() === title);
    if (row) {
      Object.assign(row, { body: body || "", author, updated_at: nowIso() });
      this._save();
      return row;
    }
    return this.addMemo({ title, body: body || "", author });
  }

  listBriefings() {
    return (this.snapshot().memos || [])
      .map((m) => ({ ...m, date: parseBriefingDate(m.title) }))
      .filter((m) => m.date)
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }

  async touchAgent(id, patch) {
    const row = this.data.agents.find((a) => a.id === id);
    if (!row) return null;
    Object.assign(row, patch, { last_seen: patch.last_seen || nowIso() });
    this._save();
    return row;
  }

  destroy() {
    try {
      this._channel && this._channel.close();
    } catch {
      /* ignore */
    }
  }
}

/* ---------------- Supabase 저장소 ---------------- */

class SupabaseStore {
  constructor(client, onChange) {
    this.mode = "supabase";
    this.client = client;
    this.onChange = onChange;
    this.state = { agents: [], messages: [], tasks: [], memos: [] };
    this._channel = null;
  }

  async init() {
    await this.refreshAll();
    this._subscribe();
    return this.snapshot();
  }

  async refreshAll() {
    const [agents, messages, tasks, memos] = await Promise.all([
      this.client.from("agents").select("*").order("sort_order", { ascending: true }),
      this.client.from("messages").select("*").order("created_at", { ascending: true }).limit(500),
      this.client.from("tasks").select("*").order("requested_at", { ascending: false }).limit(300),
      this.client.from("memos").select("*").order("updated_at", { ascending: false }).limit(300)
    ]);
    if (agents.data) this.state.agents = agents.data;
    if (messages.data) this.state.messages = messages.data;
    if (tasks.data) this.state.tasks = tasks.data;
    if (memos.data) this.state.memos = memos.data;
  }

  _subscribe() {
    this._channel = this.client
      .channel("pickle-office-realtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, () => this._sync("messages"))
      .on("postgres_changes", { event: "*", schema: "public", table: "tasks" }, () => this._sync("tasks"))
      .on("postgres_changes", { event: "*", schema: "public", table: "memos" }, () => this._sync("memos"))
      .on("postgres_changes", { event: "*", schema: "public", table: "agents" }, () => this._sync("agents"))
      .subscribe();
  }

  async _sync(table) {
    const { data, error } = await this.client.from(table).select("*");
    if (error || !data) return;
    if (table === "messages") this.state.messages = data.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    if (table === "tasks") this.state.tasks = data.sort((a, b) => new Date(b.requested_at) - new Date(a.requested_at));
    if (table === "memos") this.state.memos = data.sort((a, b) => new Date(b.updated_at || b.created_at) - new Date(a.updated_at || a.created_at));
    if (table === "agents") this.state.agents = data.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
    this.onChange("remote");
  }

  snapshot() {
    return {
      agents: this.state.agents,
      messages: this.state.messages,
      tasks: this.state.tasks,
      memos: this.state.memos
    };
  }

  async sendMessage({ room, sender, body, mentions }) {
    const { data, error } = await this.client
      .from("messages")
      .insert({ room, sender, body, mentions: mentions || [] })
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  async addTask(task) {
    const { data, error } = await this.client
      .from("tasks")
      .insert({
        title: task.title,
        detail: task.detail || "",
        assignee: task.assignee || "오이",
        status: task.status || "대기 중",
        result: ""
      })
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  async updateTask(id, patch) {
    const { data, error } = await this.client
      .from("tasks")
      .update({ ...patch, updated_at: nowIso() })
      .eq("id", id)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  async deleteTask(id) {
    const { error } = await this.client.from("tasks").delete().eq("id", id);
    if (error) throw error;
  }

  async addMemo(memo) {
    const { data, error } = await this.client
      .from("memos")
      .insert({ title: memo.title || "", body: memo.body || "", author: memo.author || "현아" })
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  async updateMemo(id, patch) {
    const { data, error } = await this.client
      .from("memos")
      .update({ ...patch, updated_at: nowIso() })
      .eq("id", id)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  async deleteMemo(id) {
    const { error } = await this.client.from("memos").delete().eq("id", id);
    if (error) throw error;
  }

  /* 브리핑: 같은 날짜 행이 있으면 본문만 갱신, 없으면 새로 넣는다 */
  async upsertBriefing(dateStr, body, author = "오이") {
    const title = briefingTitle(dateStr);
    const { data: found, error: findErr } = await this.client
      .from("memos")
      .select("id")
      .eq("title", title)
      .limit(1);
    if (findErr) throw findErr;
    if (found && found.length) {
      await this.updateMemo(found[0].id, { body: body || "", author });
      return found[0];
    }
    return this.addMemo({ title, body: body || "", author });
  }

  listBriefings() {
    return (this.state.memos || [])
      .map((m) => ({ ...m, date: parseBriefingDate(m.title) }))
      .filter((m) => m.date)
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }

  async touchAgent(id, patch) {
    const { data, error } = await this.client
      .from("agents")
      .update({ ...patch, last_seen: patch.last_seen || nowIso() })
      .eq("id", id)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  destroy() {
    try {
      this._channel && this.client.removeChannel(this._channel);
    } catch {
      /* ignore */
    }
  }
}

/* ---------------- 팩토리 ---------------- */

export async function createStore(config, onChange) {
  const url = config && config.supabaseUrl;
  const key = config && config.supabaseAnonKey;

  if (url && key && /^https?:\/\//.test(url)) {
    try {
      const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
      const client = createClient(url, key, { realtime: { params: { eventsPerSecond: 5 } } });
      const store = new SupabaseStore(client, onChange);
      const snap = await store.init();
      if (!snap.agents || snap.agents.length === 0) {
        /* 에이전트 시드가 비어 있으면 조용히 채운다 */
        await client.from("agents").upsert(SEED_AGENTS, { onConflict: "id" });
        await store.refreshAll();
      }
      return store;
    } catch (err) {
      console.warn("[비서실] Supabase 연결 실패, 로컬 모드로 전환:", err);
      const local = new LocalStore(onChange);
      local.fallbackReason = String(err && err.message ? err.message : err);
      await local.init();
      return local;
    }
  }

  const local = new LocalStore(onChange);
  await local.init();
  return local;
}
