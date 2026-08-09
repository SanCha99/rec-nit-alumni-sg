import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SIGNUP_FUNCTION_URL, ASSOCIATION_NAME } from "./config.js";

const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

const state = {
  session: null,
  myProfile: null,
  admins: [],
  directory: [],
  view: "grid", // grid | list
  search: "",
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function initials(name) {
  if (!name) return "?";
  return name.trim().split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() || "").join("");
}

function isEmail(s) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s); }
function normalizePhone(raw) {
  let digits = raw.replace(/\D/g, "");
  if (digits.length === 8) digits = "65" + digits;
  digits = digits.replace(/^0+/, "");
  return digits;
}
function authEmailForIdentifier(identifier) {
  const id = identifier.trim();
  if (isEmail(id)) return id.toLowerCase();
  const digits = normalizePhone(id);
  return `p${digits}@phone.alumni.local`;
}

// ---------- AUTH ----------

function setAuthMsg(msg, type) {
  const el = $("#authMsg");
  el.textContent = msg;
  el.className = "auth-msg" + (type ? " " + type : "");
  el.classList.toggle("hidden", !msg);
}

$("#tabLogin").addEventListener("click", () => switchAuthTab("login"));
$("#tabSignup").addEventListener("click", () => switchAuthTab("signup"));

function switchAuthTab(tab) {
  $("#tabLogin").classList.toggle("active", tab === "login");
  $("#tabSignup").classList.toggle("active", tab === "signup");
  $("#loginForm").classList.toggle("hidden", tab !== "login");
  $("#signupForm").classList.toggle("hidden", tab !== "signup");
  setAuthMsg("");
}

$("#loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  setAuthMsg("");
  const identifier = $("#loginIdentifier").value.trim();
  const password = $("#loginPassword").value;
  const email = authEmailForIdentifier(identifier);
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    setAuthMsg("Couldn't sign in. Check your email/phone and password.", "error");
    return;
  }
  await onAuthed();
});

$("#signupForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  setAuthMsg("");
  const identifier = $("#signupIdentifier").value.trim();
  const password = $("#signupPassword").value;
  const fullName = $("#signupName").value.trim();
  if (!identifier || !password || !fullName) {
    setAuthMsg("Please fill in all fields.", "error");
    return;
  }
  const btn = e.target.querySelector("button[type=submit]");
  btn.disabled = true;
  try {
    const resp = await fetch(SIGNUP_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier, password, full_name: fullName }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      setAuthMsg(data.error || "Sign up failed.", "error");
      btn.disabled = false;
      return;
    }
    const email = data.auth_email;
    const { error: signInErr } = await supabase.auth.signInWithPassword({ email, password });
    if (signInErr) {
      setAuthMsg("Account created — please sign in.", "success");
      switchAuthTab("login");
      btn.disabled = false;
      return;
    }
    if (!data.matched) {
      setAuthMsg("Welcome! Your account is pending review by an admin before your profile appears in the directory.", "success");
    }
    await onAuthed();
  } catch (err) {
    setAuthMsg("Something went wrong. Please try again.", "error");
  }
  btn.disabled = false;
});

$("#logoutBtn").addEventListener("click", async () => {
  await supabase.auth.signOut();
  location.reload();
});

async function onAuthed() {
  const { data: { session } } = await supabase.auth.getSession();
  state.session = session;
  if (!session) return;

  $("#authScreen").classList.add("hidden");
  $("#appScreen").classList.remove("hidden");
  $("#logoutBtn").classList.remove("hidden");

  await loadMyProfile();
  await Promise.all([loadDirectory(), loadAdmins(), loadAnnouncements(), loadEvents()]);
  renderMyProfileButton();
  renderAdminTools();
}

async function loadMyProfile() {
  const { data } = await supabase
    .from("profiles")
    .select("*")
    .eq("auth_user_id", state.session.user.id)
    .maybeSingle();
  state.myProfile = data;
}

async function loadAdmins() {
  const { data } = await supabase.from("profiles").select("full_name, email").eq("is_admin", true);
  state.admins = data || [];
  const banner = $("#adminContactList");
  if (banner) banner.textContent = (data || []).map(a => a.full_name).join(", ");
}

// ---------- DIRECTORY ----------

