(function () {
  "use strict";

  const API_URL = (window.UOK_CP_CONFIG && window.UOK_CP_CONFIG.apiUrl) || "https://uok-research-integrity-api.uok-physplan.workers.dev";

  const AUTO_REFRESH_MS = 10000;

  const state = {
    username: "",
    isLoggedIn: false,
    isRefreshing: false,
    autoRefreshTimer: null,
    activeTab: "overview",
    colleges: [],
    logins: { offset: 0, limit: 50, total: 0 },
    logs: { offset: 0, limit: 50, total: 0 },
    reports: { offset: 0, limit: 50, total: 0 }
  };

  function escapeHtml(val) {
    return String(val === null || val === undefined ? "" : val)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function sanitizeUrl(url) {
    const s = String(url || "").trim();
    return /^https?:\/\//i.test(s) ? s : "";
  }

  function formatDateTime(iso) {
    if (!iso) return "—";
    try {
      const d = new Date(iso);
      if (isNaN(d.getTime())) return String(iso);
      return d.toLocaleString("ar-IQ", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit"
      });
    } catch (e) {
      return String(iso);
    }
  }

  function actionLabel(action) {
    const map = {
      login: { text: "تسجيل دخول كلية", cls: "bg-indigo-50 text-indigo-800 border-indigo-200" },
      logout: { text: "تسجيل خروج", cls: "bg-slate-100 text-slate-700 border-slate-200" },
      save_report: { text: "حفظ / تصدير محضر", cls: "bg-emerald-50 text-emerald-800 border-emerald-200" },
      get_records: { text: "استعراض المحاضر", cls: "bg-sky-50 text-sky-800 border-sky-200" },
      scopus_lookup: { text: "فحص سكوباس", cls: "bg-amber-50 text-amber-800 border-amber-200" },
      verify_college_code: { text: "فتح الأرشيف", cls: "bg-teal-50 text-teal-800 border-teal-200" },
      verify_settings: { text: "دخول الإعدادات", cls: "bg-purple-50 text-purple-800 border-purple-200" },
      admin_login: { text: "دخول لوحة التحكم", cls: "bg-slate-900 text-emerald-300 border-slate-700" },
      admin_logout: { text: "خروج لوحة التحكم", cls: "bg-slate-200 text-slate-800 border-slate-300" }
    };
    const item = map[action] || { text: action || "عملية", cls: "bg-slate-100 text-slate-700 border-slate-200" };
    return `<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${item.cls}">${escapeHtml(item.text)}</span>`;
  }

  function statusBadge(status) {
    if (status === "success") {
      return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200"><i class="fa-solid fa-check text-[9px]"></i> ناجح</span>';
    }
    return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200"><i class="fa-solid fa-xmark text-[9px]"></i> فاشل</span>';
  }

  async function apiPost(payload) {
    const res = await fetch(API_URL, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({ ok: false, error: "استجابة غير صالحة من الخادم." }));
    if (res.status === 401 && payload.action !== "admin_login") {
      showLoginView();
    }
    return { status: res.status, data };
  }

  function startAutoRefresh() {
    stopAutoRefresh();
    state.autoRefreshTimer = setInterval(() => {
      if (!state.isLoggedIn || state.isRefreshing) return;
      if (document.visibilityState !== "visible") return;
      const modal = document.getElementById("modal-report-detail");
      if (modal && !modal.classList.contains("hidden")) return;
      refreshCurrentTab(true);
    }, AUTO_REFRESH_MS);
  }

  function stopAutoRefresh() {
    if (state.autoRefreshTimer) {
      clearInterval(state.autoRefreshTimer);
      state.autoRefreshTimer = null;
    }
  }

  function showLoginView() {
    state.isLoggedIn = false;
    stopAutoRefresh();
    document.getElementById("view-dashboard").classList.add("hidden");
    document.getElementById("view-login").classList.remove("hidden");
  }

  function showDashboardView() {
    state.isLoggedIn = true;
    document.getElementById("view-login").classList.add("hidden");
    document.getElementById("view-dashboard").classList.remove("hidden");
    const lbl = document.getElementById("admin-username-label");
    if (lbl) lbl.textContent = state.username || "admin";
    startAutoRefresh();
  }

  function populateCollegeSelects(colleges) {
    const ids = ["logins-filter-college", "logs-filter-college", "reports-filter-college"];
    ids.forEach((id) => {
      const sel = document.getElementById(id);
      if (!sel) return;
      const currentVal = sel.value || "all";
      sel.innerHTML = '<option value="all">جميع الكليات</option>' + colleges.map((c) =>
        `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`
      ).join("");
      sel.value = currentVal;
    });
  }

  async function loadOverview() {
    const { data } = await apiPost({ action: "admin_overview" });
    if (!data || !data.ok) return;

    const s = data.stats || {};
    document.getElementById("kpi-reports").textContent = Number(s.totalReports || 0).toLocaleString("en-US");
    document.getElementById("kpi-active-colleges").textContent = `${s.activeColleges || 0} من ${s.totalColleges || 0} كلية نشطة`;
    document.getElementById("kpi-research").textContent = Number(s.totalResearch || 0).toLocaleString("en-US");
    document.getElementById("kpi-scopus").textContent = `${Number(s.scopusResearch || 0).toLocaleString("en-US")} ضمن تصنيف سكوباس`;
    document.getElementById("kpi-logins").textContent = Number(s.totalLogins || 0).toLocaleString("en-US");
    document.getElementById("kpi-logins-24h").textContent = `${s.logins24h || 0} خلال آخر 24 ساعة`;
    document.getElementById("kpi-logs").textContent = Number(s.totalLogs || 0).toLocaleString("en-US");
    document.getElementById("kpi-failed-24h").textContent = `${s.failed24h || 0} محاولة فاشلة (24س)`;

    state.colleges = Array.isArray(data.colleges) ? data.colleges : [];
    populateCollegeSelects(state.colleges);
    document.getElementById("colleges-count-badge").textContent = `${state.colleges.length} كلية`;

    const sortedColleges = state.colleges.slice().sort((a, b) => (b.reportsCount - a.reportsCount) || (b.loginsCount - a.loginsCount));
    const tbody = document.getElementById("overview-colleges-tbody");
    tbody.innerHTML = sortedColleges.map((c) => `
      <tr class="hover:bg-slate-50 transition">
        <td class="py-2.5 px-4">
          <div class="font-bold text-slate-900">${escapeHtml(c.name)}</div>
          <div class="text-[10px] text-slate-400 font-mono">${escapeHtml(c.code)} • ${c.lastActivity ? "آخر نشاط: " + escapeHtml(formatDateTime(c.lastActivity)) : "لا يوجد نشاط بعد"}</div>
        </td>
        <td class="py-2.5 px-3 text-center font-bold text-emerald-700">${Number(c.reportsCount || 0)}</td>
        <td class="py-2.5 px-3 text-center font-bold text-sky-700">${Number(c.researchCount || 0)}</td>
        <td class="py-2.5 px-3 text-center font-bold text-indigo-700">${Number(c.loginsCount || 0)}</td>
        <td class="py-2.5 px-3 text-center">
          <button type="button" data-view-college-reports="${escapeHtml(c.id)}" class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-900 hover:text-white text-slate-700 text-[11px] font-bold transition">المحاضر</button>
        </td>
      </tr>
    `).join("");

    const recentWrap = document.getElementById("overview-recent-logs");
    const recent = Array.isArray(data.recentLogs) ? data.recentLogs : [];
    if (!recent.length) {
      recentWrap.innerHTML = '<div class="p-8 text-center text-xs text-slate-400 font-semibold">لا توجد حركات مسجلة بعد — ستظهر الحركات تلقائياً فور استخدام المنظومة.</div>';
    } else {
      recentWrap.innerHTML = recent.map((l) => `
        <div class="px-4 py-3 hover:bg-slate-50 transition">
          <div class="flex items-center justify-between gap-2 mb-1">
            <div class="flex items-center gap-1.5 flex-wrap">${actionLabel(l.action)} ${statusBadge(l.status)}</div>
            <span class="text-[10px] text-slate-400 font-mono">${escapeHtml(formatDateTime(l.created_at))}</span>
          </div>
          <div class="text-xs font-bold text-slate-800">${escapeHtml(l.college_name || l.actor || "—")}</div>
          <div class="text-[11px] text-slate-500 mt-0.5 break-words">${escapeHtml(l.details || "")}</div>
        </div>
      `).join("");
    }
  }

  async function loadLogins() {
    const filterCollege = document.getElementById("logins-filter-college").value;
    const filterStatus = document.getElementById("logins-filter-status").value;
    const search = document.getElementById("logins-search").value.trim();

    const { data } = await apiPost({
      action: "admin_logs",
      filterAction: "logins_only",
      filterCollege,
      filterStatus,
      search,
      limit: state.logins.limit,
      offset: state.logins.offset
    });
    if (!data || !data.ok) return;

    state.logins.total = Number(data.total || 0);
    const rows = Array.isArray(data.logs) ? data.logs : [];
    const tbody = document.getElementById("logins-tbody");
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="py-10 text-center text-slate-400 font-bold">لا توجد تسجيلات دخول مطابقة.</td></tr>';
    } else {
      tbody.innerHTML = rows.map((l) => `
        <tr class="hover:bg-slate-50">
          <td class="py-2.5 px-4 font-mono text-[11px] text-slate-600 whitespace-nowrap">${escapeHtml(formatDateTime(l.created_at))}</td>
          <td class="py-2.5 px-4 whitespace-nowrap">${actionLabel(l.action)}</td>
          <td class="py-2.5 px-4 font-bold text-slate-800">${escapeHtml(l.college_name || l.actor || "—")}</td>
          <td class="py-2.5 px-3 text-center whitespace-nowrap">${statusBadge(l.status)}</td>
          <td class="py-2.5 px-4 font-mono text-[11px] text-slate-600">${escapeHtml(l.ip || "—")}</td>
          <td class="py-2.5 px-4 text-slate-600">${escapeHtml(l.details || "")}</td>
        </tr>
      `).join("");
    }
    updatePagination("logins", state.logins);
  }

  async function loadLogs() {
    const filterAction = document.getElementById("logs-filter-action").value;
    const filterCollege = document.getElementById("logs-filter-college").value;
    const filterStatus = document.getElementById("logs-filter-status").value;
    const search = document.getElementById("logs-search").value.trim();

    const { data } = await apiPost({
      action: "admin_logs",
      filterAction,
      filterCollege,
      filterStatus,
      search,
      limit: state.logs.limit,
      offset: state.logs.offset
    });
    if (!data || !data.ok) return;

    state.logs.total = Number(data.total || 0);
    const rows = Array.isArray(data.logs) ? data.logs : [];
    const tbody = document.getElementById("logs-tbody");
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="py-10 text-center text-slate-400 font-bold">لا توجد حركات مسجلة مطابقة.</td></tr>';
    } else {
      tbody.innerHTML = rows.map((l) => `
        <tr class="hover:bg-slate-50">
          <td class="py-2.5 px-4 font-mono text-[11px] text-slate-600 whitespace-nowrap">${escapeHtml(formatDateTime(l.created_at))}</td>
          <td class="py-2.5 px-4 whitespace-nowrap">${actionLabel(l.action)}</td>
          <td class="py-2.5 px-4 font-bold text-slate-800">${escapeHtml(l.college_name || l.actor || "—")}</td>
          <td class="py-2.5 px-3 text-center whitespace-nowrap">${statusBadge(l.status)}</td>
          <td class="py-2.5 px-4 font-mono text-[11px] text-slate-600">${escapeHtml(l.ip || "—")}</td>
          <td class="py-2.5 px-4 text-slate-600">${escapeHtml(l.details || "")}</td>
        </tr>
      `).join("");
    }
    updatePagination("logs", state.logs);
  }

  async function loadReports() {
    const filterCollege = document.getElementById("reports-filter-college").value;
    const search = document.getElementById("reports-search").value.trim();

    const { data } = await apiPost({
      action: "admin_reports",
      filterCollege,
      search,
      limit: state.reports.limit,
      offset: state.reports.offset
    });
    if (!data || !data.ok) return;

    state.reports.total = Number(data.total || 0);
    const rows = Array.isArray(data.reports) ? data.reports : [];
    const tbody = document.getElementById("reports-tbody");
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="py-10 text-center text-slate-400 font-bold">لا توجد محاضر مطابقة.</td></tr>';
    } else {
      tbody.innerHTML = rows.map((r) => `
        <tr class="hover:bg-slate-50">
          <td class="py-3 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">${escapeHtml(r.report_id)}</td>
          <td class="py-3 px-4 font-bold text-slate-800">${escapeHtml(r.college_name)}</td>
          <td class="py-3 px-4 text-slate-700">${escapeHtml(r.department)}</td>
          <td class="py-3 px-3 text-center">
            <span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-50 text-sky-800 border border-sky-200">${Number(r.research_count || 0)} بحث</span>
          </td>
          <td class="py-3 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">${escapeHtml(formatDateTime(r.updated_at))}</td>
          <td class="py-3 px-4 text-center whitespace-nowrap">
            <button type="button" data-open-report="${escapeHtml(r.report_id)}" data-open-college="${escapeHtml(r.college_id)}" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition">
              <i class="fa-solid fa-eye"></i>
              <span>معاينة البحوث</span>
            </button>
          </td>
        </tr>
      `).join("");
    }
    updatePagination("reports", state.reports);
  }

  function updatePagination(prefix, pg) {
    const info = document.getElementById(`${prefix}-pagination-info`);
    const prev = document.getElementById(`btn-${prefix}-prev`);
    const next = document.getElementById(`btn-${prefix}-next`);
    const from = pg.total === 0 ? 0 : pg.offset + 1;
    const to = Math.min(pg.total, pg.offset + pg.limit);
    if (info) info.textContent = `عرض ${from} - ${to} من أصل ${pg.total}`;
    if (prev) prev.disabled = pg.offset <= 0;
    if (next) next.disabled = pg.offset + pg.limit >= pg.total;
  }

  async function openReportDetail(reportId, collegeId) {
    const modal = document.getElementById("modal-report-detail");
    const loading = document.getElementById("modal-report-loading");
    const wrap = document.getElementById("modal-report-table-wrap");
    const tbody = document.getElementById("modal-report-items-tbody");
    document.getElementById("modal-report-title").textContent = `المحضر: ${reportId}`;
    document.getElementById("modal-report-subtitle").textContent = "";
    tbody.innerHTML = "";
    wrap.classList.add("hidden");
    loading.classList.remove("hidden");
    modal.classList.remove("hidden");

    const { data } = await apiPost({ action: "admin_report_detail", reportId, collegeId });
    loading.classList.add("hidden");
    wrap.classList.remove("hidden");

    if (!data || !data.ok) {
      tbody.innerHTML = `<tr><td colspan="9" class="py-8 text-center text-rose-600 font-bold">${escapeHtml((data && data.error) || "تعذر تحميل المحضر")}</td></tr>`;
      return;
    }

    const rep = data.report || {};
    document.getElementById("modal-report-subtitle").textContent = `${rep.college_name || ""} • ${rep.department || ""} • آخر تحديث: ${formatDateTime(rep.updated_at)}`;

    const items = Array.isArray(data.items) ? data.items : [];
    if (!items.length) {
      tbody.innerHTML = '<tr><td colspan="9" class="py-8 text-center text-slate-400 font-bold">لا توجد بحوث مسجلة في هذا المحضر.</td></tr>';
      return;
    }

    tbody.innerHTML = items.map((it, i) => {
      const isGlobal = !it.journal_category || it.journal_category === "مجلة عالمية" || it.journal_category === "مؤتمر عالمي";
      const isCovered = String(it.scopus_status || "").includes("ضمن تصنيف سكوباس");
      const safeHref = sanitizeUrl(it.link);
      const scopusHtml = !isGlobal
        ? `<span class="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">${escapeHtml(it.journal_category)}</span>`
        : `<div class="flex flex-col items-center">
            <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${isCovered ? "bg-emerald-100 text-emerald-800 border border-emerald-300" : "bg-rose-100 text-rose-800 border border-rose-300"}">
              ${escapeHtml(it.scopus_status || (isCovered ? "ضمن تصنيف سكوباس" : "خارج تصنيف سكوباس"))}
            </span>
            <span class="text-[10px] text-slate-500 font-mono mt-0.5">${escapeHtml(it.scopus_years || "غير مفهرسة")}</span>
          </div>`;

      return `
        <tr class="hover:bg-slate-50">
          <td class="py-2.5 px-3 text-center font-bold text-slate-500">${it.seq || (i + 1)}</td>
          <td class="py-2.5 px-3 font-bold text-slate-900 max-w-xs break-words">${escapeHtml(it.title)}</td>
          <td class="py-2.5 px-3 text-slate-800">
            <div class="font-bold">${escapeHtml(it.author_name)}</div>
            <div class="text-[10px] text-slate-500">${escapeHtml(it.author_order || "")} ${it.research_type ? "• " + escapeHtml(it.research_type) : ""}</div>
          </td>
          <td class="py-2.5 px-3">
            <div class="font-bold text-slate-800">${escapeHtml(it.journal)}</div>
            <div class="text-[10px] text-slate-500">${escapeHtml(it.journal_category || "")}</div>
          </td>
          <td class="py-2.5 px-3 text-slate-600">${escapeHtml(it.issn || "—")}</td>
          <td class="py-2.5 px-3 text-center font-mono font-bold text-slate-700">${escapeHtml(it.cite_score || "0")}</td>
          <td class="py-2.5 px-3 text-center">${scopusHtml}</td>
          <td class="py-2.5 px-3 text-center font-mono text-[11px] text-slate-600 whitespace-nowrap">${escapeHtml(it.publish_date || "—")}</td>
          <td class="py-2.5 px-3 text-center">
            ${safeHref ? `<a href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-sky-50 text-sky-600 hover:bg-sky-600 hover:text-white transition"><i class="fa-solid fa-arrow-up-right-from-square text-[11px]"></i></a>` : "—"}
          </td>
        </tr>
      `;
    }).join("");
  }

  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tab);
    });
    ["overview", "logins", "logs", "reports"].forEach((name) => {
      const el = document.getElementById(`panel-${name}`);
      if (el) el.classList.toggle("hidden", name !== tab);
    });
    if (tab === "overview") loadOverview();
    else if (tab === "logins") loadLogins();
    else if (tab === "logs") loadLogs();
    else if (tab === "reports") loadReports();
  }

  async function refreshCurrentTab(silent) {
    if (state.isRefreshing) return;
    state.isRefreshing = true;
    const icon = document.getElementById("refresh-icon");
    if (icon && !silent) icon.classList.add("fa-spin");
    try {
      if (state.activeTab === "overview") await loadOverview();
      else if (state.activeTab === "logins") await loadLogins();
      else if (state.activeTab === "logs") await loadLogs();
      else if (state.activeTab === "reports") await loadReports();
    } finally {
      state.isRefreshing = false;
      if (icon) icon.classList.remove("fa-spin");
    }
  }

  function bindEvents() {
    document.getElementById("btn-toggle-pass").addEventListener("click", () => {
      const inp = document.getElementById("input-password");
      const icon = document.querySelector("#btn-toggle-pass i");
      const isPass = inp.type === "password";
      inp.type = isPass ? "text" : "password";
      icon.className = isPass ? "fa-solid fa-eye-slash" : "fa-solid fa-eye";
    });

    document.getElementById("admin-login-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const username = document.getElementById("input-username").value.trim();
      const password = document.getElementById("input-password").value;
      const errBox = document.getElementById("login-error-box");
      const errText = document.getElementById("login-error-text");
      const btn = document.getElementById("btn-login-submit");

      errBox.classList.add("hidden");
      btn.disabled = true;
      btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i><span>جاري التحقق...</span>';
      try {
        const { data } = await apiPost({ action: "admin_login", username, password });
        if (data && data.ok) {
          state.username = data.username || username;
          document.getElementById("input-password").value = "";
          showDashboardView();
          await loadOverview();
        } else {
          errText.textContent = (data && data.error) || "فشل تسجيل الدخول.";
          errBox.classList.remove("hidden");
        }
      } catch (err) {
        errText.textContent = "تعذر الاتصال بالخادم.";
        errBox.classList.remove("hidden");
      } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-right-to-bracket"></i><span>تسجيل الدخول</span>';
      }
    });

    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    document.getElementById("btn-refresh-all").addEventListener("click", () => refreshCurrentTab(false));

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && state.isLoggedIn && !state.isRefreshing) {
        refreshCurrentTab(true);
      }
    });

    document.getElementById("btn-logout").addEventListener("click", async () => {
      await apiPost({ action: "admin_logout" });
      state.username = "";
      showLoginView();
    });

    document.getElementById("btn-logins-apply").addEventListener("click", () => { state.logins.offset = 0; loadLogins(); });
    document.getElementById("btn-logins-prev").addEventListener("click", () => { state.logins.offset = Math.max(0, state.logins.offset - state.logins.limit); loadLogins(); });
    document.getElementById("btn-logins-next").addEventListener("click", () => { state.logins.offset += state.logins.limit; loadLogins(); });

    document.getElementById("btn-logs-apply").addEventListener("click", () => { state.logs.offset = 0; loadLogs(); });
    document.getElementById("btn-logs-prev").addEventListener("click", () => { state.logs.offset = Math.max(0, state.logs.offset - state.logs.limit); loadLogs(); });
    document.getElementById("btn-logs-next").addEventListener("click", () => { state.logs.offset += state.logs.limit; loadLogs(); });

    document.getElementById("btn-reports-apply").addEventListener("click", () => { state.reports.offset = 0; loadReports(); });
    document.getElementById("btn-reports-prev").addEventListener("click", () => { state.reports.offset = Math.max(0, state.reports.offset - state.reports.limit); loadReports(); });
    document.getElementById("btn-reports-next").addEventListener("click", () => { state.reports.offset += state.reports.limit; loadReports(); });

    document.getElementById("btn-close-report-modal").addEventListener("click", () => {
      document.getElementById("modal-report-detail").classList.add("hidden");
    });

    document.getElementById("modal-report-detail").addEventListener("click", (e) => {
      if (e.target === e.currentTarget) e.currentTarget.classList.add("hidden");
    });

    document.addEventListener("click", (e) => {
      const colBtn = e.target.closest("[data-view-college-reports]");
      if (colBtn) {
        const cid = colBtn.getAttribute("data-view-college-reports");
        document.getElementById("reports-filter-college").value = cid;
        state.reports.offset = 0;
        switchTab("reports");
        return;
      }
      const repBtn = e.target.closest("[data-open-report]");
      if (repBtn) {
        openReportDetail(repBtn.getAttribute("data-open-report"), repBtn.getAttribute("data-open-college"));
      }
    });
  }

  async function init() {
    bindEvents();
    try {
      const { data } = await apiPost({ action: "admin_validate" });
      if (data && data.ok) {
        state.username = data.username || "admin";
        showDashboardView();
        await loadOverview();
        return;
      }
    } catch (e) {}
    showLoginView();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
