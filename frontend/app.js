/* DealPulse India - Frontend Terminal Logic */

(() => {
  "use strict";

  const state = {
    allStartups: [],
    filteredStartups: [],
    selectedStartup: null,
    sortKey: "momentum_score",
    sortDir: "desc",
    pillarChart: null,
    filterDebounceTimer: null,
  };

  const els = {
    lastSyncedBadge: document.getElementById("last-synced-badge"),
    refreshBtn: document.getElementById("refresh-btn"),
    refreshIcon: document.getElementById("refresh-icon"),
    refreshSpinner: document.getElementById("refresh-spinner"),
    refreshBtnLabel: document.getElementById("refresh-btn-label"),
    exportCsvBtn: document.getElementById("export-csv-btn"),

    kpiTotal: document.getElementById("kpi-total"),
    kpiTotalSub: document.getElementById("kpi-total-sub"),
    kpiHighMomentum: document.getElementById("kpi-high-momentum"),
    kpiHighMomentumSub: document.getElementById("kpi-high-momentum-sub"),
    kpiActivePipeline: document.getElementById("kpi-active-pipeline"),
    kpiActivePipelineSub: document.getElementById("kpi-active-pipeline-sub"),
    kpiAvgScore: document.getElementById("kpi-avg-score"),
    kpiTopScoreSub: document.getElementById("kpi-top-score-sub"),

    filterSearch: document.getElementById("filter-search"),
    filterSector: document.getElementById("filter-sector"),
    filterStage: document.getElementById("filter-stage"),
    filterStatus: document.getElementById("filter-status"),
    filterMinScore: document.getElementById("filter-min-score"),
    filterMinScoreLabel: document.getElementById("filter-min-score-label"),
    resetFiltersBtn: document.getElementById("reset-filters-btn"),
    resultsCountLabel: document.getElementById("results-count-label"),

    tableBody: document.getElementById("deal-table-body"),
    sortHeaders: document.querySelectorAll(".sort-th"),
    sortIndicators: document.querySelectorAll(".sort-indicator"),

    dossierOverlay: document.getElementById("dossier-overlay"),
    dossierBackdrop: document.getElementById("dossier-backdrop"),
    dossierPanel: document.getElementById("dossier-panel"),
    drawerCloseBtn: document.getElementById("drawer-close-btn"),
    drawerName: document.getElementById("drawer-name"),
    drawerScorePill: document.getElementById("drawer-score-pill"),
    drawerCity: document.getElementById("drawer-city"),
    drawerSectorBadge: document.getElementById("drawer-sector-badge"),
    drawerStageBadge: document.getElementById("drawer-stage-badge"),
    drawerWebsiteLink: document.getElementById("drawer-website-link"),
    drawerSourceLabel: document.getElementById("drawer-source-label"),
    drawerDescription: document.getElementById("drawer-description"),
    drawerMetricsStrip: document.getElementById("drawer-metrics-strip"),
    pillarChartCanvas: document.getElementById("pillar-chart"),
    pillarDetailsGrid: document.getElementById("pillar-details-grid"),
    drawerSignalsCount: document.getElementById("drawer-signals-count"),
    drawerSignalsList: document.getElementById("drawer-signals-list"),
    drawerStatusSelect: document.getElementById("drawer-status-select"),
    drawerNotesInput: document.getElementById("drawer-notes-input"),
    drawerUpdatedAt: document.getElementById("drawer-updated-at"),
    saveWorkflowBtn: document.getElementById("save-workflow-btn"),
    copyScreeningBtn: document.getElementById("copy-screening-btn"),
    copyScreeningLabel: document.getElementById("copy-screening-label"),
    toastContainer: document.getElementById("toast-container"),
  };

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeUrl(url) {
    const trimmed = String(url || "").trim();
    if (/^https?:\/\//i.test(trimmed)) {
      return trimmed;
    }
    return "";
  }

  function formatNumber(num) {
    const val = Number(num || 0);
    return val.toLocaleString("en-IN");
  }

  function formatTimestamp(isoString) {
    if (!isoString) return "Unknown time";
    const dt = new Date(isoString);
    if (Number.isNaN(dt.getTime())) return String(isoString);
    return dt.toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function parseBreakdown(startup) {
    if (startup.score_breakdown && startup.score_breakdown.pillars) {
      return startup.score_breakdown;
    }
    try {
      return JSON.parse(startup.score_breakdown_json || "{}");
    } catch (_err) {
      return {};
    }
  }

  function showToast(message, type = "info") {
    const palette = {
      success: "border-emerald-500/40 bg-[#111827] text-emerald-300",
      warning: "border-amber-500/40 bg-[#111827] text-amber-300",
      error: "border-rose-500/40 bg-[#111827] text-rose-300",
      info: "border-indigo-500/40 bg-[#111827] text-slate-200",
    };

    const toast = document.createElement("div");
    toast.className = `pointer-events-auto flex max-w-sm items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs shadow-xl transition-all duration-200 ${palette[type] || palette.info}`;
    toast.innerHTML = `<span class="h-1.5 w-1.5 shrink-0 rounded-full bg-current"></span><span>${escapeHtml(message)}</span>`;
    els.toastContainer.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = "0";
      toast.style.transform = "translateY(6px)";
      setTimeout(() => toast.remove(), 220);
    }, 3600);
  }

  function getSectorBadgeClass(sector) {
    const s = String(sector || "").toLowerCase();
    if (s.includes("ai")) return "border border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
    if (s.includes("fintech infra")) return "border border-indigo-500/30 bg-indigo-500/10 text-indigo-300";
    if (s.includes("fintech")) return "border border-sky-500/30 bg-sky-500/10 text-sky-300";
    if (s.includes("saas")) return "border border-violet-500/30 bg-violet-500/10 text-violet-300";
    if (s.includes("deep")) return "border border-amber-500/30 bg-amber-500/10 text-amber-300";
    if (s.includes("dev")) return "border border-cyan-500/30 bg-cyan-500/10 text-cyan-300";
    return "border border-slate-700 bg-slate-800/80 text-slate-300";
  }

  function getStatusBadgeClass(status) {
    const st = String(status || "").toLowerCase();
    if (st === "outreach") return "border border-emerald-500/35 bg-emerald-500/15 text-emerald-300";
    if (st === "watching") return "border border-amber-500/35 bg-amber-500/15 text-amber-300";
    if (st === "passed") return "border border-rose-500/30 bg-rose-500/10 text-rose-300";
    return "border border-indigo-500/30 bg-indigo-500/10 text-indigo-300";
  }

  function getScoreColorClasses(score) {
    const val = Number(score || 0);
    if (val >= 75) {
      return {
        text: "text-emerald-400",
        bar: "bg-emerald-500",
        pill: "border-emerald-500/35 bg-emerald-500/15 text-emerald-300",
      };
    }
    if (val >= 55) {
      return {
        text: "text-amber-300",
        bar: "bg-amber-400",
        pill: "border-amber-500/35 bg-amber-500/15 text-amber-300",
      };
    }
    return {
      text: "text-slate-400",
      bar: "bg-slate-500",
      pill: "border-slate-700 bg-slate-800 text-slate-300",
    };
  }

  function populateFilterDropdowns(startups) {
    const currentSector = els.filterSector.value;
    const currentStage = els.filterStage.value;

    const sectors = Array.from(new Set(startups.map((s) => s.sector).filter(Boolean))).sort();
    const stages = Array.from(new Set(startups.map((s) => s.stage).filter(Boolean))).sort();

    els.filterSector.innerHTML = `<option value="">All Sectors</option>` +
      sectors.map((sec) => `<option value="${escapeHtml(sec)}">${escapeHtml(sec)}</option>`).join("");
    els.filterStage.innerHTML = `<option value="">All Stages</option>` +
      stages.map((stg) => `<option value="${escapeHtml(stg)}">${escapeHtml(stg)}</option>`).join("");

    if (sectors.includes(currentSector)) els.filterSector.value = currentSector;
    if (stages.includes(currentStage)) els.filterStage.value = currentStage;
  }

  function renderKPIs(universe) {
    const total = universe.length;
    const highMomentum = universe.filter((s) => Number(s.momentum_score) >= 75).length;
    const watchingCount = universe.filter((s) => s.pipeline_status === "Watching").length;
    const outreachCount = universe.filter((s) => s.pipeline_status === "Outreach").length;
    const activeCount = watchingCount + outreachCount;
    const avgScore = total > 0
      ? universe.reduce((sum, s) => sum + Number(s.momentum_score || 0), 0) / total
      : 0;
    const topScore = total > 0
      ? Math.max(...universe.map((s) => Number(s.momentum_score || 0)))
      : 0;

    els.kpiTotal.textContent = formatNumber(total);
    const pctHigh = total > 0 ? Math.round((highMomentum / total) * 100) : 0;
    els.kpiHighMomentum.textContent = formatNumber(highMomentum);
    els.kpiHighMomentumSub.textContent = `${pctHigh}% of tracked`;

    els.kpiActivePipeline.textContent = formatNumber(activeCount);
    els.kpiActivePipelineSub.textContent = `${watchingCount} Watching · ${outreachCount} Outreach`;

    els.kpiAvgScore.textContent = avgScore.toFixed(1);
    els.kpiTopScoreSub.textContent = `Peak: ${topScore.toFixed(1)}`;
  }

  function getSortedStartups() {
    const items = [...state.filteredStartups];
    const key = state.sortKey;
    const dir = state.sortDir === "asc" ? 1 : -1;

    items.sort((a, b) => {
      if (key === "github_stars") {
        const scoreA = (a.github_stars || 0) + (a.hn_points || 0) * 5 + (a.news_mentions || 0) * 100;
        const scoreB = (b.github_stars || 0) + (b.hn_points || 0) * 5 + (b.news_mentions || 0) * 100;
        return (scoreA - scoreB) * dir;
      }
      const valA = a[key];
      const valB = b[key];
      if (typeof valA === "number" || typeof valB === "number") {
        return ((Number(valA) || 0) - (Number(valB) || 0)) * dir;
      }
      return String(valA || "").localeCompare(String(valB || "")) * dir;
    });
    return items;
  }

  function updateSortIndicators() {
    els.sortIndicators.forEach((span) => {
      const key = span.dataset.key;
      if (key === state.sortKey) {
        span.textContent = state.sortDir === "asc" ? "▲" : "▼";
        span.className = "sort-indicator text-[10px] text-emerald-400";
      } else {
        span.textContent = "";
        span.className = "sort-indicator text-[10px] text-slate-600";
      }
    });
  }

  function renderTable() {
    const rows = getSortedStartups();
    const totalCount = state.allStartups.length;
    els.resultsCountLabel.textContent = `Showing ${rows.length} of ${totalCount} tracked startups`;
    updateSortIndicators();

    if (rows.length === 0) {
      els.tableBody.innerHTML = `
        <tr>
          <td colspan="7" class="px-4 py-12 text-center text-xs text-slate-400">
            No startups match the active filters. Try lowering Min Score or clearing filters.
          </td>
        </tr>
      `;
      return;
    }

    els.tableBody.innerHTML = rows
      .map((s) => {
        const score = Number(s.momentum_score || 0);
        const scoreColors = getScoreColorClasses(score);
        const website = safeUrl(s.website);
        const selectedClass = state.selectedStartup && state.selectedStartup.id === s.id ? "is-selected" : "";

        const sources = String(s.source || "Direct")
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean)
          .slice(0, 3)
          .map(
            (src) =>
              `<span class="inline-block rounded border border-slate-700/80 bg-[#0B0F19] px-1.5 py-0.5 text-[10px] text-slate-300">${escapeHtml(src)}</span>`
          )
          .join(" ");

        const metricPills = [];
        if (s.github_stars > 0) {
          metricPills.push(
            `<span title="GitHub Stars" class="inline-flex items-center gap-1 rounded bg-slate-800/90 px-1.5 py-0.5 text-[10px] font-mono-num text-slate-200"><span class="text-amber-400">★</span>${formatNumber(s.github_stars)}</span>`
          );
        }
        if (s.hn_points > 0) {
          metricPills.push(
            `<span title="Hacker News Points" class="inline-flex items-center gap-1 rounded bg-slate-800/90 px-1.5 py-0.5 text-[10px] font-mono-num text-orange-300">▲ ${formatNumber(s.hn_points)}</span>`
          );
        }
        if (s.news_mentions > 0) {
          metricPills.push(
            `<span title="Press Mentions" class="inline-flex items-center gap-1 rounded bg-slate-800/90 px-1.5 py-0.5 text-[10px] font-mono-num text-sky-300">PR ${formatNumber(s.news_mentions)}</span>`
          );
        }
        if (metricPills.length === 0) {
          metricPills.push(`<span class="text-[10px] font-mono-num text-slate-500">—</span>`);
        }

        const websiteLinkHtml = website
          ? `<a
               href="${escapeHtml(website)}"
               target="_blank"
               rel="noopener noreferrer"
               title="Open website"
               onclick="event.stopPropagation()"
               class="inline-flex h-5 w-5 items-center justify-center rounded text-slate-400 transition hover:bg-slate-800 hover:text-indigo-300"
             >
               <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                 <path stroke-linecap="round" stroke-linejoin="round" d="M14 3h7v7m0-7L10 14M5 7v12a2 2 0 002 2h12" />
               </svg>
             </a>`
          : "";

        return `
          <tr class="deal-row cursor-pointer ${selectedClass}" data-id="${s.id}">
            <td class="px-4 py-3">
              <div class="flex items-center gap-2">
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5">
                    <span class="truncate font-semibold text-slate-100">${escapeHtml(s.name)}</span>
                    ${websiteLinkHtml}
                  </div>
                  <div class="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400">
                    <span>${escapeHtml(s.city || "India")}</span>
                  </div>
                </div>
              </div>
            </td>
            <td class="px-3 py-3 whitespace-nowrap">
              <span class="inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-medium ${getSectorBadgeClass(s.sector)}">
                ${escapeHtml(s.sector || "Other")}
              </span>
            </td>
            <td class="px-3 py-3 whitespace-nowrap text-slate-300">${escapeHtml(s.stage || "Seed")}</td>
            <td class="px-3 py-3">
              <div class="flex flex-wrap gap-1">${sources}</div>
            </td>
            <td class="px-3 py-3 whitespace-nowrap">
              <div class="flex items-center gap-1.5">${metricPills.join("")}</div>
            </td>
            <td class="px-3 py-3 whitespace-nowrap">
              <div class="flex items-center gap-2.5">
                <span class="w-10 text-right text-xs font-bold font-mono-num ${scoreColors.text}">${score.toFixed(1)}</span>
                <div class="h-1.5 w-20 overflow-hidden rounded-full bg-slate-800">
                  <div class="h-full rounded-full ${scoreColors.bar}" style="width: ${Math.min(100, Math.max(0, score))}%"></div>
                </div>
              </div>
            </td>
            <td class="px-4 py-3 whitespace-nowrap">
              <span class="inline-flex rounded-md px-2 py-0.5 text-[11px] font-medium ${getStatusBadgeClass(s.pipeline_status)}">
                ${escapeHtml(s.pipeline_status || "New Signal")}
              </span>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  function buildFilterQueryString() {
    const params = new URLSearchParams();
    const q = els.filterSearch.value.trim();
    const sector = els.filterSector.value;
    const stage = els.filterStage.value;
    const status = els.filterStatus.value;
    const minScore = Number(els.filterMinScore.value || 0);

    if (q) params.set("q", q);
    if (sector) params.set("sector", sector);
    if (stage) params.set("stage", stage);
    if (status) params.set("pipeline_status", status);
    if (minScore > 0) params.set("min_score", String(minScore));

    const qs = params.toString();
    return qs ? `?${qs}` : "";
  }

  async function fetchFilteredStartups() {
    try {
      const qs = buildFilterQueryString();
      const resp = await fetch(`/api/startups${qs}`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      state.filteredStartups = await resp.json();
      renderTable();
    } catch (err) {
      showToast(`Failed to query deals: ${err.message}`, "error");
    }
  }

  async function fetchUniverseAndFiltered() {
    try {
      const [allResp, filteredResp] = await Promise.all([
        fetch("/api/startups"),
        fetch(`/api/startups${buildFilterQueryString()}`),
      ]);
      if (!allResp.ok || !filteredResp.ok) {
        throw new Error("API fetch failed");
      }
      state.allStartups = await allResp.json();
      state.filteredStartups = await filteredResp.json();
      populateFilterDropdowns(state.allStartups);
      renderKPIs(state.allStartups);
      renderTable();

      const nowStr = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
      els.lastSyncedBadge.textContent = `Synced ${nowStr}`;
    } catch (err) {
      els.tableBody.innerHTML = `
        <tr>
          <td colspan="7" class="px-4 py-12 text-center text-xs text-rose-400">
            Error loading backend data (${escapeHtml(err.message)}). Verify FastAPI is running.
          </td>
        </tr>
      `;
      showToast(`Backend error: ${err.message}`, "error");
    }
  }

  function renderPillarChart(breakdown) {
    const pillars = (breakdown && breakdown.pillars) || {};
    const orderedKeys = [
      { key: "developer_velocity", label: "Developer Velocity (35%)", color: "#10B981" },
      { key: "community_media_buzz", label: "Community & Media Buzz (25%)", color: "#6366F1" },
      { key: "stage_timing_fit", label: "Stage & Timing Fit (25%)", color: "#F59E0B" },
      { key: "sector_tailwinds", label: "Sector Tailwinds (15%)", color: "#38BDF8" },
    ];

    const labels = orderedKeys.map((item) => item.label);
    const values = orderedKeys.map((item) => Number((pillars[item.key] && pillars[item.key].raw_score) || 0));
    const colors = orderedKeys.map((item) => item.color);

    if (state.pillarChart) {
      state.pillarChart.destroy();
      state.pillarChart = null;
    }

    const ctx = els.pillarChartCanvas.getContext("2d");
    state.pillarChart = new Chart(ctx, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            label: "Pillar Score",
            data: values,
            backgroundColor: colors.map((c) => `${c}CC`),
            borderColor: colors,
            borderWidth: 1,
            borderRadius: 5,
            barThickness: 18,
          },
        ],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: {
            min: 0,
            max: 100,
            grid: { color: "rgba(148, 163, 184, 0.1)" },
            ticks: {
              color: "#94A3B8",
              font: { family: "JetBrains Mono, monospace", size: 10 },
            },
          },
          y: {
            grid: { display: false },
            ticks: {
              color: "#E2E8F0",
              font: { family: "Inter, sans-serif", size: 11, weight: "500" },
            },
          },
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: "#0B0F19",
            borderColor: "rgba(148, 163, 184, 0.25)",
            borderWidth: 1,
            titleColor: "#F8FAFC",
            bodyColor: "#CBD5E1",
            callbacks: {
              label: (context) => {
                const item = orderedKeys[context.dataIndex];
                const p = pillars[item.key] || {};
                const raw = Number(p.raw_score || 0).toFixed(1);
                const weighted = Number(p.weighted_score || 0).toFixed(1);
                return `Raw: ${raw}/100 · Weighted Contribution: +${weighted}`;
              },
            },
          },
        },
      },
    });

    els.pillarDetailsGrid.innerHTML = orderedKeys
      .map((item) => {
        const p = pillars[item.key] || {};
        const raw = Number(p.raw_score || 0).toFixed(1);
        const weighted = Number(p.weighted_score || 0).toFixed(1);
        return `
          <div class="rounded-lg border border-slate-800/80 bg-[#0B0F19] p-2.5">
            <div class="flex items-center justify-between">
              <span class="text-[11px] font-medium text-slate-300">${escapeHtml(item.label)}</span>
              <span class="text-[11px] font-semibold font-mono-num text-slate-100">${raw} <span class="text-slate-500">(+${weighted})</span></span>
            </div>
            <p class="mt-1 text-[11px] leading-snug text-slate-400">${escapeHtml(p.rationale || "No signal rationale available")}</p>
          </div>
        `;
      })
      .join("");
  }

  function renderDrawer(startup) {
    state.selectedStartup = startup;
    const score = Number(startup.momentum_score || 0);
    const scoreColors = getScoreColorClasses(score);
    const website = safeUrl(startup.website);

    els.drawerName.textContent = startup.name;
    els.drawerScorePill.textContent = `${score.toFixed(1)} / 100`;
    els.drawerScorePill.className = `rounded-md border px-2 py-0.5 text-xs font-bold font-mono-num ${scoreColors.pill}`;
    els.drawerCity.textContent = startup.city || "India";
    els.drawerSectorBadge.textContent = startup.sector || "Other";
    els.drawerSectorBadge.className = `rounded-full px-2 py-0.5 text-[11px] font-medium ${getSectorBadgeClass(startup.sector)}`;
    els.drawerStageBadge.textContent = startup.stage || "Seed";

    if (website) {
      els.drawerWebsiteLink.href = website;
      els.drawerWebsiteLink.classList.remove("hidden");
    } else {
      els.drawerWebsiteLink.classList.add("hidden");
    }

    els.drawerSourceLabel.textContent = startup.source || "Multi-Source";
    els.drawerDescription.textContent = startup.description || "No description recorded yet.";

    els.drawerMetricsStrip.innerHTML = `
      <span class="rounded border border-slate-800 bg-[#0B0F19] px-2 py-1 text-[11px] font-mono-num text-slate-300">GitHub Stars: <strong class="text-amber-300">${formatNumber(startup.github_stars)}</strong></span>
      <span class="rounded border border-slate-800 bg-[#0B0F19] px-2 py-1 text-[11px] font-mono-num text-slate-300">GitHub Forks: <strong class="text-slate-100">${formatNumber(startup.github_forks)}</strong></span>
      <span class="rounded border border-slate-800 bg-[#0B0F19] px-2 py-1 text-[11px] font-mono-num text-slate-300">HN Points: <strong class="text-orange-300">${formatNumber(startup.hn_points)}</strong></span>
      <span class="rounded border border-slate-800 bg-[#0B0F19] px-2 py-1 text-[11px] font-mono-num text-slate-300">Press Mentions: <strong class="text-sky-300">${formatNumber(startup.news_mentions)}</strong></span>
    `;

    const breakdown = parseBreakdown(startup);
    renderPillarChart(breakdown);

    const signals = Array.isArray(startup.signals) ? startup.signals : [];
    els.drawerSignalsCount.textContent = String(signals.length);

    if (signals.length === 0) {
      els.drawerSignalsList.innerHTML = `<p class="text-xs text-slate-500">No historical signal records attached.</p>`;
    } else {
      const sigBadgeColors = {
        github_repo: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
        hn_post: "border-orange-500/30 bg-orange-500/10 text-orange-300",
        rss_news: "border-sky-500/30 bg-sky-500/10 text-sky-300",
      };
      els.drawerSignalsList.innerHTML = signals
        .map((sig) => {
          const url = safeUrl(sig.url);
          const typeClass = sigBadgeColors[sig.signal_type] || "border-slate-700 bg-slate-800 text-slate-300";
          const titleHtml = url
            ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="font-medium text-slate-200 hover:text-indigo-300 hover:underline">${escapeHtml(sig.title)}</a>`
            : `<span class="font-medium text-slate-200">${escapeHtml(sig.title)}</span>`;
          return `
            <div class="rounded-lg border border-slate-800/80 bg-[#0B0F19] p-3">
              <div class="flex items-center justify-between gap-2">
                <span class="rounded border px-1.5 py-0.5 text-[10px] font-mono-num uppercase ${typeClass}">${escapeHtml(sig.signal_type)}</span>
                <span class="text-[10px] text-slate-500 font-mono-num">${escapeHtml(formatTimestamp(sig.detected_at))}</span>
              </div>
              <div class="mt-1.5 text-xs leading-snug">${titleHtml}</div>
            </div>
          `;
        })
        .join("");
    }

    const allowedStatuses = ["New Signal", "Watching", "Outreach", "Passed"];
    const statusVal = allowedStatuses.includes(startup.pipeline_status) ? startup.pipeline_status : "New Signal";
    els.drawerStatusSelect.value = statusVal;
    els.drawerNotesInput.value = startup.analyst_notes || "";
    els.drawerUpdatedAt.textContent = `Updated ${formatTimestamp(startup.updated_at)}`;

    renderTable();
  }

  function openDrawer() {
    els.dossierOverlay.classList.remove("hidden");
    requestAnimationFrame(() => {
      els.dossierBackdrop.classList.remove("opacity-0");
      els.dossierPanel.classList.remove("translate-x-full");
    });
  }

  function closeDrawer() {
    els.dossierBackdrop.classList.add("opacity-0");
    els.dossierPanel.classList.add("translate-x-full");
    setTimeout(() => {
      els.dossierOverlay.classList.add("hidden");
    }, 240);
  }

  async function openStartupDossier(startupId) {
    try {
      const resp = await fetch(`/api/startups/${startupId}`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const detail = await resp.json();
      renderDrawer(detail);
      openDrawer();
    } catch (err) {
      showToast(`Failed to load startup dossier: ${err.message}`, "error");
    }
  }

  async function saveWorkflowChanges() {
    if (!state.selectedStartup) return;
    const startupId = state.selectedStartup.id;
    const pipeline_status = els.drawerStatusSelect.value;
    const analyst_notes = els.drawerNotesInput.value;

    els.saveWorkflowBtn.disabled = true;
    els.saveWorkflowBtn.textContent = "Saving...";

    try {
      const resp = await fetch(`/api/startups/${startupId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pipeline_status, analyst_notes }),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const updated = await resp.json();
      renderDrawer(updated);
      await fetchUniverseAndFiltered();
      showToast(`Saved workflow status (${updated.pipeline_status}) for ${updated.name}`, "success");
    } catch (err) {
      showToast(`Failed to save changes: ${err.message}`, "error");
    } finally {
      els.saveWorkflowBtn.disabled = false;
      els.saveWorkflowBtn.textContent = "Save Changes";
    }
  }

  async function copyScreeningNote() {
    if (!state.selectedStartup) return;
    const s = state.selectedStartup;
    const breakdown = parseBreakdown(s);
    const pillars = breakdown.pillars || {};

    const pillarLabels = {
      developer_velocity: "Developer Velocity",
      community_media_buzz: "Community & Media Buzz",
      stage_timing_fit: "Stage & Timing Fit",
      sector_tailwinds: "Sector Tailwinds",
    };

    let topDriver = "Balanced Multi-Signal Profile";
    let bestWeighted = -1;
    Object.entries(pillars).forEach(([k, val]) => {
      const weighted = Number((val && val.weighted_score) || 0);
      if (weighted > bestWeighted) {
        bestWeighted = weighted;
        const raw = Number((val && val.raw_score) || 0).toFixed(1);
        topDriver = `${pillarLabels[k] || k} (${raw}/100)`;
      }
    });

    const signals = Array.isArray(s.signals) ? s.signals : [];
    const signalHighlights = signals
      .slice(0, 3)
      .map((sig) => `- [${sig.signal_type}] ${sig.title}`)
      .join("\n");

    const currentNotes = els.drawerNotesInput.value.trim() || "None recorded";
    const currentStatus = els.drawerStatusSelect.value || s.pipeline_status;

    const note = [
      `DEALPULSE INDIA — VC SCREENING NOTE`,
      `Company: ${s.name} (${s.city || "India"})`,
      `Stage / Sector: ${s.stage} · ${s.sector}`,
      `Momentum Score: ${Number(s.momentum_score || 0).toFixed(1)}/100 | Top Driver: ${topDriver}`,
      `Traction Snapshot: ${formatNumber(s.github_stars)} GitHub Stars · ${formatNumber(s.hn_points)} HN Pts · ${formatNumber(s.news_mentions)} Press Mentions`,
      `Pipeline Status: ${currentStatus}`,
      `Key Signals:\n${signalHighlights || "- None"}`,
      `Analyst Note: ${currentNotes}`,
      `Website: ${s.website || "N/A"}`,
    ].join("\n");

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(note);
      } else {
        const tmp = document.createElement("textarea");
        tmp.value = note;
        tmp.style.position = "fixed";
        tmp.style.opacity = "0";
        document.body.appendChild(tmp);
        tmp.select();
        document.execCommand("copy");
        tmp.remove();
      }

      els.copyScreeningLabel.textContent = "Copied!";
      showToast("Screening note copied to clipboard", "success");
      setTimeout(() => {
        els.copyScreeningLabel.textContent = "Copy Screening Note";
      }, 2000);
    } catch (err) {
      showToast(`Clipboard copy failed: ${err.message}`, "error");
    }
  }

  async function refreshLiveSignals() {
    els.refreshBtn.disabled = true;
    els.refreshIcon.classList.add("hidden");
    els.refreshSpinner.classList.remove("hidden");
    els.refreshBtnLabel.textContent = "Refreshing Signals...";

    try {
      const resp = await fetch("/api/refresh", { method: "POST" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const summary = await resp.json();
      await fetchUniverseAndFiltered();

      if (state.selectedStartup) {
        const refreshedDetail = await fetch(`/api/startups/${state.selectedStartup.id}`);
        if (refreshedDetail.ok) {
          renderDrawer(await refreshedDetail.json());
        }
      }

      const warnCount = Array.isArray(summary.warnings) ? summary.warnings.length : 0;
      const msg = `Refreshed ${summary.total_startups} startups (+${summary.startups_created} new, ${summary.signals_added} signals)`;
      showToast(warnCount > 0 ? `${msg} · ${warnCount} source fallback(s)` : msg, warnCount > 0 ? "warning" : "success");
    } catch (err) {
      showToast(`Refresh failed: ${err.message}`, "error");
    } finally {
      els.refreshBtn.disabled = false;
      els.refreshIcon.classList.remove("hidden");
      els.refreshSpinner.classList.add("hidden");
      els.refreshBtnLabel.textContent = "Refresh Live Signals";
    }
  }

  function exportFilteredCsv() {
    const rows = getSortedStartups();
    if (rows.length === 0) {
      showToast("No filtered startups to export", "warning");
      return;
    }

    const headers = [
      "ID",
      "Name",
      "City",
      "Sector",
      "Stage",
      "Source",
      "Website",
      "GitHub Stars",
      "GitHub Forks",
      "HN Points",
      "News Mentions",
      "Momentum Score",
      "Pipeline Status",
      "Analyst Notes",
    ];

    const csvEscape = (val) => {
      const str = String(val ?? "");
      if (/[",\n\r]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const lines = [
      headers.join(","),
      ...rows.map((s) =>
        [
          s.id,
          s.name,
          s.city,
          s.sector,
          s.stage,
          s.source,
          s.website,
          s.github_stars,
          s.github_forks,
          s.hn_points,
          s.news_mentions,
          s.momentum_score,
          s.pipeline_status,
          s.analyst_notes,
        ]
          .map(csvEscape)
          .join(",")
      ),
    ];

    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `dealpulse-india-${dateStamp}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    showToast(`Exported ${rows.length} startups to CSV`, "success");
  }

  function scheduleFilterFetch() {
    clearTimeout(state.filterDebounceTimer);
    state.filterDebounceTimer = setTimeout(fetchFilteredStartups, 180);
  }

  function bindEvents() {
    els.refreshBtn.addEventListener("click", refreshLiveSignals);
    els.exportCsvBtn.addEventListener("click", exportFilteredCsv);

    els.filterSearch.addEventListener("input", scheduleFilterFetch);
    els.filterSector.addEventListener("change", fetchFilteredStartups);
    els.filterStage.addEventListener("change", fetchFilteredStartups);
    els.filterStatus.addEventListener("change", fetchFilteredStartups);
    els.filterMinScore.addEventListener("input", () => {
      els.filterMinScoreLabel.textContent = els.filterMinScore.value;
      scheduleFilterFetch();
    });

    els.resetFiltersBtn.addEventListener("click", () => {
      els.filterSearch.value = "";
      els.filterSector.value = "";
      els.filterStage.value = "";
      els.filterStatus.value = "";
      els.filterMinScore.value = "0";
      els.filterMinScoreLabel.textContent = "0";
      fetchFilteredStartups();
    });

    els.sortHeaders.forEach((th) => {
      th.addEventListener("click", () => {
        const key = th.dataset.sort;
        if (state.sortKey === key) {
          state.sortDir = state.sortDir === "desc" ? "asc" : "desc";
        } else {
          state.sortKey = key;
          state.sortDir = key === "name" || key === "sector" || key === "stage" || key === "source" || key === "pipeline_status" ? "asc" : "desc";
        }
        renderTable();
      });
    });

    els.tableBody.addEventListener("click", (event) => {
      const row = event.target.closest("tr[data-id]");
      if (!row) return;
      const id = Number(row.dataset.id);
      if (id) openStartupDossier(id);
    });

    els.drawerCloseBtn.addEventListener("click", closeDrawer);
    els.dossierBackdrop.addEventListener("click", closeDrawer);
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !els.dossierOverlay.classList.contains("hidden")) {
        closeDrawer();
      }
    });

    els.saveWorkflowBtn.addEventListener("click", saveWorkflowChanges);
    els.copyScreeningBtn.addEventListener("click", copyScreeningNote);
  }

  document.addEventListener("DOMContentLoaded", () => {
    bindEvents();
    fetchUniverseAndFiltered();
  });
})();