async function loadDirectory() {
  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .in("claim_status", ["unclaimed", "claimed"])
    .order("full_name");
  if (error) {
    console.error(error);
    return;
  }
  state.directory = data || [];
  renderDirectory();
  const heroCount = $("#heroCount");
  if (heroCount) heroCount.textContent = state.directory.length;
}

function matchesFilters(p) {
  const q = state.search.trim().toLowerCase();
  if (!q) return true;
  const haystack = [
    p.full_name,
    p.employer,
    p.branch,
    p.degree,
    p.grad_year,
    p.residence_area,
    ...(p.interests || []),
  ].filter(Boolean).join(" ").toLowerCase();
  return haystack.includes(q);
}

function renderDirectory() {
  const list = state.directory.filter(matchesFilters);
  $("#resultCount").textContent = `${list.length} alumni`;
  const container = $("#directory");
  container.className = "directory " + (state.view === "grid" ? "grid-view" : "list-view");
  container.innerHTML = "";
  if (list.length === 0) {
    container.innerHTML = '<div class="empty-note">No matches. Try a different search or filter.</div>';
    return;
  }
  for (const p of list) {
    container.appendChild(renderCard(p));
  }
}

function avatarHTML(p, sizeClass) {
  if (p.photo_url) return `<div class="${sizeClass}"><img src="${p.photo_url}" alt=""></div>`;
  return `<div class="${sizeClass}">${initials(p.full_name)}</div>`;
}

const EMAIL_ICON = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"></rect><path d="m2 7 10 6 10-6"></path></svg>`;
const PHONE_ICON = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"></path></svg>`;
const LINKEDIN_ICON = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path></svg>`;

function normalizeUrl(url) {
  if (!url) return "";
  const trimmed = url.trim();
  if (!trimmed) return "";
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function contactIconsHTML(p) {
  const icons = [];
  if (p.email) icons.push(`<span title="Email on file">${EMAIL_ICON}</span>`);
  if (p.phone) icons.push(`<span title="Phone on file">${PHONE_ICON}</span>`);
  if (p.linkedin_url && p.linkedin_url.trim()) icons.push(`<span title="LinkedIn profile">${LINKEDIN_ICON}</span>`);
  return icons.length ? `<div class="card-contact-icons">${icons.join("")}</div>` : "";
}

function renderCard(p) {
  const div = document.createElement("div");
  div.className = "card";
  const gradLine = [p.degree, p.branch, p.grad_year ? `'${String(p.grad_year).slice(-2)}` : null].filter(Boolean).join(" · ");
  div.innerHTML = `
    ${contactIconsHTML(p)}
    ${avatarHTML(p, "avatar")}
    <p class="card-name">${escapeHTML(p.full_name)}${p.is_admin ? '<span class="badge">Admin</span>' : ""}</p>
    <p class="card-meta">${escapeHTML(gradLine)}</p>
    ${p.employer ? `<p class="card-employer">${escapeHTML(p.employer)}</p>` : ""}
  `;
  div.addEventListener("click", () => openProfileModal(p));
  return div;
}

