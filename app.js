(function () {
  "use strict";

  const SESSION_TOKEN_KEY = "office_session_token";
  const SESSION_USER_KEY = "office_session_user";
  const FEED_STORAGE_KEY = "office_command_feed_v1";
  const ACKED_IDS_KEY = "office_muse_acked_ids_v1";
  const ROOM_HIDDEN_BEFORE_KEY = "office_agent_room_hidden_ids_v1";
  const CONFIG_STORAGE_KEY = "office_runtime_config_v1";
  const POLL_INTERVAL_MS = 25000;
  const ROOM_POLL_INTERVAL_MS = 28000;
  const MAX_MESSAGE_LEN = 4000;

  let pollTimer = null;
  let roomPollTimer = null;
  let rateLimited = false;
  let lastRoomItems = [];

  const els = {
    connectionStatus: document.getElementById("connectionStatus"),
    userBadge: document.getElementById("userBadge"),
    signOutBtn: document.getElementById("signOutBtn"),
    alertBanner: document.getElementById("alertBanner"),
    loginView: document.getElementById("loginView"),
    dashboardView: document.getElementById("dashboardView"),
    relayUrlInput: document.getElementById("relayUrlInput"),
    googleClientIdInput: document.getElementById("googleClientIdInput"),
    saveConfigBtn: document.getElementById("saveConfigBtn"),
    googleSignInBtn: document.getElementById("googleSignInBtn"),
    loginHint: document.getElementById("loginHint"),
    pollStatus: document.getElementById("pollStatus"),
    clearFeedBtn: document.getElementById("clearFeedBtn"),
    commandFeed: document.getElementById("commandFeed"),
    commandForm: document.getElementById("commandForm"),
    targetSelect: document.getElementById("targetSelect"),
    targetDesc: document.getElementById("targetDesc"),
    messageInput: document.getElementById("messageInput"),
    sendBtn: document.getElementById("sendBtn"),
    charCount: document.getElementById("charCount"),
    tabBtns: Array.from(document.querySelectorAll(".tab-btn")),
    tabCommand: document.getElementById("tab-command"),
    tabAgentRoom: document.getElementById("tab-agent-room"),
    roomPollStatus: document.getElementById("roomPollStatus"),
    roomClearBtn: document.getElementById("roomClearBtn"),
    roomMessages: document.getElementById("roomMessages"),
    roomForm: document.getElementById("roomForm"),
    roomInput: document.getElementById("roomInput"),
    roomSendBtn: document.getElementById("roomSendBtn"),
  };

  function readRuntimeConfig() {
    const base = window.OFFICE_CONFIG || {};
    let saved = {};
    try {
      saved = JSON.parse(sessionStorage.getItem(CONFIG_STORAGE_KEY) || "{}");
    } catch (_) {
      saved = {};
    }
    return {
      relayBaseUrl: (saved.relayBaseUrl || base.RELAY_BASE_URL || "").replace(/\/+$/, ""),
      googleClientId: (saved.googleClientId || base.GOOGLE_CLIENT_ID || "").trim(),
    };
  }

  function saveRuntimeConfig(relayBaseUrl, googleClientId) {
    sessionStorage.setItem(
      CONFIG_STORAGE_KEY,
      JSON.stringify({
        relayBaseUrl: relayBaseUrl.trim().replace(/\/+$/, ""),
        googleClientId: googleClientId.trim(),
      })
    );
  }

  function getSessionToken() {
    return sessionStorage.getItem(SESSION_TOKEN_KEY) || "";
  }

  function getFeed() {
    try {
      const parsed = JSON.parse(sessionStorage.getItem(FEED_STORAGE_KEY) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveFeed(items) {
    sessionStorage.setItem(FEED_STORAGE_KEY, JSON.stringify(items.slice(-200)));
  }

  function getAckedIds() {
    try {
      const parsed = JSON.parse(sessionStorage.getItem(ACKED_IDS_KEY) || "[]");
      return new Set(Array.isArray(parsed) ? parsed : []);
    } catch (_) {
      return new Set();
    }
  }

  function addAckedId(id) {
    const set = getAckedIds();
    set.add(id);
    sessionStorage.setItem(ACKED_IDS_KEY, JSON.stringify(Array.from(set).slice(-300)));
  }

  function showAlert(msg) {
    if (!msg) {
      els.alertBanner.textContent = "";
      els.alertBanner.classList.add("hidden");
      return;
    }
    els.alertBanner.textContent = msg;
    els.alertBanner.classList.remove("hidden");
  }

  function stopPolling(reason) {
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (roomPollTimer !== null) {
      clearInterval(roomPollTimer);
      roomPollTimer = null;
    }
    if (reason) {
      els.pollStatus.textContent = reason;
      if (els.roomPollStatus) els.roomPollStatus.textContent = reason;
    }
  }

  function handleRateLimit() {
    rateLimited = true;
    stopPolling("속도 제한(429)으로 폴링 일시 정지");
    showAlert("요청 속도 제한(429 Too Many Requests)이 발생했습니다. 작업을 멈췄으니 잠시 후 다시 시도해 주세요.");
  }

  function formatTime(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
  }

  function renderFeed() {
    const items = getFeed();
    els.commandFeed.textContent = "";

    if (items.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "아직 보낸 지시가 없어요. 아래에서 대상을 고르고 메시지를 보내 보세요.";
      els.commandFeed.appendChild(empty);
      return;
    }

    items.forEach((item) => {
      const card = document.createElement("article");
      card.className = "feed-item";

      const head = document.createElement("div");
      head.className = "feed-item-head";

      const badge = document.createElement("span");
      const isMuse = item.target === "muse";
      badge.className = `badge ${isMuse ? "badge-muse" : "badge-pickle"}`;
      badge.textContent = isMuse ? "🔮 메타 뮤즈" : "⚡ 피클AI";

      const status = document.createElement("span");
      status.className = "status-tag";
      const timeText = formatTime(item.replied_at || item.created_at);
      if (item.status === "done") {
        status.textContent = `완료 ${timeText}`;
      } else if (item.status === "local") {
        status.textContent = `기록됨 ${timeText}`;
      } else {
        status.textContent = `대기 중 ${timeText}`;
      }

      head.appendChild(badge);
      head.appendChild(status);

      const text = document.createElement("div");
      text.className = "feed-text";
      text.textContent = item.message || "";

      card.appendChild(head);
      card.appendChild(text);

      if (item.reply) {
        const reply = document.createElement("div");
        reply.className = "feed-reply";
        reply.textContent = item.reply;
        card.appendChild(reply);
      }

      els.commandFeed.appendChild(card);
    });

    els.commandFeed.scrollTop = els.commandFeed.scrollHeight;
  }

  function updateTargetMeta() {
    const isMuse = els.targetSelect.value === "muse";
    if (isMuse) {
      els.targetDesc.textContent = "릴레이 큐를 통해 메타 뮤즈에게 전달됩니다 (25초마다 답변 확인)";
      els.messageInput.placeholder = "메타 뮤즈에게 보낼 지시를 입력하세요 (최대 4,000자)";
    } else {
      els.targetDesc.textContent = "피클AI 지시 기록 (현재 탭 sessionStorage에만 보관)";
      els.messageInput.placeholder = "피클AI 지시 메모를 입력하세요";
    }
  }

  async function apiFetch(path, options = {}) {
    const cfg = readRuntimeConfig();
    if (!cfg.relayBaseUrl) {
      throw new Error("릴레이 서버 주소가 설정되지 않았습니다.");
    }
    const token = getSessionToken();
    const headers = Object.assign({ "Content-Type": "application/json" }, options.headers || {});
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const resp = await fetch(`${cfg.relayBaseUrl}${path}`, {
      method: options.method || "GET",
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });

    if (resp.status === 429) {
      handleRateLimit();
      throw new Error("RATE_LIMITED");
    }
    if (resp.status === 401) {
      signOut("세션이 만료되었습니다. 다시 로그인해 주세요.");
      throw new Error("UNAUTHORIZED");
    }

    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || data.ok === false) {
      throw new Error(data.error || `HTTP_${resp.status}`);
    }
    return data;
  }

  async function pollReplies() {
    if (rateLimited || !getSessionToken()) return;
    try {
      const data = await apiFetch("/api/muse-chat/replies");
      const items = Array.isArray(data.items) ? data.items : [];
      if (items.length === 0) {
        els.pollStatus.textContent = `메타 뮤즈 답변 대기 · 마지막 확인 ${new Date().toLocaleTimeString("ko-KR")}`;
        return;
      }

      const feed = getFeed();
      const acked = getAckedIds();
      let changed = false;

      for (const replyItem of items) {
        if (!replyItem || !replyItem.id || acked.has(replyItem.id)) {
          continue;
        }
        const existing = feed.find((f) => f.id === replyItem.id);
        if (existing) {
          existing.reply = replyItem.reply;
          existing.status = "done";
          existing.replied_at = replyItem.replied_at || new Date().toISOString();
        } else {
          feed.push({
            id: replyItem.id,
            target: "muse",
            message: replyItem.message || "",
            reply: replyItem.reply || "",
            status: "done",
            created_at: replyItem.created_at || new Date().toISOString(),
            replied_at: replyItem.replied_at || new Date().toISOString(),
          });
        }
        changed = true;
      }

      if (changed) {
        saveFeed(feed);
        renderFeed();
      }

      // Acknowledge immediately after rendering in the feed
      for (const replyItem of items) {
        if (!replyItem || !replyItem.id || acked.has(replyItem.id)) {
          continue;
        }
        await apiFetch("/api/muse-chat/ack", {
          method: "POST",
          body: { id: replyItem.id },
        });
        addAckedId(replyItem.id);
      }

      els.pollStatus.textContent = `메타 뮤즈 답변 반영 완료 · ${new Date().toLocaleTimeString("ko-KR")}`;
    } catch (err) {
      if (err.message !== "RATE_LIMITED" && err.message !== "UNAUTHORIZED") {
        els.pollStatus.textContent = `폴링 오류: ${err.message}`;
      }
    }
  }

  function getRoomHiddenIds() {
    try {
      const parsed = JSON.parse(sessionStorage.getItem(ROOM_HIDDEN_BEFORE_KEY) || "[]");
      return new Set(Array.isArray(parsed) ? parsed : []);
    } catch (_) {
      return new Set();
    }
  }

  function addRoomHiddenIds(ids) {
    const set = getRoomHiddenIds();
    ids.forEach((id) => set.add(id));
    sessionStorage.setItem(ROOM_HIDDEN_BEFORE_KEY, JSON.stringify(Array.from(set).slice(-500)));
  }

  function formatDateDivider(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleDateString("ko-KR", {
      year: "numeric",
      month: "long",
      day: "numeric",
      weekday: "long",
    });
  }

  function renderAgentRoom(items) {
    const hidden = getRoomHiddenIds();
    const visible = items.filter((it) => it && !hidden.has(it.event_id));
    els.roomMessages.textContent = "";

    if (visible.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "표시할 대화가 없어요. 아래에서 메타 뮤즈에게 말을 걸어 보세요.";
      els.roomMessages.appendChild(empty);
      return;
    }

    let prevDate = "";
    visible.forEach((item) => {
      const dateLabel = formatDateDivider(item.timestamp);
      if (dateLabel && dateLabel !== prevDate) {
        const div = document.createElement("div");
        div.className = "date-divider";
        div.textContent = dateLabel;
        els.roomMessages.appendChild(div);
        prevDate = dateLabel;
      }

      const isMine = item.role === "user";
      const row = document.createElement("div");
      row.className = `chat-row ${isMine ? "mine" : "other"}`;

      if (!isMine) {
        const avatar = document.createElement("div");
        const isMuse = item.role === "muse";
        avatar.className = `avatar ${isMuse ? "muse" : "pickle"}`;
        avatar.textContent = isMuse ? "🔮" : "⚡";
        row.appendChild(avatar);
      }

      const col = document.createElement("div");
      col.className = "bubble-col";

      if (!isMine) {
        const sender = document.createElement("div");
        sender.className = "sender-name";
        sender.textContent = item.sender || (item.role === "muse" ? "메타 뮤즈" : "피클AI");
        col.appendChild(sender);
      }

      const line = document.createElement("div");
      line.className = "bubble-line";

      const bubble = document.createElement("div");
      bubble.className = "bubble";
      bubble.textContent = item.text || "";

      const meta = document.createElement("div");
      meta.className = "msg-meta";
      if (!item.read) {
        const unread = document.createElement("span");
        unread.className = "unread-dot";
        unread.textContent = "1";
        meta.appendChild(unread);
      }
      const timeEl = document.createElement("span");
      timeEl.textContent = formatTime(item.timestamp);
      meta.appendChild(timeEl);

      line.appendChild(bubble);
      line.appendChild(meta);
      col.appendChild(line);
      row.appendChild(col);
      els.roomMessages.appendChild(row);
    });

    els.roomMessages.scrollTop = els.roomMessages.scrollHeight;
  }

  async function pollAgentRoom() {
    if (rateLimited || !getSessionToken()) return;
    try {
      const data = await apiFetch("/api/agent-chat/feed");
      const items = Array.isArray(data.items) ? data.items : [];
      lastRoomItems = items;
      renderAgentRoom(items);
      els.roomPollStatus.textContent = `28초마다 자동 갱신 · ${new Date().toLocaleTimeString("ko-KR")}`;
    } catch (err) {
      if (err.message !== "RATE_LIMITED" && err.message !== "UNAUTHORIZED") {
        els.roomPollStatus.textContent = `갱신 오류: ${err.message}`;
      }
    }
  }

  async function handleRoomSubmit(event) {
    event.preventDefault();
    if (rateLimited) return;
    const message = els.roomInput.value.trim();
    if (!message) return;
    if (message.length > MAX_MESSAGE_LEN) {
      showAlert(`메시지는 최대 ${MAX_MESSAGE_LEN}자까지 보낼 수 있어요.`);
      return;
    }

    showAlert("");
    els.roomSendBtn.disabled = true;
    try {
      await apiFetch("/api/muse-chat/send", {
        method: "POST",
        body: { message, source: "agent-room" },
      });
      els.roomInput.value = "";
      await pollAgentRoom();
    } catch (err) {
      if (err.message !== "RATE_LIMITED" && err.message !== "UNAUTHORIZED") {
        showAlert(`전송 실패: ${err.message}`);
      }
    } finally {
      els.roomSendBtn.disabled = false;
    }
  }

  function switchTab(tabName) {
    els.tabBtns.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tabName);
    });
    els.tabCommand.classList.toggle("hidden", tabName !== "command");
    els.tabAgentRoom.classList.toggle("hidden", tabName !== "agent-room");
    if (tabName === "agent-room" && getSessionToken()) {
      pollAgentRoom();
    }
  }

  function startPolling() {
    stopPolling();
    rateLimited = false;
    pollReplies();
    pollAgentRoom();
    pollTimer = setInterval(pollReplies, POLL_INTERVAL_MS);
    roomPollTimer = setInterval(pollAgentRoom, ROOM_POLL_INTERVAL_MS);
  }

  function renderAuthState() {
    const token = getSessionToken();
    let user = null;
    try {
      user = JSON.parse(sessionStorage.getItem(SESSION_USER_KEY) || "null");
    } catch (_) {
      user = null;
    }

    if (token) {
      els.loginView.classList.add("hidden");
      els.dashboardView.classList.remove("hidden");
      els.signOutBtn.classList.remove("hidden");
      els.userBadge.classList.remove("hidden");
      els.userBadge.textContent = user && user.name ? user.name : "로그인됨";
      els.connectionStatus.textContent = "Google 세션 연결됨";
      renderFeed();
      startPolling();
    } else {
      stopPolling("로그인이 필요합니다");
      els.loginView.classList.remove("hidden");
      els.dashboardView.classList.add("hidden");
      els.signOutBtn.classList.add("hidden");
      els.userBadge.classList.add("hidden");
      els.connectionStatus.textContent = "로그인 대기";
      initGoogleButton();
    }
  }

  function signOut(alertMsg) {
    stopPolling();
    sessionStorage.removeItem(SESSION_TOKEN_KEY);
    sessionStorage.removeItem(SESSION_USER_KEY);
    if (alertMsg) showAlert(alertMsg);
    renderAuthState();
  }

  async function handleGoogleCredential(response) {
    showAlert("");
    const cfg = readRuntimeConfig();
    if (!cfg.relayBaseUrl) {
      showAlert("먼저 릴레이 서버 주소를 입력하고 [연결 설정 적용]을 눌러 주세요.");
      return;
    }
    try {
      const resp = await fetch(`${cfg.relayBaseUrl}/api/auth/google`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id_token: response.credential }),
      });
      if (resp.status === 429) {
        handleRateLimit();
        return;
      }
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.ok || !data.session_token) {
        showAlert(`로그인 실패: ${data.error || resp.status}`);
        return;
      }
      sessionStorage.setItem(SESSION_TOKEN_KEY, data.session_token);
      sessionStorage.setItem(SESSION_USER_KEY, JSON.stringify(data.user || {}));
      renderAuthState();
    } catch (err) {
      showAlert(`인증 서버 연결 실패: ${err.message}`);
    }
  }

  function initGoogleButton() {
    const cfg = readRuntimeConfig();
    els.relayUrlInput.value = cfg.relayBaseUrl;
    els.googleClientIdInput.value = cfg.googleClientId;
    els.googleSignInBtn.textContent = "";

    if (!cfg.googleClientId || !cfg.relayBaseUrl) {
      els.loginHint.textContent = "릴레이 서버 주소와 Google OAuth Client ID를 입력한 뒤 [연결 설정 적용]을 눌러 주세요.";
      return;
    }

    if (!window.google || !window.google.accounts || !window.google.accounts.id) {
      els.loginHint.textContent = "Google 로그인 스크립트를 불러오는 중이에요...";
      setTimeout(initGoogleButton, 500);
      return;
    }

    window.google.accounts.id.initialize({
      client_id: cfg.googleClientId,
      callback: handleGoogleCredential,
    });
    window.google.accounts.id.renderButton(els.googleSignInBtn, {
      theme: "outline",
      size: "large",
      text: "signin_with",
    });
    els.loginHint.textContent = "Google 계정으로 로그인하면 메타 뮤즈 채팅을 바로 사용할 수 있어요.";
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (rateLimited) return;

    const target = els.targetSelect.value;
    const message = els.messageInput.value.trim();
    if (!message) return;
    if (message.length > MAX_MESSAGE_LEN) {
      showAlert(`메시지는 최대 ${MAX_MESSAGE_LEN}자까지 보낼 수 있어요.`);
      return;
    }

    showAlert("");
    els.sendBtn.disabled = true;

    try {
      if (target === "muse") {
        const res = await apiFetch("/api/muse-chat/send", {
          method: "POST",
          body: { message, source: "web" },
        });
        const feed = getFeed();
        feed.push({
          id: res.id,
          target: "muse",
          message,
          reply: null,
          status: "pending",
          created_at: new Date().toISOString(),
          replied_at: null,
        });
        saveFeed(feed);
      } else {
        const feed = getFeed();
        feed.push({
          id: `pk_${Date.now()}`,
          target: "pickle",
          message,
          reply: "피클AI 지시는 피클 앱 대화창 또는 별도 연결 채널에서 처리됩니다.",
          status: "local",
          created_at: new Date().toISOString(),
          replied_at: new Date().toISOString(),
        });
        saveFeed(feed);
      }

      els.messageInput.value = "";
      els.charCount.textContent = `0 / ${MAX_MESSAGE_LEN}`;
      renderFeed();
    } catch (err) {
      if (err.message !== "RATE_LIMITED" && err.message !== "UNAUTHORIZED") {
        showAlert(`전송 실패: ${err.message}`);
      }
    } finally {
      els.sendBtn.disabled = false;
    }
  }

  // Event bindings
  els.saveConfigBtn.addEventListener("click", () => {
    saveRuntimeConfig(els.relayUrlInput.value, els.googleClientIdInput.value);
    showAlert("");
    initGoogleButton();
  });

  els.signOutBtn.addEventListener("click", () => signOut(""));
  els.targetSelect.addEventListener("change", updateTargetMeta);
  els.messageInput.addEventListener("input", () => {
    els.charCount.textContent = `${els.messageInput.value.length} / ${MAX_MESSAGE_LEN}`;
  });
  els.clearFeedBtn.addEventListener("click", () => {
    sessionStorage.removeItem(FEED_STORAGE_KEY);
    renderFeed();
  });
  els.commandForm.addEventListener("submit", handleSubmit);
  els.tabBtns.forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });
  els.roomForm.addEventListener("submit", handleRoomSubmit);
  els.roomClearBtn.addEventListener("click", () => {
    // Client-side hide only; never deletes server data.
    addRoomHiddenIds(lastRoomItems.map((it) => it.event_id).filter(Boolean));
    renderAgentRoom(lastRoomItems);
  });

  updateTargetMeta();
  renderAuthState();
})();
