/* DealPulse India — Koyfin / Mercury Institutional Terminal Logic */

(() => {
  "use strict";

  const DEFAULT_WEIGHTS = { dev: 35, buzz: 25, stage: 25, sector: 15 };
  const SLIDER_ACCENT = "#3B82F6";

  const state = {
    theme: localStorage.getItem("dealpulse-theme") === "light" ? "light" : "dark",
    allStartups: [],
    filteredStartups: [],
    selectedStartup: null,
    sortKey: "momentum_score",
    sortDir: "desc",
    pillarChart: null,
    filterDebounceTimer: null,
    thesisOpen: true,
    weights: { ...DEFAULT_WEIGHTS },
  };

  const els = {
    lastSyncedBadge: document.getElementById("last-synced-badge"),
    methodologyBtn: document.getElementById("methodology-btn"),
    invertThemeBtn: document.getElementById("invert-theme-btn"),
    invertThemeLabel: document.getElementById("invert-theme-label"),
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

    thesisToggleBtn: document.getElementById("thesis-toggle-btn"),
    thesisChevron: document.getElementById("thesis-chevron"),
    thesisPanel: document.getElementById("thesis-panel"),
    thesisSummaryBadge: document.getElementById("thesis-summary-badge"),
    resetWeightsBtn: document.getElementById("reset-weights-btn"),
    weightDev: document.getElementById("weight-dev"),
    weightBuzz: document.getElementById("weight-buzz"),
    weightStage: document.getElementById("weight-stage"),
    weightSector: document.getElementById("weight-sector"),
    weightDevLabel: document.getElementById("weight-dev-label"),
    weightBuzzLabel: document.getElementById("weight-buzz-label"),
    weightStageLabel: document.getElementById("weight-stage-label"),
    weightSectorLabel: document.getElementById("weight-sector-label"),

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
    drawerWeightsModeLabel: document.getElementById("drawer-weights-mode-label"),
    pillarDetailsGrid: document.getElementById("pillar-details-grid"),
    drawerSignalsCount: document.getElementById("drawer-signals-count"),
    drawerSignalsList: document.getElementById("drawer-signals-list"),
    drawerStatusSelect: document.getElementById("drawer-status-select"),
    drawerNotesInput: document.getElementById("drawer-notes-input"),
    drawerUpdatedAt: document.getElementById("drawer-updated-at"),
    saveWorkflowBtn: document.getElementById("save-workflow-btn"),
    copyScreeningBtn: document.getElementById("copy-screening-btn"),
    copyScreeningLabel: document.getElementById("copy-screening-label"),

    methodologyModal: document.getElementById("methodology-modal"),
    methodologyBackdrop: document.getElementById("methodology-backdrop"),
    methodologyCloseBtn: document.getElementById("methodology-close-btn"),
    methodologyDoneBtn: document.getElementById("methodology-done-btn"),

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
    return Number(num || 0).toLocaleString("en-IN");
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

  function isDefaultWeights() {
    const w = state.weights;
    return (
      w.dev === DEFAULT_WEIGHTS.dev &&
      w.buzz === DEFAULT_WEIGHTS.buzz &&
      w.stage === DEFAULT_WEIGHTS.stage &&
      w.sector === DEFAULT_WEIGHTS.sector
    );
  }

  function getNormalizedWeights() {
    const { dev, buzz, stage, sector } = state.weights;
    const sum = dev + buzz + stage + sector;
    if (sum <= 0) {
      return { dev: 0, buzz: 0, stage: 0, sector: 0, sum: 0 };
    }
    return {
      dev: dev / sum,
      buzz: buzz / sum,
      stage: stage / sum,
      sector: sector / sum,
      sum,
    };
  }

  function getEffectiveScore(startup) {
    if (isDefaultWeights()) {
      return Number(startup.momentum_score || 0);
    }
    const breakdown = parseBreakdown(startup);
    const pillars = breakdown.pillars || {};
    const norm = getNormalizedWeights();
    if (norm.sum <= 0) return 0;

    const devRaw = Number((pillars.developer_velocity && pillars.developer_velocity.raw_score) || 0);
    const buzzRaw = Number((pillars.community_media_buzz && pillars.community_media_buzz.raw_score) || 0);
    const stageRaw = Number((pillars.stage_timing_fit && pillars.stage_timing_fit.raw_score) || 0);
    const sectorRaw = Number((pillars.sector_tailwinds && pillars.sector_tailwinds.raw_score) || 0);

    const score = devRaw * norm.dev + buzzRaw * norm.buzz + stageRaw * norm.stage + sectorRaw * norm.sector;
    return Math.round(score * 100) / 100;
  }

  function updateSliderTrackFill(input, accentColor = SLIDER_ACCENT) {
    if (!input) return;
    const min = Number(input.min || 0);
    const max = Number(input.max || 100);
    const val = Number(input.value || 0);
    const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    const trackBg = state.theme === "light" ? "#E5E5E5" : "#222222";
    input.style.background = `linear-gradient(to right, ${accentColor} 0%, ${accentColor} ${pct}%, ${trackBg} ${pct}%, ${trackBg} 100%)`;
  }

  function refreshAllSliderTracks() {
    updateSliderTrackFill(els.filterMinScore, "#3B82F6");
    updateSliderTrackFill(els.weightDev, "#10B981");
    updateSliderTrackFill(els.weightBuzz, "#F59E0B");
    updateSliderTrackFill(els.weightStage, "#3B82F6");
    updateSliderTrackFill(els.weightSector, "#8B5CF6");
  }

  function applyTheme(theme) {
    state.theme = theme === "light" ? "light" : "dark";
    if (state.theme === "light") {
      document.documentElement.setAttribute("data-theme", "light");
      els.invertThemeLabel.textContent = "Dark Mode";
    } else {
      document.documentElement.removeAttribute("data-theme");
      els.invertThemeLabel.textContent = "Light Mode";
    }
    localStorage.setItem("dealpulse-theme", state.theme);
    refreshAllSliderTracks();

    if (state.selectedStartup && !els.dossierOverlay.classList.contains("hidden")) {
      renderPillarChart(parseBreakdown(state.selectedStartup));
    }
  }

  function showToast(message, type = "info") {
    const dotColors = {
      success: "#10B981",
      warning: "#F59E0B",
      error: "#F59E0B",
      info: "#3B82F6",
    };
    const toast = document.createElement("div");
    toast.className =
      "dp-surface pointer-events-auto flex max-w-sm items-center gap-2.5 rounded-md px-3.5 py-2.5 text-xs dp-text-primary shadow-xl transition-all duration-200 font-mono-num";
    toast.innerHTML = `<span class="h-1.5 w-1.5 shrink-0 rounded-full" style="background-color: ${dotColors[type] || dotColors.info};"></span><span>${escapeHtml(message)}</span>`;
    els.toastContainer.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = "0";
      toast.style.transform = "translateY(6px)";
      setTimeout(() => toast.remove(), 220);
    }, 3400);
  }

  function getSectorDotColor(sector) {
    const s = String(sector || "").toLowerCase();
    if (s.includes("ai") || s.includes("ml") || s.includes("agent")) {
      return "#8B5CF6";
    }
    if (s.includes("fintech") || s.includes("payment")) {
      return "#10B981";
    }
    if (s.includes("saas") || s.includes("dev")) {
      return "#3B82F6";
    }
    return "#F59E0B";
  }

  function renderSectorBadgeInner(sector) {
    const label = String(sector || "Other");
    const dotColor = getSectorDotColor(label);
    return `<span class="h-1.5 w-1.5 rounded-full shrink-0" style="background-color: ${dotColor};"></span>${escapeHtml(label)}`;
  }

  function renderStatusBadgeHtml(status) {
    const st = String(status || "New Signal");
    const lower = st.toLowerCase();
    let dotColor = "#3B82F6"; // New Signal -> Blue dot
    if (lower === "watching") dotColor = "#F59E0B"; // Watching -> Amber dot
    else if (lower === "outreach") dotColor = "#10B981"; // Outreach -> Green dot
    else if (lower === "passed") dotColor = "#71717A"; // Passed -> Gray dot

    return `<span class="dp-badge-neutral inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium font-mono-num"><span class="h-1.5 w-1.5 rounded-full shrink-0" style="background-color: ${dotColor};"></span>${escapeHtml(st)}</span>`;
  }

  function getScoreMeta(score) {
    const val = Number(score || 0);
    if (val >= 70) {
      return { textClass: "score-high", barColor: "#10B981" };
    }
    if (val >= 60) {
      return { textClass: "score-mid", barColor: "#3B82F6" };
    }
    if (val >= 50) {
      return { textClass: "score-warn", barColor: "#F59E0B" };
    }
    return { textClass: "score-low", barColor: "#F43F5E" };
  }

  function populateFilterDropdowns(startups) {
    const currentSector = els.filterSector.value;
    const currentStage = els.filterStage.value;

    const sectors = Array.from(new Set(startups.map((s) => s.sector).filter(Boolean))).sort();
    const stages = Array.from(new Set(startups.map((s) => s.stage).filter(Boolean))).sort();

    els.filterSector.innerHTML =
      `<option value="">All Sectors</option>` +
      sectors.map((sec) => `<option value="${escapeHtml(sec)}">${escapeHtml(sec)}</option>`).join("");
    els.filterStage.innerHTML =
      `<option value="">All Stages</option>` +
      stages.map((stg) => `<option value="${escapeHtml(stg)}">${escapeHtml(stg)}</option>`).join("");

    if (sectors.includes(currentSector)) els.filterSector.value = currentSector;
    if (stages.includes(currentStage)) els.filterStage.value = currentStage;
  }

  function renderKPIs(universe) {
    const total = universe.length;
    const scores = universe.map((s) => getEffectiveScore(s));
    const highMomentum = scores.filter((sc) => sc >= 75).length;
    const watchingCount = universe.filter((s) => s.pipeline_status === "Watching").length;
    const outreachCount = universe.filter((s) => s.pipeline_status === "Outreach").length;
    const activeCount = watchingCount + outreachCount;
    const avgScore = total > 0 ? scores.reduce((acc, sc) => acc + sc, 0) / total : 0;
    const topScore = total > 0 ? Math.max(...scores) : 0;

    els.kpiTotal.textContent = formatNumber(total);
    const pctHigh = total > 0 ? Math.round((highMomentum / total) * 100) : 0;
    els.kpiHighMomentum.textContent = formatNumber(highMomentum);
    els.kpiHighMomentumSub.textContent = `${pctHigh}% of tracked`;

    els.kpiActivePipeline.textContent = formatNumber(activeCount);
    els.kpiActivePipelineSub.textContent = `${watchingCount} Watching · ${outreachCount} Outreach`;

    els.kpiAvgScore.textContent = avgScore.toFixed(1);
    els.kpiTopScoreSub.textContent = `Peak: ${topScore.toFixed(1)}`;
  }

  function getVisibleRows() {
    const minScore = Number(els.filterMinScore.value || 0);
    const items = state.filteredStartups
      .map((s) => ({ ...s, effective_score: getEffectiveScore(s) }))
      .filter((s) => (isDefaultWeights() ? true : s.effective_score >= minScore));

    const key = state.sortKey;
    const dir = state.sortDir === "asc" ? 1 : -1;

    items.sort((a, b) => {
      if (key === "momentum_score") {
        return (a.effective_score - b.effective_score) * dir;
      }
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
        span.className = "sort-indicator text-[10px] dp-text-primary";
      } else {
        span.textContent = "";
        span.className = "sort-indicator text-[10px] dp-text-faint";
      }
    });
  }

  function renderTable() {
    const rows = getVisibleRows();
    const totalCount = state.allStartups.length;
    const thesisNote = isDefaultWeights() ? "" : " · Custom Thesis Ranking";
    els.resultsCountLabel.textContent = `Showing ${rows.length} of ${totalCount} tracked startups${thesisNote}`;
    updateSortIndicators();

    if (rows.length === 0) {
      els.tableBody.innerHTML = `
        <tr>
          <td colspan="7" class="px-4 py-12 text-center text-xs dp-text-muted font-mono-num">
            No startups match the active filters. Try lowering Min Score or resetting filters.
          </td>
        </tr>
      `;
      return;
    }

    els.tableBody.innerHTML = rows
      .map((s) => {
        const score = s.effective_score;
        const scoreMeta = getScoreMeta(score);
        const website = safeUrl(s.website);
        const selectedClass = state.selectedStartup && state.selectedStartup.id === s.id ? "is-selected" : "";

        const sources = String(s.source || "Direct")
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean)
          .slice(0, 3)
          .map(
            (src) =>
              `<span class="dp-badge-neutral inline-block rounded-md px-2 py-0.5 text-[10px] font-mono-num">${escapeHtml(src)}</span>`
          )
          .join(" ");

        const metricPills = [];
        if (s.github_stars > 0) {
          metricPills.push(
            `<span title="GitHub Stars" class="dp-badge-neutral inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-mono-num">★ ${formatNumber(s.github_stars)}</span>`
          );
        }
        if (s.hn_points > 0) {
          metricPills.push(
            `<span title="Hacker News Points" class="dp-badge-neutral inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-mono-num">▲ ${formatNumber(s.hn_points)}</span>`
          );
        }
        if (s.news_mentions > 0) {
          metricPills.push(
            `<span title="Press Mentions" class="dp-badge-neutral inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-mono-num">PR ${formatNumber(s.news_mentions)}</span>`
          );
        }
        if (metricPills.length === 0) {
          metricPills.push(`<span class="text-[10px] font-mono-num dp-text-faint">—</span>`);
        }

        const websiteLinkHtml = website
          ? `<a
               href="${escapeHtml(website)}"
               target="_blank"
               rel="noopener noreferrer"
               title="Open website"
               onclick="event.stopPropagation()"
               class="inline-flex h-5 w-5 items-center justify-center rounded-md dp-text-muted transition hover:opacity-75"
             >
               <svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                 <path stroke-linecap="round" stroke-linejoin="round" d="M14 3h7v7m0-7L10 14M5 7v12a2 2 0 002 2h12" />
               </svg>
             </a>`
          : "";

        return `
          <tr class="deal-row cursor-pointer ${selectedClass}" data-id="${s.id}">
            <td class="px-4 py-2.5">
              <div class="min-w-0">
                <div class="flex items-center gap-1.5">
                  <span class="truncate font-semibold dp-text-primary">${escapeHtml(s.name)}</span>
                  ${websiteLinkHtml}
                </div>
                <div class="mt-0.5 text-[11px] dp-text-muted font-mono-num">${escapeHtml(s.city || "India")}</div>
              </div>
            </td>
            <td class="px-3 py-2.5 whitespace-nowrap">
              <span class="dp-badge-neutral inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium font-mono-num">
                ${renderSectorBadgeInner(s.sector)}
              </span>
            </td>
            <td class="px-3 py-2.5 whitespace-nowrap dp-text-secondary font-mono-num">${escapeHtml(s.stage || "Seed")}</td>
            <td class="px-3 py-2.5">
              <div class="flex flex-wrap gap-1">${sources}</div>
            </td>
            <td class="px-3 py-2.5 whitespace-nowrap">
              <div class="flex items-center gap-1.5">${metricPills.join("")}</div>
            </td>
            <td class="px-3 py-2.5 whitespace-nowrap">
              <div class="flex items-center gap-2.5">
                <span class="w-10 text-right text-xs font-semibold font-mono-num ${scoreMeta.textClass}">${score.toFixed(1)}</span>
                <div class="score-track h-1 w-20 overflow-hidden rounded-full">
                  <div class="h-full rounded-full transition-all duration-150" style="width: ${Math.min(100, Math.max(0, score))}%; background-color: ${scoreMeta.barColor};"></div>
                </div>
              </div>
            </td>
            <td class="px-4 py-2.5 whitespace-nowrap">
              ${renderStatusBadgeHtml(s.pipeline_status)}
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
    if (minScore > 0 && isDefaultWeights()) {
      params.set("min_score", String(minScore));
    }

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
      els.lastSyncedBadge.textContent = `SYNCED ${nowStr}`;
    } catch (err) {
      els.tableBody.innerHTML = `
        <tr>
          <td colspan="7" class="px-4 py-12 text-center text-xs dp-text-muted font-mono-num">
            Error loading backend data (${escapeHtml(err.message)}). Verify FastAPI is running.
          </td>
        </tr>
      `;
      showToast(`Backend error: ${err.message}`, "error");
    }
  }

  function updateThesisLabels() {
    const norm = getNormalizedWeights();
    const pct = (val) => (norm.sum > 0 ? Math.round((val / norm.sum) * 100) : 0);

    const devP = pct(state.weights.dev);
    const buzzP = pct(state.weights.buzz);
    const stageP = pct(state.weights.stage);
    const sectorP = pct(state.weights.sector);

    els.weightDevLabel.textContent = isDefaultWeights() ? "35%" : `${state.weights.dev} (${devP}%)`;
    els.weightBuzzLabel.textContent = isDefaultWeights() ? "25%" : `${state.weights.buzz} (${buzzP}%)`;
    els.weightStageLabel.textContent = isDefaultWeights() ? "25%" : `${state.weights.stage} (${stageP}%)`;
    els.weightSectorLabel.textContent = isDefaultWeights() ? "15%" : `${state.weights.sector} (${sectorP}%)`;

    els.thesisSummaryBadge.textContent = `DEV ${devP}% · BUZZ ${buzzP}% · STAGE ${stageP}% · SECTOR ${sectorP}%`;
    refreshAllSliderTracks();
  }

  function handleThesisWeightChange() {
    state.weights = {
      dev: Number(els.weightDev.value),
      buzz: Number(els.weightBuzz.value),
      stage: Number(els.weightStage.value),
      sector: Number(els.weightSector.value),
    };
    updateThesisLabels();
    renderKPIs(state.allStartups);
    renderTable();

    if (state.selectedStartup && !els.dossierOverlay.classList.contains("hidden")) {
      renderDrawer(state.selectedStartup, false);
    }
  }

  function renderPillarChart(breakdown) {
    const pillars = (breakdown && breakdown.pillars) || {};
    const norm = getNormalizedWeights();
    const isLight = state.theme === "light";

    const barColors = ["#10B981", "#F59E0B", "#3B82F6", "#8B5CF6"];
    const tickColor = isLight ? "#71717A" : "#888888";
    const labelColor = isLight ? "#09090B" : "#D4D4D8";
    const gridColor = isLight ? "rgba(0, 0, 0, 0.06)" : "rgba(255, 255, 255, 0.06)";
    const tooltipBg = isLight ? "#FFFFFF" : "#0A0A0A";
    const tooltipBorder = isLight ? "#E5E5E5" : "#222222";
    const tooltipTitle = isLight ? "#09090B" : "#FFFFFF";
    const tooltipBody = isLight ? "#3F3F46" : "#D4D4D8";

    const orderedKeys = [
      { key: "developer_velocity", label: "Developer Velocity", weight: norm.dev, color: "#10B981" },
      { key: "community_media_buzz", label: "Community & Media Buzz", weight: norm.buzz, color: "#F59E0B" },
      { key: "stage_timing_fit", label: "Stage & Timing Fit", weight: norm.stage, color: "#3B82F6" },
      { key: "sector_tailwinds", label: "Sector Tailwinds", weight: norm.sector, color: "#8B5CF6" },
    ];

    const labels = orderedKeys.map((item) => `${item.label} (${Math.round(item.weight * 100)}%)`);
    const values = orderedKeys.map((item) => Number((pillars[item.key] && pillars[item.key].raw_score) || 0));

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
            backgroundColor: barColors,
            borderColor: barColors,
            borderWidth: 0,
            borderRadius: 3,
            barThickness: 16,
          },
        ],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 180 },
        scales: {
          x: {
            min: 0,
            max: 100,
            grid: { color: gridColor },
            ticks: {
              color: tickColor,
              font: { family: "JetBrains Mono, monospace", size: 10 },
            },
          },
          y: {
            grid: { display: false },
            ticks: {
              color: labelColor,
              font: { family: "Inter, sans-serif", size: 11, weight: "500" },
            },
          },
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: tooltipBg,
            borderColor: tooltipBorder,
            borderWidth: 1,
            cornerRadius: 4,
            titleColor: tooltipTitle,
            bodyColor: tooltipBody,
            callbacks: {
              label: (context) => {
                const item = orderedKeys[context.dataIndex];
                const p = pillars[item.key] || {};
                const raw = Number(p.raw_score || 0);
                const weighted = (raw * item.weight).toFixed(1);
                return `Raw: ${raw.toFixed(1)}/100 · Weighted: +${weighted}`;
              },
            },
          },
        },
      },
    });

    els.drawerWeightsModeLabel.textContent = isDefaultWeights()
      ? "Weighted 0–100 Index"
      : "Custom Thesis Weights Active";

    els.pillarDetailsGrid.innerHTML = orderedKeys
      .map((item) => {
        const p = pillars[item.key] || {};
        const raw = Number(p.raw_score || 0);
        const weighted = (raw * item.weight).toFixed(1);
        const pctLabel = Math.round(item.weight * 100);
        return `
          <div class="dp-elevated rounded-md p-2.5">
            <div class="flex items-center justify-between gap-2">
              <span class="inline-flex items-center gap-1.5 text-[11px] font-medium dp-text-secondary">
                <span class="h-1.5 w-1.5 rounded-full shrink-0" style="background-color: ${item.color};"></span>
                ${escapeHtml(item.label)} (${pctLabel}%)
              </span>
              <span class="text-[11px] font-semibold font-mono-num dp-text-primary">${raw.toFixed(1)} <span class="dp-text-muted">(+${weighted})</span></span>
            </div>
            <p class="mt-1 text-[11px] leading-snug dp-text-muted">${escapeHtml(p.rationale || "No signal rationale available")}</p>
          </div>
        `;
      })
      .join("");
  }

  function renderDrawer(startup, refreshTableSelection = true) {
    state.selectedStartup = startup;
    const score = getEffectiveScore(startup);
    const scoreMeta = getScoreMeta(score);
    const website = safeUrl(startup.website);

    els.drawerName.textContent = startup.name;
    els.drawerScorePill.textContent = `${score.toFixed(1)} / 100`;
    els.drawerScorePill.className = `dp-badge-neutral rounded-md px-2 py-0.5 text-xs font-bold font-mono-num ${scoreMeta.textClass}`;
    els.drawerCity.textContent = startup.city || "India";
    els.drawerSectorBadge.className = "dp-badge-neutral inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium font-mono-num";
    els.drawerSectorBadge.innerHTML = renderSectorBadgeInner(startup.sector);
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
      <span class="dp-badge-neutral rounded-md px-2 py-1 text-[11px] font-mono-num">GitHub Stars: <strong class="dp-text-primary">${formatNumber(startup.github_stars)}</strong></span>
      <span class="dp-badge-neutral rounded-md px-2 py-1 text-[11px] font-mono-num">GitHub Forks: <strong class="dp-text-primary">${formatNumber(startup.github_forks)}</strong></span>
      <span class="dp-badge-neutral rounded-md px-2 py-1 text-[11px] font-mono-num">HN Points: <strong class="dp-text-primary">${formatNumber(startup.hn_points)}</strong></span>
      <span class="dp-badge-neutral rounded-md px-2 py-1 text-[11px] font-mono-num">Press Mentions: <strong class="dp-text-primary">${formatNumber(startup.news_mentions)}</strong></span>
    `;

    renderPillarChart(parseBreakdown(startup));

    const signals = Array.isArray(startup.signals) ? startup.signals : [];
    els.drawerSignalsCount.textContent = String(signals.length);

    if (signals.length === 0) {
      els.drawerSignalsList.innerHTML = `<p class="text-xs dp-text-muted font-mono-num">No historical signal records attached.</p>`;
    } else {
      els.drawerSignalsList.innerHTML = signals
        .map((sig) => {
          const url = safeUrl(sig.url);
          const titleHtml = url
            ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="font-medium dp-text-primary hover:underline">${escapeHtml(sig.title)}</a>`
            : `<span class="font-medium dp-text-primary">${escapeHtml(sig.title)}</span>`;
          return `
            <div class="dp-elevated rounded-md p-3">
              <div class="flex items-center justify-between gap-2">
                <span class="dp-badge-neutral rounded-md px-1.5 py-0.5 text-[10px] font-mono-num uppercase">${escapeHtml(sig.signal_type)}</span>
                <span class="text-[10px] dp-text-muted font-mono-num">${escapeHtml(formatTimestamp(sig.detected_at))}</span>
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

    if (refreshTableSelection) {
      renderTable();
    }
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

  function openMethodologyModal() {
    els.methodologyModal.classList.remove("hidden");
    els.methodologyModal.classList.add("flex");
    requestAnimationFrame(() => {
      els.methodologyBackdrop.classList.remove("opacity-0");
    });
  }

  function closeMethodologyModal() {
    els.methodologyBackdrop.classList.add("opacity-0");
    setTimeout(() => {
      els.methodologyModal.classList.add("hidden");
      els.methodologyModal.classList.remove("flex");
    }, 180);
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
      showToast(`Saved status (${updated.pipeline_status}) for ${updated.name}`, "success");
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
    const norm = getNormalizedWeights();

    const pillarDefs = [
      { key: "developer_velocity", label: "Developer Velocity", weight: norm.dev },
      { key: "community_media_buzz", label: "Community & Media Buzz", weight: norm.buzz },
      { key: "stage_timing_fit", label: "Stage & Timing Fit", weight: norm.stage },
      { key: "sector_tailwinds", label: "Sector Tailwinds", weight: norm.sector },
    ];

    let topDriver = "Balanced Multi-Signal Profile";
    let bestWeighted = -1;
    pillarDefs.forEach((def) => {
      const p = pillars[def.key] || {};
      const raw = Number(p.raw_score || 0);
      const weighted = raw * def.weight;
      if (weighted > bestWeighted) {
        bestWeighted = weighted;
        topDriver = `${def.label} (${raw.toFixed(1)}/100)`;
      }
    });

    const signals = Array.isArray(s.signals) ? s.signals : [];
    const signalHighlights = signals
      .slice(0, 3)
      .map((sig) => `- [${sig.signal_type}] ${sig.title}`)
      .join("\n");

    const currentNotes = els.drawerNotesInput.value.trim() || "None recorded";
    const currentStatus = els.drawerStatusSelect.value || s.pipeline_status;
    const effectiveScore = getEffectiveScore(s);

    const note = [
      `DEALPULSE INDIA — VC SCREENING NOTE`,
      `Company: ${s.name} (${s.city || "India"})`,
      `Stage / Sector: ${s.stage} · ${s.sector}`,
      `Momentum Score: ${effectiveScore.toFixed(1)}/100 | Top Driver: ${topDriver}`,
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
    const rows = getVisibleRows();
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
          s.effective_score.toFixed(2),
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
    els.invertThemeBtn.addEventListener("click", () => {
      applyTheme(state.theme === "dark" ? "light" : "dark");
    });

    els.methodologyBtn.addEventListener("click", openMethodologyModal);
    els.methodologyCloseBtn.addEventListener("click", closeMethodologyModal);
    els.methodologyDoneBtn.addEventListener("click", closeMethodologyModal);
    els.methodologyBackdrop.addEventListener("click", closeMethodologyModal);

    els.refreshBtn.addEventListener("click", refreshLiveSignals);
    els.exportCsvBtn.addEventListener("click", exportFilteredCsv);

    els.filterSearch.addEventListener("input", scheduleFilterFetch);
    els.filterSector.addEventListener("change", fetchFilteredStartups);
    els.filterStage.addEventListener("change", fetchFilteredStartups);
    els.filterStatus.addEventListener("change", fetchFilteredStartups);
    els.filterMinScore.addEventListener("input", () => {
      els.filterMinScoreLabel.textContent = els.filterMinScore.value;
      updateSliderTrackFill(els.filterMinScore);
      if (isDefaultWeights()) {
        scheduleFilterFetch();
      } else {
        renderTable();
      }
    });

    els.resetFiltersBtn.addEventListener("click", () => {
      els.filterSearch.value = "";
      els.filterSector.value = "";
      els.filterStage.value = "";
      els.filterStatus.value = "";
      els.filterMinScore.value = "0";
      els.filterMinScoreLabel.textContent = "0";
      updateSliderTrackFill(els.filterMinScore);
      fetchFilteredStartups();
    });

    els.thesisToggleBtn.addEventListener("click", () => {
      state.thesisOpen = !state.thesisOpen;
      els.thesisToggleBtn.setAttribute("aria-expanded", String(state.thesisOpen));
      els.thesisChevron.textContent = state.thesisOpen ? "▾" : "▸";
      els.thesisPanel.classList.toggle("hidden", !state.thesisOpen);
    });

    [els.weightDev, els.weightBuzz, els.weightStage, els.weightSector].forEach((slider) => {
      slider.addEventListener("input", handleThesisWeightChange);
    });

    els.resetWeightsBtn.addEventListener("click", () => {
      state.weights = { ...DEFAULT_WEIGHTS };
      els.weightDev.value = String(DEFAULT_WEIGHTS.dev);
      els.weightBuzz.value = String(DEFAULT_WEIGHTS.buzz);
      els.weightStage.value = String(DEFAULT_WEIGHTS.stage);
      els.weightSector.value = String(DEFAULT_WEIGHTS.sector);
      updateThesisLabels();
      renderKPIs(state.allStartups);
      fetchFilteredStartups();
      if (state.selectedStartup && !els.dossierOverlay.classList.contains("hidden")) {
        renderDrawer(state.selectedStartup, false);
      }
      showToast("Thesis weights reset to default (35/25/25/15)", "info");
    });

    els.sortHeaders.forEach((th) => {
      th.addEventListener("click", () => {
        const key = th.dataset.sort;
        if (state.sortKey === key) {
          state.sortDir = state.sortDir === "desc" ? "asc" : "desc";
        } else {
          state.sortKey = key;
          state.sortDir =
            key === "name" || key === "sector" || key === "stage" || key === "source" || key === "pipeline_status"
              ? "asc"
              : "desc";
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
      if (event.key !== "Escape") return;
      if (!els.methodologyModal.classList.contains("hidden")) {
        closeMethodologyModal();
      } else if (!els.dossierOverlay.classList.contains("hidden")) {
        closeDrawer();
      }
    });

    els.saveWorkflowBtn.addEventListener("click", saveWorkflowChanges);
    els.copyScreeningBtn.addEventListener("click", copyScreeningNote);
  }

  document.addEventListener("DOMContentLoaded", () => {
    applyTheme(state.theme);
    updateThesisLabels();
    bindEvents();
    fetchUniverseAndFiltered();
  });
})();