function escapeHTML(s) {
  if (s == null) return "";
  return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

$("#searchInput").addEventListener("input", (e) => { state.search = e.target.value; renderDirectory(); });
$("#gridViewBtn").addEventListener("click", () => setView("grid"));
$("#listViewBtn").addEventListener("click", () => setView("list"));

function setView(v) {
  state.view = v;
  $("#gridViewBtn").classList.toggle("active", v === "grid");
  $("#listViewBtn").classList.toggle("active", v === "list");
  renderDirectory();
}

// ---------- PROFILE MODAL ----------

function openProfileModal(p) {
  const isMe = state.myProfile && p.id === state.myProfile.id;
  const gradLine = [p.degree, p.branch, p.grad_year].filter(Boolean).join(" · ");
  const interests = (p.interests || []).map(i => `<span class="tag">${escapeHTML(i)}</span>`).join("");
  const contactSubject = encodeURIComponent(`REC/NIT Alumni SG — message via directory`);
  const adminEmails = state.admins.map(a => a.email).filter(Boolean).join(",");

  $("#modalRoot").innerHTML = `
    <div class="modal-backdrop" id="backdrop">
      <div class="modal">
        <button class="btn btn-ghost modal-close" id="closeModal">Close</button>
        ${avatarHTML(p, "avatar-lg")}
        <h2>${escapeHTML(p.full_name)}${p.is_admin ? '<span class="badge">Admin</span>' : ""}</h2>
        <div class="detail-row"><span class="lbl">Degree</span><span>${escapeHTML(gradLine) || "—"}</span></div>
        ${p.employer ? `<div class="detail-row"><span class="lbl">Currently</span><span>${escapeHTML(p.employer)}</span></div>` : ""}
        ${p.residence_area ? `<div class="detail-row"><span class="lbl">Singapore</span><span>${escapeHTML(p.residence_area)}</span></div>` : ""}
        ${p.email ? `<div class="detail-row"><span class="lbl">Email</span><span>${escapeHTML(p.email)}</span></div>` : ""}
        ${p.phone ? `<div class="detail-row"><span class="lbl">Phone</span><span>${escapeHTML(p.phone)}</span></div>` : ""}
        ${p.linkedin_url && p.linkedin_url.trim() ? `<div class="detail-row"><span class="lbl">LinkedIn</span><a href="${escapeHTML(normalizeUrl(p.linkedin_url))}" target="_blank" rel="noopener">View profile</a></div>` : ""}
        ${p.bio ? `<div class="detail-row"><span class="lbl">About</span><span>${escapeHTML(p.bio)}</span></div>` : ""}
        ${interests ? `<div style="margin-top:10px">${interests}</div>` : ""}
        <div style="margin-top:20px; display:flex; gap:8px; flex-wrap:wrap;">
          ${isMe ? '<button class="btn btn-primary" id="editMyProfileBtn">Edit my profile</button>' :
            `<a class="btn" href="mailto:${adminEmails}?subject=${contactSubject}&body=${encodeURIComponent('Hi, I would like to get in touch with ' + p.full_name + ' from the alumni directory.')}">Contact via committee</a>`}
        </div>
      </div>
    </div>
  `;
  $("#closeModal").addEventListener("click", closeModal);
  $("#backdrop").addEventListener("click", (e) => { if (e.target.id === "backdrop") closeModal(); });
  if (isMe) $("#editMyProfileBtn")?.addEventListener("click", () => { closeModal(); openEditModal(); });
}

function closeModal() { $("#modalRoot").innerHTML = ""; }

function renderMyProfileButton() {
  const btn = $("#myProfileBtn");
  btn.classList.remove("hidden");
  btn.addEventListener("click", () => openEditModal());
}

// ---------- EDIT MY PROFILE ----------

function openEditModal() {
  const p = state.myProfile || {};
  $("#modalRoot").innerHTML = `
    <div class="modal-backdrop" id="backdrop">
      <div class="modal">
        <button class="btn btn-ghost modal-close" id="closeModal">Close</button>
        <h2>Edit my profile</h2>
        <form id="editForm">
          <div class="field">
            <label>Photo</label>
            <div id="avatarPreview">${avatarHTML(p, "avatar-lg")}</div>
            <input type="file" id="photoInput" accept="image/*">
            ${p.photo_url ? '<button type="button" class="btn btn-ghost" id="removePhotoBtn" style="margin-top:6px;">Remove photo</button>' : ""}
          </div>
          <div class="field"><label>Full name</label><input id="f_full_name" value="${escapeHTML(p.full_name || "")}" required></div>
          <div class="row-2">
            <div class="field"><label>Degree</label><input id="f_degree" value="${escapeHTML(p.degree || "")}" placeholder="B.Tech, M.Tech, MCA..."></div>
            <div class="field"><label>Branch / Major</label><input id="f_branch" value="${escapeHTML(p.branch || "")}" placeholder="Mechanical, ECE..."></div>
          </div>
          <div class="field"><label>Year of graduation</label><input id="f_grad_year" type="number" min="1959" max="2030" value="${p.grad_year || ""}"></div>
          <div class="field"><label>Current employer / role</label><input id="f_employer" value="${escapeHTML(p.employer || "")}" placeholder="e.g. Senior Engineer, Keppel"></div>
          <div class="field"><label>Areas of interest</label><input id="f_interests" value="${escapeHTML((p.interests || []).join(", "))}" placeholder="Comma separated: sports, movies, travel"></div>
          <div class="field"><label>Residence area in Singapore</label><input id="f_residence" value="${escapeHTML(p.residence_area || "")}"></div>
          <div class="field"><label>LinkedIn URL</label><input id="f_linkedin" value="${escapeHTML(p.linkedin_url || "")}"></div>
          <div class="field"><label>About / memories</label><textarea id="f_bio" rows="3">${escapeHTML(p.bio || "")}</textarea></div>
          <div class="row-2">
            <div class="field"><label>Email</label><input id="f_email" value="${escapeHTML(p.email || "")}"></div>
            <div class="field"><label>Phone</label><input id="f_phone" value="${escapeHTML(p.phone || "")}"></div>
          </div>
          <p class="auth-hint">Email and phone are shown to signed-in alumni when they open your profile card.</p>
          <div id="editMsg" class="auth-msg hidden"></div>
          <div style="margin-top:18px; display:flex; gap:8px;">
            <button type="submit" class="btn btn-primary">Save changes</button>
          </div>
        </form>

        <div style="margin-top:24px; border-top:1px solid var(--border); padding-top:18px;">
          <h3 style="font-size:14px; margin-bottom:10px;">Change password</h3>
          <form id="passwordForm">
            <div class="row-2">
              <div class="field"><label>New password / PIN</label>
                <div class="pw-wrap"><input id="pw_new" type="password" minlength="6" required><button type="button" class="pw-toggle" data-for="pw_new">Show</button></div>
              </div>
              <div class="field"><label>Confirm</label>
                <div class="pw-wrap"><input id="pw_confirm" type="password" minlength="6" required><button type="button" class="pw-toggle" data-for="pw_confirm">Show</button></div>
              </div>
            </div>
            <div id="pwMsg" class="auth-msg hidden"></div>
            <button type="submit" class="btn">Update password</button>
          </form>
        </div>
      </div>
    </div>
  `;
  $("#closeModal").addEventListener("click", closeModal);
  $("#backdrop").addEventListener("click", (e) => { if (e.target.id === "backdrop") closeModal(); });
  $("#editForm").addEventListener("submit", saveMyProfile);
  $("#passwordForm").addEventListener("submit", changePassword);

  const removeBtn = $("#removePhotoBtn");
  if (removeBtn) {
    removeBtn.addEventListener("click", () => {
      $("#editForm").dataset.removePhoto = "1";
      $("#avatarPreview").innerHTML = avatarHTML({ ...p, photo_url: null }, "avatar-lg");
      removeBtn.remove();
    });
  }
}

async function changePassword(e) {
  e.preventDefault();
  const msg = $("#pwMsg");
  msg.classList.add("hidden");
  const pw1 = $("#pw_new").value;
  const pw2 = $("#pw_confirm").value;
  if (pw1.length < 6) {
    msg.textContent = "Password must be at least 6 characters.";
    msg.className = "auth-msg error";
    return;
  }
  if (pw1 !== pw2) {
    msg.textContent = "Passwords don't match.";
    msg.className = "auth-msg error";
    return;
  }
  const btn = e.target.querySelector("button[type=submit]");
  btn.disabled = true;
  const { error } = await supabase.auth.updateUser({ password: pw1 });
  btn.disabled = false;
  if (error) {
    msg.textContent = "Couldn't update: " + error.message;
    msg.className = "auth-msg error";
    return;
  }
  msg.textContent = "Password updated.";
  msg.className = "auth-msg success";
  e.target.reset();
}

async function saveMyProfile(e) {
  e.preventDefault();
  const msg = $("#editMsg");
  msg.classList.add("hidden");
  const btn = e.target.querySelector("button[type=submit]");
  btn.disabled = true;

  // Guard against a stale/expired session before writing anything — getSession()
  // auto-refreshes if possible; if it can't, bail out with a clear message
  // instead of letting a write silently fail with a confusing RLS error.
  const { data: { session: freshSession } } = await supabase.auth.getSession();
  if (!freshSession) {
    msg.textContent = "Your session has expired. Please sign out and sign in again, then retry.";
    msg.className = "auth-msg error";
    btn.disabled = false;
    return;
  }
  state.session = freshSession;

  let photo_url = state.myProfile?.photo_url || null;
  if (e.target.dataset.removePhoto === "1") photo_url = null;
  const file = $("#photoInput").files[0];
  if (file) {
    const path = `${state.session.user.id}/${Date.now()}-${file.name}`;
    let { error: upErr } = await supabase.storage.from("profile-photos").upload(path, file, { upsert: true });
    if (upErr && /row-level security|jwt/i.test(upErr.message || "")) {
      // Token looked valid but the server disagreed — force a hard refresh and retry once.
      const { data: refreshed } = await supabase.auth.refreshSession();
      if (refreshed?.session) {
        state.session = refreshed.session;
        ({ error: upErr } = await supabase.storage.from("profile-photos").upload(path, file, { upsert: true }));
      }
    }
    if (upErr) {
      msg.textContent = "Photo upload failed: " + upErr.message + ". Try signing out and back in, then upload again.";
      msg.className = "auth-msg error";
      btn.disabled = false;
      return;
    }
    const { data: pub } = supabase.storage.from("profile-photos").getPublicUrl(path);
    photo_url = pub.publicUrl;
  }

  const payload = {
    full_name: $("#f_full_name").value.trim(),
    degree: $("#f_degree").value.trim() || null,
    branch: $("#f_branch").value.trim() || null,
    grad_year: $("#f_grad_year").value ? parseInt($("#f_grad_year").value) : null,
    employer: $("#f_employer").value.trim() || null,
    interests: $("#f_interests").value.split(",").map(s => s.trim()).filter(Boolean),
    residence_area: $("#f_residence").value.trim() || null,
    linkedin_url: $("#f_linkedin").value.trim() || null,
    bio: $("#f_bio").value.trim() || null,
    email: $("#f_email").value.trim() || null,
    phone: $("#f_phone").value.trim() || null,
    photo_url,
  };

  const { error } = await supabase.from("profiles").update(payload).eq("auth_user_id", state.session.user.id);
  if (error) {
    msg.textContent = "Couldn't save: " + error.message;
    msg.className = "auth-msg error";
    btn.disabled = false;
    return;
  }
  await loadMyProfile();
  await loadDirectory();
  closeModal();
}

// ---------- ANNOUNCEMENTS ----------

async function loadAnnouncements() {
  const { data } = await supabase.from("announcements").select("*").order("pinned", { ascending: false }).order("created_at", { ascending: false }).limit(8);
  const bar = $("#announceBar");
  const wrap = $("#announceItems");
  const dup = $("#announceItemsDup");
  if (!data || data.length === 0) { bar.classList.add("hidden"); return; }
  bar.classList.remove("hidden");
  const html = data.map(a => `<span class="announce-pill"><strong>${escapeHTML(a.title)}</strong> — ${escapeHTML(a.body)}</span>`).join("");
  wrap.innerHTML = html;
  if (dup) dup.innerHTML = html;
  const track = $("#announceTrack");
  if (track) {
    const seconds = Math.max(18, data.length * 8);
    track.style.animationDuration = seconds + "s";
  }
}

// ---------- MANAGE ANNOUNCEMENTS (admin) ----------

function announcementViewHTML(a) {
  return `
    <p class="card-name">${escapeHTML(a.title)}</p>
    <p class="card-meta">${escapeHTML(a.body)}</p>
    <div style="margin-top:8px; display:flex; gap:8px;">
      <button class="btn" data-action="edit">Edit</button>
      <button class="btn btn-danger" data-action="delete">Delete</button>
    </div>
  `;
}

function announcementEditHTML(a) {
  return `
    <div class="field"><label>Title</label><input type="text" data-f="title" value="${escapeHTML(a.title)}"></div>
    <div class="field"><label>Message</label><textarea rows="2" data-f="body">${escapeHTML(a.body)}</textarea></div>
    <div style="display:flex; gap:8px;">
      <button class="btn btn-primary" data-action="save">Save</button>
      <button class="btn" data-action="cancel">Cancel</button>
    </div>
  `;
}

function wireAnnouncementRow(row, a) {
  row.innerHTML = announcementViewHTML(a);
  row.querySelector('[data-action="edit"]').addEventListener("click", () => {
    row.innerHTML = announcementEditHTML(a);
    row.querySelector('[data-action="save"]').addEventListener("click", async () => {
      const title = row.querySelector('[data-f="title"]').value.trim();
      const body = row.querySelector('[data-f="body"]').value.trim();
      if (!title || !body) return;
      const saveBtn = row.querySelector('[data-action="save"]');
      saveBtn.disabled = true;
      await supabase.from("announcements").update({ title, body }).eq("id", a.id);
      a.title = title; a.body = body;
      wireAnnouncementRow(row, a);
      await loadAnnouncements();
    });
    row.querySelector('[data-action="cancel"]').addEventListener("click", () => wireAnnouncementRow(row, a));
  });
  row.querySelector('[data-action="delete"]').addEventListener("click", async () => {
    if (!confirm(`Delete this announcement?\n\n"${a.title}"`)) return;
    await supabase.from("announcements").delete().eq("id", a.id);
    row.remove();
    await loadAnnouncements();
  });
}

async function loadAnnouncementsManageList() {
  const { data } = await supabase.from("announcements").select("*").order("created_at", { ascending: false });
  const container = $("#announcementsManageList");
  if (!container) return;
  container.innerHTML = "";
  if (!data || data.length === 0) {
    container.innerHTML = '<div class="empty-note">No announcements yet.</div>';
    return;
  }
  for (const a of data) {
    const row = document.createElement("div");
    row.className = "card";
    row.style.cursor = "default";
    row.style.marginTop = "10px";
    container.appendChild(row);
    wireAnnouncementRow(row, a);
  }
}

// ---------- EVENTS ----------

async function loadEvents() {
  const { data: events } = await supabase.from("events").select("*").order("event_date", { ascending: false }).limit(6);
  const container = $("#eventsList");
  if (!events || events.length === 0) {
    container.innerHTML = '<div class="empty-note">No events yet. Check back after the next meetup!</div>';
    return;
  }
  container.innerHTML = "";
  for (const ev of events) {
    const { data: photos } = await supabase.from("event_photos").select("*").eq("event_id", ev.id).limit(6);
    const div = document.createElement("div");
    div.className = "card";
    div.style.cursor = "default";
    div.innerHTML = `
      <p class="card-name">${escapeHTML(ev.title)}</p>
      <p class="card-meta">${ev.event_date || ""}</p>
      ${ev.description ? `<p class="card-employer">${escapeHTML(ev.description)}</p>` : ""}
      <div class="photo-grid" style="margin-top:10px;">
        ${(photos || []).map(ph => `<img src="${escapeHTML(ph.photo_url)}" alt="" data-full="${escapeHTML(ph.photo_url)}">`).join("")}
      </div>
      <div style="margin-top:10px;">
        <input type="file" accept="image/*" id="evphoto_${ev.id}">
        <button class="btn" data-ev="${ev.id}" id="evupload_${ev.id}">Add a photo</button>
      </div>
    `;
    container.appendChild(div);
    div.querySelector(`#evupload_${ev.id}`).addEventListener("click", () => uploadEventPhoto(ev.id));
    div.querySelectorAll(".photo-grid img").forEach(img => {
      img.addEventListener("click", () => openPhotoLightbox(img.dataset.full));
    });
  }
}

function openPhotoLightbox(url) {
  $("#modalRoot").innerHTML = `
    <div class="modal-backdrop" id="backdrop">
      <div class="lightbox">
        <button class="btn btn-ghost modal-close" id="closeModal">Close</button>
        <img src="${escapeHTML(url)}" alt="">
      </div>
    </div>
  `;
  $("#closeModal").addEventListener("click", closeModal);
  $("#backdrop").addEventListener("click", (e) => { if (e.target.id === "backdrop") closeModal(); });
}

async function uploadEventPhoto(eventId) {
  const input = $(`#evphoto_${eventId}`);
  const file = input.files[0];
  if (!file) return;
  const path = `${eventId}/${Date.now()}-${file.name}`;
  const { error: upErr } = await supabase.storage.from("event-photos").upload(path, file);
  if (upErr) { alert("Upload failed: " + upErr.message); return; }
  const { data: pub } = supabase.storage.from("event-photos").getPublicUrl(path);
  await supabase.from("event_photos").insert({
    event_id: eventId,
    photo_url: pub.publicUrl,
    uploaded_by: state.myProfile?.id || null,
  });
  await loadEvents();
}

// ---------- ADMIN TOOLS ----------

function renderAdminTools() {
  const panel = $("#adminPanel");
  if (!state.myProfile?.is_admin) { panel.classList.add("hidden"); return; }
  panel.classList.remove("hidden");
  loadPendingMembers();
  loadCommittee();
  setupCommitteeSearch();
  loadAnnouncementsManageList();

  $("#postAnnouncementForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = $("#annTitle").value.trim();
    const body = $("#annBody").value.trim();
    if (!title || !body) return;
    await supabase.from("announcements").insert({ title, body, created_by: state.myProfile.id });
    $("#annTitle").value = ""; $("#annBody").value = "";
    await loadAnnouncements();
    await loadAnnouncementsManageList();
  });

  $("#postEventForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = $("#evTitle").value.trim();
    const date = $("#evDate").value;
    const desc = $("#evDesc").value.trim();
    if (!title) return;
    await supabase.from("events").insert({ title, event_date: date || null, description: desc || null, created_by: state.myProfile.id });
    $("#evTitle").value = ""; $("#evDate").value = ""; $("#evDesc").value = "";
    await loadEvents();
  });
}

