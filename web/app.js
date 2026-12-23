/* Market Digest PWA — 真实数据版。
   数据全部来自后端 /api（SQLite + 采集器），清单与持仓持久化在服务端 watchlists.json。 */
(function () {
  const $ = function (sel) { return document.querySelector(sel); };
  const $$ = function (sel) { return document.querySelectorAll(sel); };

  /* ---------- 全局数据（由 /api/dashboard 填充） ---------- */
  const data = {
    updatedAt: "",
    highlights: [],
    market: { indices: [], commodities: [], forex: [] },
    funds: { all: [], changed: [] },
    calendar: [],
    bonds: [],
    stocks: []
  };
  const state = { tab: "home", category: "indices", symbolId: null, range: 30 };
  const CAT_NAME = { indices: "指数", commodities: "商品", forex: "外汇/利率" };
  let chart = null;
  let manageMarket = false;
  let manageFunds = false;

  /* ---------- 工具 ---------- */
  function hasSeries(item) { return item.series && item.series.length > 0; }
  function latest(item) { return item.series[item.series.length - 1].value; }
  function pct(item) {
    const s = item.series;
    if (!s || s.length < 2) { return 0; }
    const a = s[s.length - 2].value, b = s[s.length - 1].value;
    return a ? ((b - a) / a) * 100 : 0;
  }
  function fmtPct(p) { return (p >= 0 ? "+" : "") + p.toFixed(2) + "%"; }
  function cls(p) { return p >= 0 ? "up" : "down"; } // 美股配色：涨绿跌红
  function fmtVal(v) {
    if (v == null) { return "—"; }
    return Number(v).toLocaleString("en-US", { maximumFractionDigits: 4 });
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove("show"); }, 2600);
  }

  async function reloadData() {
    const d = await API.dashboard();
    Object.keys(data).forEach(function (k) { if (d[k] !== undefined) { data[k] = d[k]; } });
    document.body.classList.toggle("static-mode", API.mode === "static");
    $$(".updated-at").forEach(function (el) { el.textContent = data.updatedAt || "未采集"; });
    renderAll();
  }
  function renderAll() {
    renderHome();
    renderMarket();
    renderFunds();
    renderStocks();
    renderCalendar();
  }

  /* ---------- Tab 切换 ---------- */
  function switchTab(tab) {
    state.tab = tab;
    $$("#tabbar button").forEach(function (b) { b.classList.toggle("active", b.dataset.tab === tab); });
    $$(".page").forEach(function (p) { p.classList.toggle("active", p.id === "page-" + tab); });
    if (tab === "market" && chart) { chart.resize(); }
  }

  /* ---------- ① 首页 ---------- */
  function renderHome() {
    $("#highlights").innerHTML = data.highlights.map(function (h) {
      const attr = h.tab ? ' data-tab="' + h.tab + '"' : "";
      return "<li" + attr + "><span>" + h.icon + "</span><span>" + esc(h.text) + "</span></li>";
    }).join("") || '<li><span>✅</span><span>暂无要点</span></li>';

    const picks = [["indices", "^GSPC"], ["indices", "^NDX"], ["commodities", "GC=F"], ["forex", "^TNX"]];
    $("#quick-glance").innerHTML = picks.map(function (pk) {
      const item = data.market[pk[0]].find(function (i) { return i.id === pk[1]; });
      if (!item) { return ""; }
      const val = hasSeries(item) ? fmtVal(latest(item)) + item.unit : "待采集";
      const p = pct(item);
      const pctHtml = hasSeries(item)
        ? '<span class="g-pct ' + cls(p) + '">' + fmtPct(p) + "</span>" : '<span class="g-pct">—</span>';
      return '<div class="glance-row" data-tab="market" data-cat="' + pk[0] + '" data-id="' + esc(item.id) + '">'
        + '<span class="g-name">' + esc(item.name) + "</span>"
        + '<span class="g-val">' + val + "</span>" + pctHtml + "</div>";
    }).join("");

    $("#funds-brief").textContent = data.funds.changed.length
      ? data.funds.changed.length + " 只有变化" : "无变化 · 监控 " + data.funds.all.length + " 只";
    let total = 0, high = 0;
    data.calendar.forEach(function (g) {
      g.events.forEach(function (e) { total++; if (e.impact === "High" && !e.done) { high++; } });
    });
    $("#calendar-brief").textContent = "本周 " + total + " 场 · 高影响待公布 " + high + " 场";
    const d = new Date();
    $("#today-date").textContent = (d.getMonth() + 1) + "-" + d.getDate();
  }

  /* ---------- ② 行情 ---------- */
  function currentSymbol() {
    const list = data.market[state.category];
    return list.find(function (i) { return i.id === state.symbolId; }) || list[0] || null;
  }

  function renderMarketHead() {
    const item = currentSymbol();
    if (!item) {
      $("#sym-name").textContent = "暂无标的";
      $("#sym-val").textContent = "";
      $("#sym-pct").textContent = "";
      return;
    }
    $("#sym-name").textContent = item.name;
    if (hasSeries(item)) {
      const p = pct(item);
      $("#sym-val").textContent = fmtVal(latest(item)) + item.unit;
      const pctEl = $("#sym-pct");
      pctEl.textContent = fmtPct(p);
      pctEl.className = "sym-pct " + cls(p);
    } else {
      $("#sym-val").textContent = "待采集";
      $("#sym-pct").textContent = "";
    }
  }

  function renderSymList() {
    const list = data.market[state.category];
    const curId = state.symbolId || (list[0] && list[0].id);
    let html = '<div class="list-head"><span>标的列表（' + list.length + '）</span>'
      + '<button id="btn-manage-symbols" class="mini-btn">' + (manageMarket ? "完成" : "管理") + "</button></div>";
    if (!list.length) { html += '<div class="no-position">暂无标的，点「管理」添加</div>'; }
    html += list.map(function (item) {
      const cur = item.id === curId ? " current" : "";
      const val = hasSeries(item) ? fmtVal(latest(item)) + item.unit : "待采集";
      const pctHtml = hasSeries(item)
        ? '<span class="g-pct ' + cls(pct(item)) + '">' + fmtPct(pct(item)) + "</span>"
        : '<span class="g-pct">—</span>';
      return '<div class="sym-row' + cur + '" data-id="' + esc(item.id) + '">'
        + '<span class="g-name">' + esc(item.name) + "</span>"
        + '<span class="g-val">' + val + "</span>" + pctHtml
        + (manageMarket ? '<button class="del-btn" data-del-sym="' + esc(item.id) + '">🗑</button>' : "")
        + "</div>";
    }).join("");
    if (manageMarket) {
      html += '<button id="btn-add-symbol" class="mini-add">＋ 添加' + CAT_NAME[state.category] + "</button>";
    }
    $("#sym-list").innerHTML = html;
  }

  function renderChart() {
    const item = currentSymbol();
    if (!chart) { chart = echarts.init($("#chart")); }
    if (!item || !hasSeries(item)) { chart.clear(); return; }
    // 按日期裁剪：1月=30天 / 3月=90天 / 6月=180天 / 1年=365天（默认 1月）
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - state.range);
    const cutoffStr = cutoff.toISOString().slice(0, 10);
    const series = item.series.filter(function (p) { return p.date >= cutoffStr; });
    if (!series.length) { chart.clear(); return; }
    const color = latest(item) >= series[0].value ? "#81c995" : "#f28b82";
    chart.setOption({
      animation: false,
      grid: { left: 8, right: 12, top: 12, bottom: 4, containLabel: true },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#282a2c", borderColor: "#3c4043",
        textStyle: { color: "#e3e3e3", fontSize: 12 },
        valueFormatter: function (v) { return fmtVal(v); }
      },
      xAxis: {
        type: "category", data: series.map(function (p) { return p.date.slice(5); }),
        axisLine: { lineStyle: { color: "#3c4043" } },
        axisLabel: { color: "#9aa0a6", fontSize: 10 }
      },
      yAxis: {
        type: "value", scale: true,
        splitLine: { lineStyle: { color: "#2d2f31" } },
        axisLabel: { color: "#9aa0a6", fontSize: 10 }
      },
      series: [{
        type: "line", data: series.map(function (p) { return p.value; }),
        showSymbol: false, lineStyle: { color: color, width: 2 },
        itemStyle: { color: color }, areaStyle: { color: color, opacity: 0.08 }
      }]
    }, true);
  }

  function renderMarket() {
    renderMarketHead();
    renderSymList();
    renderChart();
  }

  /* ---------- ③ QDII 基金（真实申购状态，变化与历史对比） ---------- */
  function statusTag(applyStatus) {
    const s = applyStatus || "";
    if (s.indexOf("暂停") >= 0) { return "halt"; }
    if (s.indexOf("限") >= 0) { return "limit"; }
    if (s.indexOf("开放") >= 0) { return "open"; }
    return "limit";
  }
  const STATUS_TAG = { halt: "暂停", limit: "限额/状态", open: "开放" };

  function renderFunds() {
    const changed = data.funds.changed;
    $("#funds-changed").innerHTML = "<h2>🔴 有变化（" + changed.length + "）</h2>"
      + (changed.length ? changed.map(function (f) {
        return '<div class="fund-change"><div>' + esc(f.name) + " <small>" + esc(f.code) + "</small></div>"
          + '<div class="quota">' + esc(f.from) + " → " + esc(f.to) + "</div></div>";
      }).join("") : '<div class="cal-nums">与历史相比无变化</div>');

    $("#funds-count").textContent = data.funds.all.length;
    let html = '<div class="list-head"><span>监控基金清单（settings 同步）</span>'
      + '<button id="btn-manage-funds" class="mini-btn">' + (manageFunds ? "完成" : "管理") + "</button></div>"
      + '<table class="fund-table"><tr><th>代码</th><th>名称</th><th>净值</th><th>申购状态</th>'
      + (manageFunds ? "<th></th>" : "") + "</tr>"
      + data.funds.all.map(function (f) {
        const tag = statusTag(f.applyStatus);
        return '<tr><td class="code">' + esc(f.code) + "</td><td>" + esc(f.name) + "</td>"
          + "<td>" + fmtVal(f.nav) + "</td>"
          + '<td><span class="tag ' + tag + '">' + STATUS_TAG[tag] + "</span> " + esc(f.applyStatus) + "</td>"
          + (manageFunds ? '<td><button class="del-btn" data-del-fund="' + esc(f.code) + '">🗑</button></td>' : "")
          + "</tr>";
      }).join("") + "</table>";
    if (manageFunds) { html += '<button id="btn-add-fund" class="mini-add">＋ 添加基金（代码即可，名称与状态自动采集）</button>'; }
    $("#funds-all").innerHTML = html;
  }

  /* ---------- ④ 个股监控（真实行情 + 服务端持仓） ---------- */
  function renderStocks() {
    $("#stock-list").innerHTML = data.stocks.map(function (w) {
      const cur = w.currency || "";
      let quoteHtml, posHtml;
      if (hasSeries(w)) {
        const p = pct(w);
        quoteHtml = '<div class="stock-quote"><div class="stock-price">' + cur + fmtVal(latest(w)) + "</div>"
          + '<div class="g-pct ' + cls(p) + '">' + fmtPct(p) + "</div></div>";
      } else {
        quoteHtml = '<div class="stock-quote"><div class="stock-price">待采集</div>'
          + '<div class="g-pct">下次刷新后显示</div></div>';
      }
      if (w.cost != null && w.cost > 0) {
        let profitText = "—", profitCls = "";
        if (hasSeries(w)) {
          const profit = (latest(w) - w.cost) * (w.shares || 0);
          const profitPct = (latest(w) - w.cost) / w.cost * 100;
          profitText = (profit >= 0 ? "+" : "") + cur + fmtVal(Math.round(profit * 100) / 100)
            + "（" + fmtPct(profitPct) + "）";
          profitCls = cls(profit);
        }
        posHtml = '<div class="position-box">'
          + "<div><span>成本价</span><b>" + cur + fmtVal(w.cost) + "</b></div>"
          + "<div><span>股数</span><b>" + fmtVal(w.shares || 0) + "</b></div>"
          + '<div><span>持仓盈亏</span><b class="' + profitCls + '">' + profitText + "</b></div></div>";
      } else {
        posHtml = '<div class="no-position">未持仓 · 仅关注行情，可点击「录入持仓」添加成本</div>';
      }
      return '<div class="card stock-card"><div class="stock-head"><div>'
        + '<span class="stock-name">' + esc(w.name) + "</span>"
        + '<span class="stock-code">' + esc(w.code) + "</span></div>"
        + quoteHtml + "</div>" + posHtml
        + '<div class="stock-actions"><button data-edit="' + esc(w.code) + '">'
        + (w.cost != null && w.cost > 0 ? "编辑持仓" : "录入持仓") + "</button>"
        + '<button data-del="' + esc(w.code) + '">删除</button></div></div>';
    }).join("") || '<div class="card no-position">还没有自选股，点下方按钮添加（美股 NVDA / A股 600519）</div>';
  }

  /* ---------- ⑤ 经济日历（真实事件，已公布灰化） ---------- */
  function renderCalendar() {
    $("#calendar-list").innerHTML = data.calendar.map(function (day, idx) {
      const events = day.events.map(function (e) {
        const impact = e.impact === "High"
          ? '<span class="impact-high">高</span>' : '<span class="impact-med">中</span>';
        const nums = e.done ? "已公布/已过期" : "预期 " + esc(e.forecast) + " / 前值 " + esc(e.previous);
        return '<div class="cal-event' + (e.done ? " done" : "") + '">'
          + '<span class="cal-time">' + esc(e.time) + "</span>"
          + '<div class="cal-title">' + impact + ' <span class="region">' + esc(e.region) + "</span> "
          + esc(e.title) + '<div class="cal-nums">' + nums + "</div></div></div>";
      }).join("");
      return '<div class="cal-day' + (idx === 0 ? " today" : "") + '">'
        + '<div class="cal-day-title">' + esc(day.label) + " " + esc(day.date) + "</div>"
        + '<div class="card">' + events + "</div></div>";
    }).join("") || '<div class="card no-position">暂无本周事件数据，点右上角刷新采集</div>';
  }

  /* ---------- 个股弹窗（添加 / 编辑持仓 → 服务端） ---------- */
  let editingCode = null;
  function openStockModal(code) {
    editingCode = code || null;
    const w = code ? data.stocks.find(function (i) { return i.code === code; }) : null;
    $("#stock-modal-title").textContent = w ? "编辑持仓 · " + code : "添加股票";
    $("#f-code").value = w ? w.code : "";
    $("#f-code").disabled = !!w;
    $("#f-name").value = w ? w.name : "";
    $("#f-cost").value = w && w.cost != null ? w.cost : "";
    $("#f-shares").value = w && w.shares != null ? w.shares : "";
    $("#stock-modal").classList.add("open");
  }
  function closeStockModal() { $("#stock-modal").classList.remove("open"); }

  async function saveStock() {
    const code = $("#f-code").value.trim().toUpperCase();
    const name = $("#f-name").value.trim();
    const costRaw = $("#f-cost").value.trim();
    const sharesRaw = $("#f-shares").value.trim();
    if (!code) { toast("请填写股票代码"); return; }
    const cost = costRaw ? parseFloat(costRaw) : null;
    const shares = sharesRaw ? parseFloat(sharesRaw) : null;
    if (costRaw && !(cost > 0)) { toast("成本价需为正数"); return; }
    if (!editingCode && data.stocks.some(function (i) { return i.code === code; })) {
      toast(code + " 已在列表中，请直接编辑"); return;
    }
    try {
      await API.editList("stocks", "add", { code: code, name: name || code, cost: cost, shares: shares });
      closeStockModal();
      toast("已保存 " + code + "，正在采集行情…");
      refresh(false, true); // 新标的不受 30 分钟节流限制，立即采集
    } catch (e) { toast("保存失败：" + e.message); }
  }

  /* ---------- 清单管理弹窗（行情标的 / 基金） ---------- */
  let manageKind = null;
  function openManageModal(kind) {
    manageKind = kind;
    const isFund = kind === "fund";
    $("#m-title").textContent = isFund ? "添加监控基金（填代码即可）" : "添加" + CAT_NAME[state.category] + "标的";
    ["#m-name", "#m-extra-label", "#m-status-label"].forEach(function (sel) {
      $(sel).style.display = isFund ? "none" : "";
    });
    $("#m-code").value = "";
    $("#m-name").value = "";
    $("#m-extra").value = "";
    $("#manage-modal").classList.add("open");
  }
  function closeManageModal() { $("#manage-modal").classList.remove("open"); }

  async function saveManage() {
    const isFund = manageKind === "fund";
    const code = $("#m-code").value.trim().toUpperCase();
    if (!code) { toast("请填写代码"); return; }
    try {
      if (isFund) {
        await API.editList("funds", "add", { code: code });
      } else {
        await API.editList(state.category, "add", {
          symbol: code,
          name: $("#m-name").value.trim() || code,
          unit: $("#m-extra").value.trim()
        });
        state.symbolId = code;
      }
      closeManageModal();
      toast("已添加 " + code + "，正在采集数据…");
      refresh(false, true);
    } catch (e) { toast("添加失败：" + e.message); }
  }

  async function removeItem(section, item, label) {
    if (!window.confirm("删除 " + label + "？")) { return; }
    try {
      await API.editList(section, "remove", item);
      if (section === state.category && state.symbolId === item.symbol) { state.symbolId = null; }
      await reloadData();
      toast("已删除");
    } catch (e) { toast("删除失败：" + e.message); }
  }

  /* ---------- ⑥ 设置：存储信息 + 备份导入 ---------- */
  async function loadSystemInfo() {
    try {
      const d = await API.systemInfo();
      const rows = [
        ["数据库大小", d.dbSizeMB + " MB"],
        ["行情历史数据点", fmtVal(d.seriesRows) + " 行"],
        ["监控清单", "指数 " + d.indices + " · 商品 " + d.commodities + " · 外汇 " + d.forex + " · 基金 " + d.funds + " · 个股 " + d.stocks],
        ["最近采集", d.lastRun ? d.lastRun.replace("T", " ").slice(0, 16) : "未采集"]
      ];
      $("#system-info").innerHTML = rows.map(function (r) {
        return '<div class="info-row"><span>' + r[0] + "</span><span>" + esc(r[1]) + "</span></div>";
      }).join("") + '<div class="info-path">' + esc(d.dbPath) + "</div>";
    } catch (e) {
      $("#system-info").textContent = "加载失败：" + e.message;
    }
  }

  async function importBackup(file) {
    if (!file) { return; }
    if (!window.confirm("导入将覆盖当前的清单、持仓和数据库（覆盖前会自动留档）。确定导入 " + file.name + "？")) {
      $("#import-file").value = "";
      return;
    }
    $("#import-status").textContent = "正在导入…";
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/backup/import", { method: "POST", body: fd });
      const d = await API._json(res);
      $("#import-status").textContent = "导入成功，已恢复备份数据。原数据留档于 " + d.preImportBackup;
      toast("备份导入成功");
      await reloadData();
      await loadSystemInfo();
    } catch (e) {
      $("#import-status").textContent = "导入失败：" + e.message;
    } finally {
      $("#import-file").value = "";
    }
  }

  /* ---------- 真实刷新：后台采集 → 轮询完成 → 重新加载 ---------- */
  let refreshing = false;
  let refreshQueued = false; // 采集进行中又添加了新标的：结束后补一次强制刷新
  async function waitRefreshDone() {
    for (let i = 0; i < 100; i++) { // 最长约 5 分钟
      await new Promise(function (r) { setTimeout(r, 3000); });
      const s = await API.refreshStatus();
      if (!s.running) {
        if (s.last_error) { throw new Error(s.last_error); }
        return;
      }
    }
  }
  async function refresh(auto, force) {
    if (refreshing) {
      if (force) { refreshQueued = true; }
      return;
    }
    refreshing = true;
    $("#btn-refresh").classList.add("spin");
    try {
      const r = await API.refresh(force);
      if (r.status === "static") {
        if (!auto) { toast("静态版每天定时自动更新，无需手动刷新"); }
        return;
      }
      if (r.status === "skipped") {
        if (!auto) { toast("30 分钟内已更新过，使用现有数据"); }
      } else {
        if (!auto) { toast("正在后台采集数据…"); }
        await waitRefreshDone();
        await reloadData();
        toast("数据已更新 " + (data.updatedAt || ""));
      }
    } catch (e) {
      toast("刷新异常：" + e.message);
    } finally {
      refreshing = false;
      $("#btn-refresh").classList.remove("spin");
      if (refreshQueued) {
        refreshQueued = false;
        refresh(false, true);
      }
    }
  }

  /* ---------- 事件绑定 ---------- */
  function bindEvents() {
    document.addEventListener("click", function (ev) {
      const t = ev.target.closest("[data-tab], [data-cat], [data-range], .sym-row, #btn-refresh");
      if (!t) { return; }
      if (t.id === "btn-refresh") { refresh(false); return; }
      if (t.dataset.range) {
        state.range = +t.dataset.range;
        $$("#range-bar button").forEach(function (b) { b.classList.toggle("active", b === t); });
        renderChart();
        return;
      }
      if (t.classList.contains("sym-row")) {
        state.symbolId = t.dataset.id;
        renderMarket();
        return;
      }
      if (t.dataset.cat && !t.dataset.tab) {
        state.category = t.dataset.cat;
        state.symbolId = null;
        $$("#market-cats button").forEach(function (b) { b.classList.toggle("active", b === t); });
        renderMarket();
        return;
      }
      if (t.dataset.tab) {
        if (t.dataset.cat) {
          state.category = t.dataset.cat;
          state.symbolId = t.dataset.id || null;
          $$("#market-cats button").forEach(function (b) {
            b.classList.toggle("active", b.dataset.cat === state.category);
          });
          renderMarket();
        }
        switchTab(t.dataset.tab);
      }
    });

    // 行情标的管理
    $("#sym-list").addEventListener("click", function (ev) {
      const t = ev.target.closest("#btn-manage-symbols, #btn-add-symbol, [data-del-sym]");
      if (!t) { return; }
      ev.stopPropagation();
      if (t.id === "btn-manage-symbols") { manageMarket = !manageMarket; renderSymList(); return; }
      if (t.id === "btn-add-symbol") { openManageModal("symbol"); return; }
      removeItem(state.category, { symbol: t.dataset.delSym }, "标的 " + t.dataset.delSym);
    });

    // 基金管理
    $("#funds-all").addEventListener("click", function (ev) {
      const t = ev.target.closest("#btn-manage-funds, #btn-add-fund, [data-del-fund]");
      if (!t) { return; }
      ev.stopPropagation();
      if (t.id === "btn-manage-funds") { manageFunds = !manageFunds; renderFunds(); return; }
      if (t.id === "btn-add-fund") { openManageModal("fund"); return; }
      removeItem("funds", { code: t.dataset.delFund }, "基金 " + t.dataset.delFund);
    });

    // 个股
    $("#btn-add-stock").addEventListener("click", function () { openStockModal(null); });
    $("#f-save").addEventListener("click", saveStock);
    $("#f-cancel").addEventListener("click", closeStockModal);
    $("#stock-modal").addEventListener("click", function (ev) {
      if (ev.target === this) { closeStockModal(); }
    });
    $("#stock-list").addEventListener("click", function (ev) {
      const t = ev.target.closest("[data-edit], [data-del]");
      if (!t) { return; }
      if (t.dataset.edit) { openStockModal(t.dataset.edit); return; }
      removeItem("stocks", { code: t.dataset.del }, t.dataset.del + " 及其持仓");
    });

    // 管理弹窗
    $("#m-save").addEventListener("click", saveManage);
    $("#m-cancel").addEventListener("click", closeManageModal);
    $("#manage-modal").addEventListener("click", function (ev) {
      if (ev.target === this) { closeManageModal(); }
    });

    window.addEventListener("resize", function () { if (chart) { chart.resize(); } });

    // 设置入口与备份导入
    $("#btn-settings").addEventListener("click", function () {
      switchTab("settings");
      loadSystemInfo();
      $("#import-status").textContent = "";
    });
    $("#btn-import").addEventListener("click", function () { $("#import-file").click(); });
    $("#import-file").addEventListener("change", function () {
      importBackup(this.files[0]);
    });
  }

  /* ---------- 启动：先渲染已有数据 → 自动后台更新（30 分钟节流） ---------- */
  (async function boot() {
    bindEvents();
    try {
      await reloadData();
    } catch (e) {
      toast("数据加载失败：" + e.message);
    }
    refresh(true);
  })();
})();




