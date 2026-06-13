const tenantId = localStorage.getItem("otto.tenantId");
if (!tenantId) location.href = "/";

const $ = (id) => document.getElementById(id);
const api = (p, opts) => fetch(`/api${p}`, opts).then((r) => r.json());
const esc = (s) => { const d = document.createElement("div"); d.textContent = s; return d.innerHTML; };

let activeTab = "approvals";

// --- chat ---
async function loadMessages() {
  const msgs = await api(`/messages/${tenantId}`);
  const box = $("msgs");
  box.innerHTML = "";
  for (const m of msgs) {
    const el = document.createElement("div");
    el.className = `msg ${m.role === "user" ? "user" : m.channel === "brief" ? "brief" : "assistant"}`;
    el.textContent = m.content;
    const meta = document.createElement("div");
    meta.className = "meta";
    meta.textContent = `${m.channel} · ${new Date(m.createdAt).toLocaleString()}`;
    el.appendChild(meta);
    box.appendChild(el);
  }
  box.scrollTop = box.scrollHeight;
}

async function send() {
  const text = $("box").value.trim();
  if (!text) return;
  $("box").value = "";
  const box = $("msgs");
  const el = document.createElement("div");
  el.className = "msg user";
  el.textContent = text;
  box.appendChild(el);
  box.scrollTop = box.scrollHeight;
  const thinking = document.createElement("div");
  thinking.className = "msg assistant";
  thinking.textContent = "…";
  box.appendChild(thinking);
  await api("/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tenantId, text }),
  });
  await loadMessages();
  refreshTab();
}
$("send").onclick = send;
$("box").addEventListener("keydown", (e) => { if (e.key === "Enter") send(); });

$("btn-brief").onclick = async () => {
  $("btn-brief").disabled = true;
  await api(`/brief/${tenantId}`, { method: "POST" });
  $("btn-brief").disabled = false;
  loadMessages();
};

// --- tabs ---
for (const b of document.querySelectorAll(".tabs button")) {
  b.onclick = () => {
    document.querySelector(".tabs button.active")?.classList.remove("active");
    b.classList.add("active");
    activeTab = b.dataset.tab;
    refreshTab();
  };
}

async function refreshTab() {
  const body = $("tabbody");
  if (activeTab === "approvals") {
    const items = await api(`/approvals/${tenantId}`);
    const pending = items.filter((a) => a.status === "pending");
    $("approvals-badge").innerHTML = pending.length ? `<span class="badge">${pending.length}</span>` : "";
    body.innerHTML = items.length ? "" : `<p class="small">Nothing waiting on you. Otto asks here before anything leaves the building.</p>`;
    for (const a of items) {
      const el = document.createElement("div");
      el.className = "item";
      el.innerHTML = `<div class="kind">${esc(a.kind)} · ${esc(a.status)}</div>
        <div>${esc(a.summary)}</div>
        <pre>${esc(JSON.stringify(a.payload, null, 2))}</pre>
        ${a.status === "pending" ? `<div class="actions">
          <button class="success" data-id="${a.id}" data-d="approved">Approve</button>
          <button class="danger" data-id="${a.id}" data-d="denied">Deny</button></div>` : ""}`;
      body.appendChild(el);
    }
    for (const b of body.querySelectorAll(".actions button")) {
      b.onclick = async () => {
        await api(`/approvals/${b.dataset.id}/resolve`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ decision: b.dataset.d }),
        });
        refreshTab();
      };
    }
  }
  if (activeTab === "findings") {
    const items = await api(`/findings/${tenantId}`);
    body.innerHTML = items.length ? "" : `<p class="small">No findings yet.</p>`;
    for (const f of items) {
      const el = document.createElement("div");
      el.className = "item";
      el.innerHTML = `<div class="kind">${esc(f.kind)}</div><div><strong>${esc(f.title)}</strong></div>
        <div class="small">${esc(f.detail)}</div><div class="small">source: ${esc(f.sourceRef)}</div>`;
      body.appendChild(el);
    }
  }
  if (activeTab === "automations") {
    const items = await api(`/automations/${tenantId}`);
    body.innerHTML = items.length ? "" : `<p class="small">No automations yet — ask Otto to set one up.</p>`;
    for (const a of items) {
      const el = document.createElement("div");
      el.className = "item";
      el.innerHTML = `<div><strong>${esc(a.name)}</strong> <span class="small">(${esc(a.schedule)})</span></div>
        <div class="small">${esc(a.task)}</div>
        <div class="small">last run: ${a.lastRunAt ? new Date(a.lastRunAt).toLocaleString() : "never"}</div>
        <div class="actions">
          <button class="secondary" data-run="${a.id}">Run now</button>
          <button class="secondary" data-toggle="${a.id}" data-en="${a.enabled ? 0 : 1}">${a.enabled ? "Disable" : "Enable"}</button>
        </div>`;
      body.appendChild(el);
    }
    for (const b of body.querySelectorAll("[data-run]")) {
      b.onclick = async () => { b.disabled = true; await api(`/automations/${b.dataset.run}/run`, { method: "POST" }); refreshTab(); loadMessages(); };
    }
    for (const b of body.querySelectorAll("[data-toggle]")) {
      b.onclick = async () => {
        await api(`/automations/${b.dataset.toggle}/toggle`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ enabled: b.dataset.en === "1" }),
        });
        refreshTab();
      };
    }
  }
  if (activeTab === "activity") {
    const items = await api(`/audit/${tenantId}`);
    body.innerHTML = items.length ? "" : `<p class="small">No activity yet.</p>`;
    for (const e of items) {
      const el = document.createElement("div");
      el.className = "item";
      el.innerHTML = `<div class="kind">${esc(e.actor)} · ${esc(e.action)}</div>
        <div class="small">${esc(e.detail)}</div>
        <div class="small">${new Date(e.createdAt).toLocaleString()}</div>`;
      body.appendChild(el);
    }
  }
  if (activeTab === "workspace") {
    const files = await api(`/workspace/${tenantId}/files`);
    body.innerHTML = `<p class="small">Your business brain is readable files. Click any of them — export anytime.</p><div class="filelist"></div><div id="fileview"></div>`;
    const list = body.querySelector(".filelist");
    for (const f of files) {
      const b = document.createElement("button");
      b.textContent = f;
      b.onclick = async () => {
        const { content } = await api(`/workspace/${tenantId}/file?path=${encodeURIComponent(f)}`);
        body.querySelector("#fileview").innerHTML = `<div class="item"><div class="kind">${esc(f)}</div><pre>${esc(content)}</pre></div>`;
      };
      list.appendChild(b);
    }
  }
}

// --- boot ---
(async () => {
  const t = await api(`/tenant/${tenantId}`);
  if (t && t.name) $("tenant-name").textContent = `· ${t.name}${t.businessType !== "unknown" ? " · " + t.businessType.replace("_", " ") : ""}`;
  await loadMessages();
  await refreshTab();
  setInterval(refreshTab, 12000);
  setInterval(loadMessages, 20000);
})();