async function loadPendingMembers() {
  const { data } = await supabase.from("profiles").select("*").eq("claim_status", "pending_new");
  const list = $("#pendingList");
  if (!data || data.length === 0) {
    list.innerHTML = '<div class="empty-note">No pending sign-ups.</div>';
    return;
  }
  list.innerHTML = "";
  for (const p of data) {
    const row = document.createElement("div");
    row.className = "card";
    row.style.cursor = "default";
    row.innerHTML = `
      <p class="card-name">${escapeHTML(p.full_name)}</p>
      <p class="card-meta">${escapeHTML(p.email || p.phone || "")}</p>
      <div style="margin-top:8px; display:flex; gap:8px;">
        <button class="btn btn-primary" data-id="${p.id}" data-action="approve">Approve</button>
        <button class="btn btn-danger" data-id="${p.id}" data-action="reject">Reject</button>
      </div>
    `;
    list.appendChild(row);
  }
  list.querySelectorAll("button").forEach(btn => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.id;
      if (btn.dataset.action === "approve") {
        await supabase.from("profiles").update({ claim_status: "claimed" }).eq("id", id);
      } else {
        await supabase.from("profiles").delete().eq("id", id);
      }
      await loadPendingMembers();
      await loadDirectory();
    });
  });
}

// ---------- COMMITTEE MANAGEMENT ----------

