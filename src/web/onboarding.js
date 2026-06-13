const $ = (id) => document.getElementById(id);
const show = (id) => {
  for (const s of document.querySelectorAll("section")) s.classList.add("hidden");
  $(id).classList.remove("hidden");
};

let tenantId = localStorage.getItem("otto.tenantId");
let demoMode = true;
let interviewQs = [];
let interviewIdx = 0;
const interviewAnswers = {};

// Resume mid-flow (e.g. back from Google OAuth redirect).
const params = new URLSearchParams(location.search);
if (params.get("tenant")) {
  tenantId = params.get("tenant");
  localStorage.setItem("otto.tenantId", tenantId);
}
if (params.get("step") === "ticker" && tenantId) {
  show("step-ticker");
  openTicker();
}

$("btn-start").onclick = async () => {
  const name = $("name").value.trim();
  const phone = $("phone").value.trim();
  if (!name || !phone) return alert("Name and mobile number, please.");
  const res = await fetch("/api/onboarding/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, phone }),
  }).then((r) => r.json());
  tenantId = res.tenantId;
  demoMode = res.demo;
  localStorage.setItem("otto.tenantId", tenantId);
  if (demoMode) {
    $("btn-connect").textContent = "Connect the demo inbox (Bob Hartley, SF landlord)";
    $("demo-note").textContent = "Demo mode: a realistic golden inbox stands in for Gmail. Set GOOGLE_CLIENT_ID to go live.";
  }
  show("step-connect");
};

$("btn-connect").onclick = async () => {
  if (demoMode) {
    await fetch("/api/onboarding/connect/demo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tenantId }),
    });
    show("step-ticker");
    openTicker();
  } else {
    const { url } = await fetch(`/api/onboarding/google/url?tenantId=${tenantId}`).then((r) => r.json());
    location.href = url;
  }
};

function tick(type, text) {
  const el = document.createElement("div");
  el.className = "tick";
  el.innerHTML = `<span class="tag ${type}">${type}</span><span></span>`;
  el.lastChild.textContent = text;
  $("ticker").appendChild(el);
  $("ticker").scrollTop = $("ticker").scrollHeight;
}

function openTicker() {
  const es = new EventSource(`/api/onboarding/ticker/${tenantId}`);
  es.onmessage = (m) => {
    const e = JSON.parse(m.data);
    if (e.type === "interview") {
      interviewQs = e.data || [];
      interviewIdx = 0;
      $("interview").classList.remove("hidden");
      renderQuestion();
      tick("status", "Interview started alongside the deep read.");
      return;
    }
    if (e.type === "briefing") {
      $("briefing-text").textContent = e.text;
      // Let the user finish the interview before flipping, unless it's done.
      if (interviewIdx >= interviewQs.length) showBriefing();
      else window._briefingReady = true;
      return;
    }
    if (e.type === "done") { es.close(); return; }
    tick(e.type, e.text);
  };
  es.onerror = () => es.close();
}

function renderQuestion() {
  if (interviewIdx >= interviewQs.length) {
    finishInterview();
    return;
  }
  const q = interviewQs[interviewIdx];
  $("iv-question").innerHTML = `<p><strong></strong></p>`;
  $("iv-question").querySelector("strong").textContent = q.text;
  $("iv-chips").innerHTML = "";
  for (const chip of q.chips) {
    const b = document.createElement("button");
    b.className = "chip";
    b.textContent = chip;
    b.onclick = () => answer(chip);
    $("iv-chips").appendChild(b);
  }
  $("iv-free").value = "";
}

function answer(text) {
  interviewAnswers[interviewQs[interviewIdx].id] = text;
  interviewIdx++;
  renderQuestion();
}

$("iv-send").onclick = () => {
  const v = $("iv-free").value.trim();
  if (v) answer(v);
};
$("iv-free").addEventListener("keydown", (e) => { if (e.key === "Enter") $("iv-send").click(); });

async function finishInterview() {
  $("interview").innerHTML = "<h2>Got it. Finishing the read…</h2>";
  await fetch("/api/onboarding/interview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tenantId, answers: interviewAnswers }),
  });
  if (window._briefingReady || $("briefing-text").textContent) showBriefing();
  else {
    // briefing event may still be on its way; poll the messages as a fallback
    const iv = setInterval(async () => {
      if ($("briefing-text").textContent) { clearInterval(iv); showBriefing(); }
      const msgs = await fetch(`/api/messages/${tenantId}`).then((r) => r.json());
      const brief = msgs.find((m) => m.role === "assistant");
      if (brief) { clearInterval(iv); $("briefing-text").textContent = brief.content; showBriefing(); }
    }, 1500);
  }
}

function showBriefing() {
  show("step-briefing");
}

$("btn-open").onclick = () => (location.href = "/app");