async function loadCommittee() {
  const { data } = await supabase
    .from("profiles")
    .select("id, full_name, office_bearers(id, role_title)")
    .eq("is_admin", true)
    .order("full_name");
  const list = $("#committeeCurrentList");
  if (!data || data.length === 0) {
    list.innerHTML = '<div class="empty-note">No admins yet.</div>';
    return;
  }
  list.innerHTML = "";
  for (const p of data) {
    const ob = (p.office_bearers && p.office_bearers[0]) || null;
    const row = document.createElement("div");
    row.className = "card";
    row.style.cursor = "default";
    row.innerHTML = `
      <p class="card-name">${escapeHTML(p.full_name)}</p>
      <div class="row-2" style="margin-top:8px; align-items:end;">
        <div class="field" style="margin-bottom:0;">
          <label>Role title</label>
          <input type="text" value="${escapeHTML(ob?.role_title || "Admin")}" data-role-input="${p.id}" placeholder="e.g. President">
        </div>
        <div style="display:flex; gap:8px;">
          <button class="btn" data-action="save-role" data-id="${p.id}" data-ob="${ob?.id || ""}">Save title</button>
          <button class="btn btn-danger" data-action="remove-admin" data-id="${p.id}" data-ob="${ob?.id || ""}">Remove</button>
        </div>
      </div>
    `;
    list.appendChild(row);
  }
  list.querySelectorAll("button").forEach(btn => {
    btn.addEventListener("click", async () => {
      const profileId = btn.dataset.id;
      const obId = btn.dataset.ob;
      if (btn.dataset.action === "save-role") {
        const input = list.querySelector(`[data-role-input="${profileId}"]`);
        const title = input.value.trim() || "Admin";
        if (obId) {
          await supabase.from("office_bearers").update({ role_title: title }).eq("id", obId);
        } else {
          await supabase.from("office_bearers").insert({ profile_id: profileId, role_title: title, term_start: new Date().toISOString().slice(0, 10), display_order: 0 });
        }
        await loadCommittee();
      } else if (btn.dataset.action === "remove-admin") {
        if (profileId === state.myProfile.id) {
          alert("You can't remove your own admin access from here — ask another admin.");
          return;
        }
        await supabase.from("profiles").update({ is_admin: false }).eq("id", profileId);
        if (obId) await supabase.from("office_bearers").delete().eq("id", obId);
        await loadCommittee();
        await loadDirectory();
      }
    });
  });
}

function setupCommitteeSearch() {
  const input = $("#committeeSearch");
  const results = $("#committeeSearchResults");
  input.value = "";
  results.innerHTML = "";
  input.addEventListener("input", () => {
    const q = input.value.trim().toLowerCase();
    results.innerHTML = "";
    if (!q) return;
    const matches = state.directory.filter(p => !p.is_admin && p.full_name.toLowerCase().includes(q)).slice(0, 8);
    for (const p of matches) {
      const row = document.createElement("div");
      row.className = "card";
      row.style.cursor = "default";
      row.innerHTML = `
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
          <span>${escapeHTML(p.full_name)}</span>
          <div style="display:flex; gap:8px;">
            <input type="text" placeholder="Role title" id="newrole_${p.id}" style="width:160px;">
            <button class="btn btn-primary" data-add="${p.id}">Make admin</button>
          </div>
        </div>
      `;
      results.appendChild(row);
    }
    results.querySelectorAll("button[data-add]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.add;
        const title = $(`#newrole_${id}`).value.trim() || "Admin";
        btn.disabled = true;
        await supabase.from("profiles").update({ is_admin: true }).eq("id", id);
        await supabase.from("office_bearers").insert({ profile_id: id, role_title: title, term_start: new Date().toISOString().slice(0, 10), display_order: 0 });

        const { data: prov, error: provErr } = await supabase.functions.invoke("admin-provision-login", { body: { profile_id: id } });
        if (provErr) {
          let msg = provErr.message;
          try {
            if (provErr.context) {
              const j = await provErr.context.json();
              if (j?.error) msg = j.error;
            }
          } catch (_) { /* ignore */ }
          alert("Made admin, but couldn't prepare the welcome email: " + msg);
        } else {
          openAdminWelcomeEmail(prov, title);
        }

        input.value = "";
        results.innerHTML = "";
        await loadCommittee();
        await loadDirectory();
      });
    });
  });
}

function openAdminWelcomeEmail(result, roleTitle) {
  const siteUrl = window.location.origin + window.location.pathname;
  const subject = "You're now an admin — NITW Alumni Singapore Chapter";
  let body;
  if (result.provisioned) {
    body = `Hi ${result.full_name},\n\n` +
      `You've been made an admin (${roleTitle}) of the NITW Alumni Singapore Chapter directory.\n\n` +
      `Site: ${siteUrl}\n` +
      `Your login: ${result.login_identifier}\n` +
      `Temporary password: ${result.default_password}\n\n` +
      `Please sign in and change your password right away:\n` +
      `1. Go to the site and sign in with the login and password above.\n` +
      `2. Click "My profile" (top right).\n` +
      `3. Scroll to "Change password" and set your own.\n\n` +
      `Thanks for helping run things!`;
  } else {
    body = `Hi ${result.full_name},\n\n` +
      `You've been made an admin (${roleTitle}) of the NITW Alumni Singapore Chapter directory.\n\n` +
      `Site: ${siteUrl}\n` +
      `Sign in with your existing account to access the committee tools.\n\n` +
      `Thanks for helping run things!`;
  }
  if (result.email) {
    window.location.href = `mailto:${encodeURIComponent(result.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  } else {
    alert(`${result.full_name} has no email on file. Share this with them directly (e.g. WhatsApp):\n\n${body}`);
  }
}

// ---------- PASSWORD PEEK (delegated, works for any .pw-toggle button added later) ----------

document.addEventListener("click", (e) => {
  const btn = e.target.closest(".pw-toggle");
  if (!btn) return;
  const input = document.getElementById(btn.dataset.for);
  if (!input) return;
  const showing = input.type === "text";
  input.type = showing ? "password" : "text";
  btn.textContent = showing ? "Show" : "Hide";
});

// ---------- INIT ----------

$("#assocName").textContent = ASSOCIATION_NAME;
$("#assocNameFooter").textContent = ASSOCIATION_NAME;

(async function init() {
  const { data: { session } } = await supabase.auth.getSession();
  if (session) {
    await onAuthed();
  }
})();

supabase.auth.onAuthStateChange((event) => {
  if (event === "SIGNED_OUT") location.reload();
});
