(function () {
  var TOKEN_KEY = "celllog.token";
  var REMEMBER_KEY = "celllog.rememberDevice";
  var NAME_KEY = "celllog.editorName";
  var VESSEL_PRESETS = ["T75", "T25", "皿", "孔板", "全部"];

  var state = {
    data: null,
    token: "",
    keyFile: null,
    keyStatus: "unconfigured",
    filter: "all",
    saving: false,
    editingEventId: null,
    editingPlanId: null,
    editingCultureId: null,
  };

  var todayLine = document.getElementById("today-line");
  var updatedLine = document.getElementById("updated-line");
  var todayCount = document.getElementById("today-count");
  var todayBody = document.getElementById("today-body");
  var stockBody = document.getElementById("stock-body");
  var historyBody = document.getElementById("history-body");
  var editLabel = document.getElementById("edit-toggle-label");
  var editorBar = document.getElementById("editor-bar");
  var nameInput = document.getElementById("editor-name");
  var addCultureButton = document.getElementById("add-culture");
  var toastNode = document.getElementById("toast");
  var unlockDialog = document.getElementById("unlock-dialog");
  var unlockForm = document.getElementById("unlock-form");
  var unlockPassword = document.getElementById("unlock-password");
  var unlockError = document.getElementById("unlock-error");
  var unlockSubmit = document.getElementById("unlock-submit");
  var rememberDevice = document.getElementById("remember-device");
  var unconfiguredDialog = document.getElementById("unconfigured-dialog");
  var unconfiguredText = document.getElementById("unconfigured-text");
  var eventDialog = document.getElementById("event-dialog");
  var planDialog = document.getElementById("plan-dialog");
  var cultureDialog = document.getElementById("culture-dialog");
  var confirmDialog = document.getElementById("confirm-dialog");
  var confirmText = document.getElementById("confirm-text");
  var confirmOk = document.getElementById("confirm-ok");
  var toastTimer = 0;
  var confirmResolver = null;

  function el(tag, options) {
    var node = document.createElement(tag);
    var opts = options || {};
    if (opts.className) node.className = opts.className;
    if (opts.text != null) node.textContent = opts.text;
    if (opts.hidden) node.hidden = true;
    var attrs = opts.attrs || {};
    Object.keys(attrs).forEach(function (key) {
      if (attrs[key] != null) node.setAttribute(key, String(attrs[key]));
    });
    (opts.children || []).forEach(function (child) {
      if (child) node.append(child);
    });
    return node;
  }

  function toast(text) {
    toastNode.hidden = false;
    toastNode.textContent = text;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toastNode.hidden = true;
      toastNode.textContent = "";
    }, 4200);
  }

  function setSaving(saving) {
    state.saving = saving;
    document.body.classList.toggle("is-saving", saving);
  }

  function editorName() {
    return nameInput.value.trim();
  }

  function requireName() {
    var name = editorName();
    if (name) return name;
    toast("请先填写署名");
    nameInput.focus();
    return "";
  }

  function renderClock() {
    var today = CellLog.shanghaiDate();
    todayLine.textContent = CellLog.formatZhDay(today) + " " + CellLog.shanghaiWeekday();
  }

  function setEditorChrome() {
    var on = Boolean(state.token);
    document.body.classList.toggle("is-editor", on);
    editorBar.hidden = !on;
    addCultureButton.hidden = !on;
    editLabel.textContent = on ? "退出编辑" : "编辑";
  }

  function storageGet(store, key) {
    try {
      return store.getItem(key);
    } catch (err) {
      return null;
    }
  }

  function storageSet(store, key, value) {
    try {
      if (value == null) store.removeItem(key);
      else store.setItem(key, value);
      return true;
    } catch (err) {
      return false;
    }
  }

  function rememberPreferred() {
    var stored = storageGet(localStorage, REMEMBER_KEY);
    if (stored === "0") return false;
    return true;
  }

  function readStoredToken() {
    return storageGet(sessionStorage, TOKEN_KEY) || storageGet(localStorage, TOKEN_KEY) || "";
  }

  function persistRemember(remember) {
    storageSet(localStorage, REMEMBER_KEY, remember ? "1" : "0");
  }

  function isAuthFailure(err) {
    return Boolean(err) && err.name === "ApiError" && Number(err.status) === 401;
  }

  function confirmAction(text, okLabel) {
    confirmText.textContent = text;
    confirmOk.textContent = okLabel || "确定";
    confirmDialog.showModal();
    return new Promise(function (resolve) {
      confirmResolver = resolve;
    });
  }

  function emptyNote(text) {
    return el("p", { className: "empty", text: text });
  }

  function group(title, nodes) {
    var wrap = el("div");
    wrap.append(el("h3", { text: title }));
    var stack = el("div", { className: "stack", children: nodes });
    wrap.append(stack);
    return wrap;
  }

  function planWhen(plan) {
    if (plan.dateEnd && plan.dateEnd !== plan.date) {
      return CellLog.formatZhShort(plan.date) + "–" + CellLog.formatZhShort(plan.dateEnd);
    }
    return CellLog.formatZhShort(plan.date);
  }

  function planCard(plan) {
    var today = state.data ? CellLog.derive(state.data).today : CellLog.shanghaiDate();
    var kind = CellLog.classifyPlan(plan, today);
    var card = el("article", {
      className: "plan" + (kind === "overdue" ? " overdue" : "") + (plan.done ? " done" : ""),
      attrs: { "data-type": plan.type || "其他" },
    });
    var badge = el("span", { className: "badge", text: plan.type || "其他" });
    var when = el("span", { className: "when", text: planWhen(plan) });
    card.append(el("div", { className: "plan-top", children: [badge, when] }));
    card.append(el("p", { className: "desc", text: plan.description || "" }));
    var meta = CellLog.cultureName(state.data, plan.cultureId);
    if (plan.vessel) meta += " · " + CellLog.vesselLabel(plan.vessel);
    if (plan.by) meta += " · " + plan.by;
    card.append(el("p", { className: "meta", text: meta }));
    var bits = CellLog.detailSummary(plan.details);
    if (bits.length) card.append(el("p", { className: "meta", text: bits.join(" · ") }));
    if (kind === "overdue") {
      var late = CellLog.daysBetween(CellLog.planEnd(plan), today);
      if (late > 0) card.append(el("p", { className: "late", text: "逾期 " + late + " 天" }));
    }
    if (state.token && !plan.done) {
      card.append(el("div", {
        className: "actions",
        children: [
          el("button", { className: "primary", text: "完成", attrs: { type: "button", "data-action": "done", "data-id": plan.id } }),
          el("button", { className: "ghost", text: "编辑", attrs: { type: "button", "data-action": "edit-plan", "data-id": plan.id } }),
        ],
      }));
    }
    if (state.token && plan.done) {
      card.append(el("div", {
        className: "actions",
        children: [
          el("button", { className: "ghost", text: "改回未完成", attrs: { type: "button", "data-action": "undo", "data-id": plan.id } }),
        ],
      }));
    }
    return card;
  }

  function suggestionBlock(view) {
    var wrap = el("div");
    wrap.append(el("h3", { text: "参考建议" }));
    wrap.append(el("p", {
      className: "disclaimer",
      text: "根据已记录的换液间隔（满 " + view.threshold + " 天）和汇合度（达到 " + CellLog.HIGH_CONFLUENCE + "% 且没有未完成的传代计划）推断。这不是已排的计划，也不会编造缺少的传代日期。",
    }));
    if (!view.suggestions.length) {
      wrap.append(emptyNote("暂无"));
      return wrap;
    }
    var stack = el("div", { className: "stack" });
    view.suggestions.forEach(function (item) {
      var card = el("article", { className: "suggestion" });
      card.append(el("span", { className: "badge", text: "参考建议" }));
      card.append(el("p", { text: item.text }));
      stack.append(card);
    });
    wrap.append(stack);
    return wrap;
  }

  function renderToday() {
    var view = CellLog.derive(state.data);
    todayBody.replaceChildren();
    var openCount = view.overdue.length + view.todayPlans.length;
    todayCount.textContent = openCount ? String(openCount) : "";
    if (view.overdue.length) todayBody.append(group("逾期", view.overdue.map(planCard)));
    todayBody.append(group("今天", view.todayPlans.length ? view.todayPlans.map(planCard) : [emptyNote("今天没有待办")]));
    todayBody.append(group("接下来", view.upcoming.length ? view.upcoming.map(planCard) : [emptyNote("近几天没有已排的计划")]));
    if (view.later.length) todayBody.append(group("更晚", view.later.map(planCard)));
    if (view.doneToday.length) todayBody.append(group("今日已完成", view.doneToday.map(planCard)));
    todayBody.append(suggestionBlock(view));
  }

  function vesselView(vessel) {
    var block = el("div", { className: "vessel" });
    var name = el("span", { className: "vessel-name", text: CellLog.vesselLabel(vessel.type) || "未命名" });
    var count = el("span", { className: "count-num", text: "×" + vessel.count });
    block.append(el("div", { className: "vessel-top", children: [name, count] }));
    var level = CellLog.confluenceNumber(vessel);
    if (level != null) {
      var band = level >= 90 ? "high" : level >= 70 ? "mid" : "low";
      var bar = el("div", { className: "bar", attrs: { "data-level": band } });
      var fill = document.createElement("span");
      fill.style.width = Math.max(0, Math.min(100, level)) + "%";
      bar.append(fill);
      block.append(bar);
    }
    var label = CellLog.confluenceText(vessel);
    if (label) block.append(el("p", { className: "meta", text: "汇合 " + label }));
    if (vessel.note) block.append(el("p", { className: "note", text: vessel.note }));
    if (vessel.updatedAt) block.append(el("p", { className: "meta", text: "更新于 " + CellLog.formatUpdated(vessel.updatedAt) }));
    return block;
  }

  function renderStock() {
    stockBody.replaceChildren();
    var cultures = state.data.cultures || [];
    if (!cultures.length) {
      stockBody.append(emptyNote("还没有细胞系"));
      return;
    }
    var stack = el("div", { className: "stack" });
    cultures.forEach(function (culture) {
      var card = el("article", { className: "culture" });
      card.append(el("h3", { className: "culture-name", text: culture.name || culture.id }));
      if (culture.note) card.append(el("p", { className: "note", text: culture.note }));
      (culture.vessels || []).forEach(function (vessel) {
        card.append(vesselView(vessel));
      });
      if (state.token) {
        card.append(el("button", {
          className: "ghost",
          text: "更新库存",
          attrs: { type: "button", "data-action": "edit-culture", "data-id": culture.id },
        }));
      }
      stack.append(card);
    });
    stockBody.append(stack);
  }

  function chip(label, id) {
    return el("button", {
      text: label,
      attrs: {
        type: "button",
        "data-action": "filter",
        "data-id": id,
        "aria-pressed": state.filter === id ? "true" : "false",
      },
    });
  }

  function renderHistory() {
    historyBody.replaceChildren();
    var cultures = state.data.cultures || [];
    var known = { all: true };
    cultures.forEach(function (culture) {
      known[culture.id] = true;
    });
    if (!known[state.filter]) state.filter = "all";
    var chips = el("div", { className: "chips", attrs: { role: "group", "aria-label": "按细胞系筛选" } });
    chips.append(chip("全部", "all"));
    cultures.forEach(function (culture) {
      chips.append(chip(culture.name || culture.id, culture.id));
    });
    historyBody.append(chips);
    var events = CellLog.sortedEvents(state.data.events).filter(function (event) {
      return state.filter === "all" || event.cultureId === state.filter;
    });
    if (!events.length) {
      historyBody.append(emptyNote(state.filter === "all" ? "还没有操作记录" : "这条细胞系还没有记录"));
      return;
    }
    var currentDay = "";
    events.forEach(function (event) {
      if (event.date !== currentDay) {
        currentDay = event.date;
        var label = CellLog.formatZhShort(event.date || "");
        if (event.date) label += " " + CellLog.shanghaiWeekday(new Date(event.date + "T12:00:00+08:00"));
        historyBody.append(el("h3", { className: "day-label", text: label || "未写日期" }));
      }
      var card = el("article", { className: "event", attrs: { "data-type": event.type || "其他" } });
      var title = event.type || "其他";
      if (event.time) title += " " + event.time;
      card.append(el("div", {
        className: "event-top",
        children: [
          el("span", { className: "badge", text: title }),
          el("span", { className: "meta", text: CellLog.cultureName(state.data, event.cultureId) + (event.vessel ? " · " + CellLog.vesselLabel(event.vessel) : "") }),
        ],
      }));
      card.append(el("p", { className: "desc", text: event.description || "" }));
      var bits = CellLog.detailSummary(event.details);
      if (event.by) bits.push(event.by);
      if (bits.length) card.append(el("p", { className: "meta", text: bits.join(" · ") }));
      if (state.token) {
        card.append(el("div", {
          className: "actions",
          children: [
            el("button", { className: "ghost", text: "编辑", attrs: { type: "button", "data-action": "edit-event", "data-id": event.id } }),
          ],
        }));
      }
      historyBody.append(card);
    });
  }

  function render() {
    if (!state.data) return;
    var stamp = CellLog.formatUpdated(state.data.updatedAt);
    updatedLine.textContent = stamp ? "数据更新于 " + stamp : "数据更新时间未知";
    setEditorChrome();
    renderDensity();
    renderToday();
    renderStock();
    renderHistory();
  }

  function renderDensity() {
    var section = document.getElementById("density");
    var root = document.getElementById("density-body");
    if (!section || !root) return;
    var cards = CellLog.cultureDensity(state.data);
    root.replaceChildren();
    if (!cards.length) {
      section.hidden = true;
      return;
    }
    section.hidden = false;
    cards.forEach(function (card) {
      root.append(densityCard(card));
    });
  }

  function vesselCount(cultureId, vessel) {
    var culture = ((state.data && state.data.cultures) || []).find(function (item) {
      return item && item.id === cultureId;
    });
    if (!culture || !vessel) return null;
    var found = (culture.vessels || []).find(function (item) {
      return item && CellLog.vesselLabel(item.type) === CellLog.vesselLabel(vessel);
    });
    if (!found || found.count == null || found.count === "") return null;
    var n = Number(found.count);
    return Number.isFinite(n) ? n : null;
  }

  function slashDay(iso) {
    var parts = String(iso || "").split("-");
    if (parts.length !== 3) return "";
    return Number(parts[1]) + "/" + Number(parts[2]);
  }

  function cloneBlock(rows) {
    rows = rows.slice().sort(function (a, b) {
      return (a.cellsPerWell == null ? Infinity : a.cellsPerWell) - (b.cellsPerWell == null ? Infinity : b.cellsPerWell);
    });
    var block = el("div", { className: "density-row" });
    var total = rows.reduce(function (sum, row) {
      return sum + (Number(row.count) || 0);
    }, 0);
    var label = el("p", { className: "density-vessel", text: "孔板" });
    if (total) label.append(el("span", { className: "density-count", text: "×" + total }));
    if (rows[0] && rows[0].dayNumber > 0) label.append(el("span", { className: "density-count", text: "接种第" + rows[0].dayNumber + "天" }));
    block.append(label);
    rows.forEach(function (row) {
      var line = el("p", { className: "density-today" });
      var name = row.cellsPerWell != null ? String(row.cellsPerWell) : "孔板";
      line.append(document.createTextNode(name + "："));
      var text;
      if (row.status === "today") text = "今天结束染色";
      else if (row.status === "overdue") text = slashDay(row.endDate) + " 已到期";
      else text = "预计 " + slashDay(row.endDate) + " 染色";
      line.append(el("span", { className: row.full ? "density-full" : "", text: text }));
      block.append(line);
      if (row.pastLabel) {
        var past = el("p", { className: "density-past" });
        past.append(document.createTextNode("过往记录：" + row.pastLabel));
        if (row.pastDateText) {
          past.append(document.createTextNode(" "));
          past.append(el("small", { text: row.pastDateText }));
        }
        block.append(past);
      }
    });
    return block;
  }

  function densityCard(card) {
    var article = el("article", { className: "density-card", attrs: { "data-culture": card.id } });
    article.append(el("h3", { text: card.name }));
    article.append(el("p", { className: "density-kicker", text: "细胞密度：" }));
    var many = card.rows.length > 1;
    var cloneRows = card.rows.filter(function (row) {
      return row.kind === "clone";
    });
    var cloneGroups = {};
    cloneRows.forEach(function (row) {
      var key = row.cultureId + "|" + (row.seedDate || "");
      (cloneGroups[key] = cloneGroups[key] || []).push(row);
    });
    var cloneDone = {};
    card.rows.forEach(function (row) {
      if (row.kind === "clone") {
        var key = row.cultureId + "|" + (row.seedDate || "");
        if (cloneDone[key]) return;
        cloneDone[key] = true;
        article.append(cloneBlock(cloneGroups[key]));
        return;
      }
      var block = el("div", { className: "density-row" });
      var count = row.kind === "clone" && row.count != null ? row.count : vesselCount(card.id, row.vessel);
      if ((many || row.kind === "clone" || count != null) && row.vessel) {
        var label = el("p", { className: "density-vessel", text: row.vessel });
        if (count != null) label.append(el("span", { className: "density-count", text: "×" + count }));
        block.append(label);
      }
      var today = el("p", { className: "density-today" });
      today.append(document.createTextNode("今日预计："));
      today.append(el("span", { className: row.full ? "density-full" : "", text: row.todayText }));
      block.append(today);
      var past = el("p", { className: "density-past" });
      past.append(document.createTextNode("过往记录：" + (row.pastLabel || "暂无")));
      if (row.pastDateText) {
        past.append(document.createTextNode(" "));
        past.append(el("small", { text: row.pastDateText }));
      }
      if (row.mediaText) {
        past.append(document.createTextNode(" · " + row.mediaText));
      }
      block.append(past);
      article.append(block);
    });
    return article;
  }

  function findById(list, id) {
    return (list || []).find(function (item) {
      return item && item.id === id;
    });
  }

  function fillTypeSelect(select, selected) {
    select.replaceChildren();
    select.append(el("option", { text: "请选择", attrs: { value: "" } }));
    CellLog.TYPES.forEach(function (type) {
      var option = el("option", { text: type, attrs: { value: type } });
      if (type === selected) option.selected = true;
      select.append(option);
    });
    if (!selected) select.value = "";
  }

  function fillCultureSelect(select, selected) {
    select.replaceChildren();
    select.append(el("option", { text: "请选择", attrs: { value: "" } }));
    (state.data.cultures || []).forEach(function (culture) {
      var option = el("option", { text: culture.name || culture.id, attrs: { value: culture.id } });
      if (culture.id === selected) option.selected = true;
      select.append(option);
    });
    if (!selected) select.value = "";
  }

  function fillVesselChips(container, input, cultureId) {
    container.replaceChildren();
    var seen = {};
    var types = VESSEL_PRESETS.slice();
    var culture = findById(state.data.cultures, cultureId);
    (culture && culture.vessels || []).forEach(function (vessel) {
      if (vessel.type && types.indexOf(vessel.type) === -1) types.push(vessel.type);
    });
      types.forEach(function (type) {
      if (seen[type]) return;
      seen[type] = true;
      var button = el("button", {
        text: type,
        attrs: { type: "button", "aria-pressed": input.value === type ? "true" : "false" },
      });
      button.addEventListener("click", function () {
        input.value = type;
        fillVesselChips(container, input, cultureId);
        if (container.id === "event-vessel-chips") syncEventExtras();
      });
      container.append(button);
    });
  }

  function syncEventExtras() {
    var type = document.getElementById("event-type").value;
    var vessel = document.getElementById("event-vessel").value.trim();
    var clone = type === "接种平板克隆";
    document.getElementById("event-confluence-field").hidden = type !== "观察";
    document.getElementById("event-colony-field").hidden = !(type === "观察" && (vessel === "孔板" || vessel === "全部"));
    document.getElementById("event-clone-fields").hidden = !clone;
    document.getElementById("event-description").required = !clone;
    document.getElementById("event-end-batch-field").hidden = !(type === "处理" || type === "其他");
    if (!clone) return;
    var vesselInput = document.getElementById("event-vessel");
    var duration = document.getElementById("event-duration");
    if (!duration.value) duration.value = "14";
    if (vesselInput.value.trim() === "孔板") return;
    vesselInput.value = "孔板";
    fillVesselChips(
      document.getElementById("event-vessel-chips"),
      vesselInput,
      document.getElementById("event-culture").value
    );
  }

  function readDetails(prefix, previous) {
    var details = Object.assign({}, previous || {});
    function take(key, id, numeric) {
      var node = document.getElementById(prefix + "-" + id);
      var raw = node.value.trim();
      if (!raw) {
        delete details[key];
        return true;
      }
      if (numeric) {
        var number = Number(raw);
        if (!Number.isInteger(number) || number < 0) return false;
        details[key] = number;
        return true;
      }
      details[key] = raw;
      return true;
    }
    if (!take("splitRatio", "split", false)) return null;
    if (!take("fromCount", "from", true)) return null;
    if (!take("toCount", "to", true)) return null;
    if (!take("reagent", "reagent", false)) return null;
    if (!take("concentration", "concentration", false)) return null;
    return details;
  }

  function writeDetails(prefix, details) {
    var data = details || {};
    document.getElementById(prefix + "-split").value = data.splitRatio || "";
    document.getElementById(prefix + "-from").value = data.fromCount == null ? "" : data.fromCount;
    document.getElementById(prefix + "-to").value = data.toCount == null ? "" : data.toCount;
    document.getElementById(prefix + "-reagent").value = data.reagent || "";
    document.getElementById(prefix + "-concentration").value = data.concentration || "";
  }

  function openEvent(id) {
    var existing = id ? findById(state.data.events, id) : null;
    state.editingEventId = existing ? existing.id : null;
    document.getElementById("event-title").textContent = existing ? "编辑记录" : "添加记录";
    document.getElementById("event-delete").hidden = !existing;
    fillTypeSelect(document.getElementById("event-type"), existing && existing.type);
    fillCultureSelect(document.getElementById("event-culture"), existing && existing.cultureId);
    document.getElementById("event-vessel").value = existing && existing.vessel ? existing.vessel : "";
    document.getElementById("event-date").value = existing && existing.date ? existing.date : CellLog.shanghaiDate();
    document.getElementById("event-time").value = existing && existing.time ? existing.time : "";
    document.getElementById("event-description").value = existing && existing.description ? existing.description : "";
    var eventDetails = (existing && existing.details) || {};
    writeDetails("event", eventDetails);
    document.getElementById("event-confluence").value = CellLog.confluenceFieldText(eventDetails);
    document.getElementById("event-plate-count").value = eventDetails.plateCount == null ? "" : eventDetails.plateCount;
    document.getElementById("event-cells-per-well").value = eventDetails.cellsPerWell == null ? "" : eventDetails.cellsPerWell;
    document.getElementById("event-treatment").value = eventDetails.treatment || "";
    document.getElementById("event-duration").value = eventDetails.durationDays == null ? "14" : eventDetails.durationDays;
    document.getElementById("event-colony").value = eventDetails.colonyRecord || "";
    document.getElementById("event-end-batch").checked = eventDetails.ended === true;
    fillVesselChips(document.getElementById("event-vessel-chips"), document.getElementById("event-vessel"), document.getElementById("event-culture").value);
    syncEventExtras();
    eventDialog.showModal();
  }

  function openPlan(id) {
    var existing = id ? findById(state.data.plans, id) : null;
    state.editingPlanId = existing ? existing.id : null;
    document.getElementById("plan-title").textContent = existing ? "编辑计划" : "添加计划";
    document.getElementById("plan-delete").hidden = !existing;
    fillTypeSelect(document.getElementById("plan-type"), existing && existing.type);
    fillCultureSelect(document.getElementById("plan-culture"), existing && existing.cultureId);
    document.getElementById("plan-vessel").value = existing && existing.vessel ? existing.vessel : "";
    document.getElementById("plan-date").value = existing && existing.date ? existing.date : CellLog.shanghaiDate();
    document.getElementById("plan-end").value = existing && existing.dateEnd ? existing.dateEnd : "";
    document.getElementById("plan-description").value = existing && existing.description ? existing.description : "";
    document.getElementById("plan-done").checked = Boolean(existing && existing.done);
    writeDetails("plan", existing && existing.details);
    fillVesselChips(document.getElementById("plan-vessel-chips"), document.getElementById("plan-vessel"), document.getElementById("plan-culture").value);
    planDialog.showModal();
  }

  function vesselRow(vessel) {
    var row = el("div", { className: "vessel-row" });
    var typeInput = document.createElement("input");
    typeInput.className = "v-type";
    typeInput.type = "text";
    typeInput.maxLength = 20;
    typeInput.required = true;
    typeInput.value = vessel && vessel.type ? vessel.type : "";
    var countInput = document.createElement("input");
    countInput.className = "v-count";
    countInput.type = "number";
    countInput.min = "0";
    countInput.step = "1";
    countInput.inputMode = "numeric";
    countInput.required = true;
    countInput.value = vessel && vessel.count != null ? vessel.count : "";
    var confInput = document.createElement("input");
    confInput.className = "v-conf";
    confInput.type = "text";
    confInput.maxLength = 40;
    confInput.placeholder = "80–90 或 90+";
    confInput.value = vessel ? CellLog.confluenceText(vessel).replace(/%$/, "").replace(/%\+$/, "+") : "";
    if (vessel && vessel.confluenceLabel) confInput.value = vessel.confluenceLabel.replace(/%$/, "").replace(/%\+$/, "+");
    var noteInput = document.createElement("input");
    noteInput.className = "v-note";
    noteInput.type = "text";
    noteInput.maxLength = 200;
    noteInput.value = vessel && vessel.note ? vessel.note : "";
    var chips = el("div", { className: "chips" });
    ["T75", "T25", "皿", "孔板"].forEach(function (type) {
      var button = el("button", { text: type, attrs: { type: "button" } });
      button.addEventListener("click", function () {
        typeInput.value = type;
      });
      chips.append(button);
    });
    var remove = el("button", { className: "text-button", text: "移除", attrs: { type: "button" } });
    remove.addEventListener("click", function () {
      row.remove();
    });
    row.append(el("label", { text: "器皿", children: [typeInput] }));
    row.append(chips);
    row.append(el("div", {
      className: "pair",
      children: [
        el("label", { text: "数量", children: [countInput] }),
        el("label", { text: "汇合", children: [confInput] }),
      ],
    }));
    row.append(el("label", { text: "状态", children: [noteInput] }));
    row.append(remove);
    return row;
  }

  function openCulture(id) {
    var existing = id ? findById(state.data.cultures, id) : null;
    state.editingCultureId = existing ? existing.id : null;
    document.getElementById("culture-title").textContent = existing ? "更新库存" : "新细胞系";
    var nameField = document.getElementById("culture-name-field");
    var nameNode = document.getElementById("culture-name");
    nameField.hidden = Boolean(existing);
    nameNode.required = !existing;
    nameNode.value = existing ? existing.name : "";
    document.getElementById("culture-note").value = existing && existing.note ? existing.note : "";
    var rows = document.getElementById("vessel-rows");
    rows.replaceChildren();
    var vessels = existing && existing.vessels && existing.vessels.length ? existing.vessels : [{ type: "皿", count: 0 }];
    vessels.forEach(function (vessel) {
      rows.append(vesselRow(vessel));
    });
    cultureDialog.showModal();
  }

  function readVesselRows() {
    var rows = Array.prototype.slice.call(document.querySelectorAll("#vessel-rows .vessel-row"));
    var vessels = [];
    for (var i = 0; i < rows.length; i += 1) {
      var type = rows[i].querySelector(".v-type").value.trim();
      var countRaw = rows[i].querySelector(".v-count").value.trim();
      var conf = rows[i].querySelector(".v-conf").value.trim();
      var note = rows[i].querySelector(".v-note").value.trim();
      if (!type && !countRaw && !conf && !note) continue;
      if (!type) return { error: "请填写器皿类型" };
      if (!/^\d+$/.test(countRaw)) return { error: "数量要是非负整数" };
      vessels.push({
        type: type,
        count: Number(countRaw),
        confluenceLabel: conf,
        note: note,
        updatedAt: CellLog.shanghaiISO(),
      });
    }
    if (!vessels.length) return { error: "请至少留下一种器皿" };
    return { vessels: vessels };
  }

  async function save(op, message) {
    if (!state.token || state.saving) return false;
    var repo = CellLog.parseRepository(state.data && state.data.repository);
    if (!repo) {
      toast("log.json 里缺少 repository，无法提交");
      return false;
    }
    setSaving(true);
    try {
      var result = await CellGitHub.commitLog({
        token: state.token,
        owner: repo.owner,
        repo: repo.repo,
        message: message,
        mutate: function (data) {
          return CellLog.applyOp(data, op);
        },
      });
      state.data = result.data;
      render();
      toast(result.attempts > 1 ? "已保存，并合并了同时写入的内容" : "已保存");
      return true;
    } catch (err) {
      if (isAuthFailure(err)) {
        clearToken();
        toast(err.message);
      } else if (err && err.name === "TypeError") {
        toast("网络不通，或浏览器访问不了 api.github.com");
      } else {
        toast((err && err.message) || "保存失败");
      }
      return false;
    } finally {
      setSaving(false);
    }
  }

  function commitMessage(title, name) {
    var line = CellLog.oneLine(title);
    var who = CellLog.oneLine(name);
    return who ? line + "\n\n署名：" + who : line;
  }

  async function onEventSubmit(event) {
    event.preventDefault();
    var name = requireName();
    if (!name) return;
    var existing = state.editingEventId ? findById(state.data.events, state.editingEventId) : null;
    var details = readDetails("event", existing && existing.details);
    if (!details) {
      toast("从、到要是非负整数");
      return;
    }
    var type = document.getElementById("event-type").value;
    var observe = type === "观察";
    details = CellLog.applyObservedConfluence(details, observe ? document.getElementById("event-confluence").value : "");
    if (observe && !document.getElementById("event-colony-field").hidden) {
      var colony = document.getElementById("event-colony").value.trim();
      if (colony) details.colonyRecord = colony;
      else delete details.colonyRecord;
    } else {
      delete details.colonyRecord;
    }
    delete details.ended;
    if ((type === "处理" || type === "其他") && document.getElementById("event-end-batch").checked) {
      details.ended = true;
      if (!details.batchId && state.data) {
        var active = CellLog.activeCloneBatches(state.data).filter(function (batch) {
          return batch.cultureId === document.getElementById("event-culture").value;
        });
        if (active.length) details.batchId = active[active.length - 1].id;
      }
      if (!document.getElementById("event-vessel").value.trim()) document.getElementById("event-vessel").value = "孔板";
    }
    if (type === "接种平板克隆") {
      var plates = Number(document.getElementById("event-plate-count").value);
      if (!Number.isInteger(plates) || plates < 1) {
        toast("孔板数量要是正整数");
        return;
      }
      var duration = Number(document.getElementById("event-duration").value || "14");
      if (!Number.isInteger(duration) || duration < 1) {
        toast("预计天数要是正整数");
        return;
      }
      var cellsRaw = document.getElementById("event-cells-per-well").value.trim();
      if (cellsRaw && (!/^\d+$/.test(cellsRaw))) {
        toast("每孔细胞数要是非负整数");
        return;
      }
      var treatment = document.getElementById("event-treatment").value.trim();
      details.plateCount = plates;
      details.durationDays = duration;
      if (cellsRaw) details.cellsPerWell = Number(cellsRaw);
      else delete details.cellsPerWell;
      if (treatment) details.treatment = treatment;
      else delete details.treatment;
      details.batchId = (existing && existing.details && existing.details.batchId) || (existing && existing.id) || "";
      document.getElementById("event-vessel").value = "孔板";
    } else {
      delete details.plateCount;
      delete details.cellsPerWell;
      delete details.treatment;
      delete details.durationDays;
    }
    var description = document.getElementById("event-description").value.trim();
    var recordId = existing ? existing.id : CellLog.makeId("evt");
    if (type === "接种平板克隆" && !details.batchId) details.batchId = recordId;
    if (type === "接种平板克隆" && !description) {
      description = "接种 " + details.plateCount + " 块孔板";
      if (details.cellsPerWell != null) description += "，每孔 " + details.cellsPerWell + " 个细胞";
      if (details.treatment) description += "，" + details.treatment;
      description += "，预计 " + details.durationDays + " 天";
    }
    var record = Object.assign({}, existing || {}, {
      id: recordId,
      date: document.getElementById("event-date").value,
      time: document.getElementById("event-time").value,
      cultureId: document.getElementById("event-culture").value,
      type: type,
      vessel: document.getElementById("event-vessel").value.trim(),
      description: description,
      details: details,
      by: existing && existing.by ? existing.by : name,
    });
    var culture = CellLog.cultureName(state.data, record.cultureId);
    var title = (existing ? "编辑记录：" : "记录：") + record.date + " " + record.type + " " + culture + " " + record.vessel;
    var ok = await save({ type: existing ? "update-event" : "add-event", event: record }, commitMessage(title, name));
    if (ok) eventDialog.close();
  }

  async function onPlanSubmit(event) {
    event.preventDefault();
    var name = requireName();
    if (!name) return;
    var date = document.getElementById("plan-date").value;
    var dateEnd = document.getElementById("plan-end").value;
    if (dateEnd && dateEnd < date) {
      toast("结束日期不能早于开始日期");
      return;
    }
    var existing = state.editingPlanId ? findById(state.data.plans, state.editingPlanId) : null;
    var details = readDetails("plan", existing && existing.details);
    if (!details) {
      toast("从、到要是非负整数");
      return;
    }
    var done = document.getElementById("plan-done").checked;
    var record = Object.assign({}, existing || {}, {
      id: existing ? existing.id : CellLog.makeId("plan"),
      date: date,
      dateEnd: dateEnd || null,
      cultureId: document.getElementById("plan-culture").value,
      type: document.getElementById("plan-type").value,
      vessel: document.getElementById("plan-vessel").value.trim(),
      description: document.getElementById("plan-description").value.trim(),
      details: details,
      done: done,
      doneAt: done ? (existing && existing.done && existing.doneAt ? existing.doneAt : CellLog.shanghaiISO()) : null,
      doneBy: done ? (existing && existing.done && existing.doneBy ? existing.doneBy : name) : null,
      by: existing && existing.by ? existing.by : name,
    });
    var culture = CellLog.cultureName(state.data, record.cultureId);
    var title = (existing ? "编辑计划：" : "计划：") + record.date + " " + record.type + " " + culture + " " + record.vessel;
    var ok = await save({ type: existing ? "update-plan" : "add-plan", plan: record }, commitMessage(title, name));
    if (ok) planDialog.close();
  }

  async function onCultureSubmit(event) {
    event.preventDefault();
    var name = requireName();
    if (!name) return;
    var parsed = readVesselRows();
    if (parsed.error) {
      toast(parsed.error);
      return;
    }
    var existing = state.editingCultureId ? findById(state.data.cultures, state.editingCultureId) : null;
    var cultureName = existing ? existing.name : document.getElementById("culture-name").value.trim();
    if (!cultureName) {
      toast("请填写细胞系名称");
      return;
    }
    var culture = Object.assign({}, existing || {}, {
      id: existing ? existing.id : CellLog.cultureIdFromName(cultureName, state.data.cultures),
      name: cultureName,
      note: document.getElementById("culture-note").value.trim(),
      updatedAt: CellLog.shanghaiISO(),
      by: name,
      vessels: parsed.vessels,
    });
    var title = (existing ? "更新库存：" : "新增细胞系：") + culture.name;
    var ok = await save(
      { type: existing ? "update-culture" : "add-culture", culture: culture },
      commitMessage(title, name)
    );
    if (ok) cultureDialog.close();
  }

  async function markDone(id, done) {
    var plan = findById(state.data.plans, id);
    if (!plan) return;
    var name = requireName();
    if (!name) return;
    var text = done ? "把「" + (plan.description || "这条计划") + "」标为已完成？" : "把「" + (plan.description || "这条计划") + "」改回未完成？";
    var yes = await confirmAction(text, done ? "完成" : "改回");
    if (!yes) return;
    var title = (done ? "完成计划：" : "撤销完成：") + (plan.description || plan.id);
    await save({
      type: "set-plan-done",
      id: id,
      done: done,
      doneAt: done ? CellLog.shanghaiISO() : null,
      doneBy: done ? name : null,
    }, commitMessage(title, name));
  }

  async function deleteEntry(kind, id) {
    var list = kind === "event" ? state.data.events : state.data.plans;
    var item = findById(list, id);
    if (!item) return;
    var name = requireName();
    if (!name) return;
    var yes = await confirmAction("删除这条" + (kind === "event" ? "记录" : "计划") + "？删除会提交到仓库。", "删除");
    if (!yes) return;
    var title = (kind === "event" ? "删除记录：" : "删除计划：") + (item.description || id);
    var ok = await save(
      kind === "event" ? { type: "delete-event", id: id } : { type: "delete-plan", id: id },
      commitMessage(title, name)
    );
    if (ok) {
      if (kind === "event") eventDialog.close();
      else planDialog.close();
    }
  }

  function clearToken() {
    state.token = "";
    storageSet(sessionStorage, TOKEN_KEY, null);
    storageSet(localStorage, TOKEN_KEY, null);
    setEditorChrome();
    if (state.data) render();
  }

  function lock() {
    clearToken();
    toast("已退出编辑");
  }

  function showLockedMessage() {
    if (state.keyStatus === "invalid") unconfiguredText.textContent = "密钥文件无效";
    else unconfiguredText.textContent = "编辑未配置";
    unconfiguredDialog.showModal();
  }

  async function onUnlock(event) {
    event.preventDefault();
    if (state.keyStatus !== "ready") {
      unlockDialog.close();
      showLockedMessage();
      return;
    }
    unlockError.hidden = true;
    unlockSubmit.disabled = true;
    unlockSubmit.textContent = "正在核对…";
    var password = unlockPassword.value;
    var remember = rememberDevice.checked;
    await new Promise(function (resolve) {
      window.setTimeout(resolve, 40);
    });
    try {
      var token = (await CellCrypto.decryptSecret(state.keyFile, password)).trim();
      if (!token) throw new Error("密钥文件无效");
      state.token = token;
      unlockPassword.value = "";
      unlockDialog.close();
      storageSet(sessionStorage, TOKEN_KEY, token);
      var kept = storageSet(localStorage, REMEMBER_KEY, remember ? "1" : "0");
      if (remember) kept = storageSet(localStorage, TOKEN_KEY, token) && kept;
      else storageSet(localStorage, TOKEN_KEY, null);
      rememberDevice.checked = remember;
      setEditorChrome();
      render();
      if (!kept && remember) toast("这台浏览器没能记住设备，关闭页面后需要再输入一次。");
      if (!editorName()) nameInput.focus();
      await refreshFromApi();
    } catch (err) {
      unlockError.hidden = false;
      unlockError.textContent = err && err.code === "BAD_PASSWORD" ? "密码不正确" : ((err && err.message) || "密码不正确");
    } finally {
      unlockSubmit.disabled = false;
      unlockSubmit.textContent = "进入";
    }
  }

  async function refreshFromApi() {
    var repo = CellLog.parseRepository(state.data && state.data.repository);
    if (!state.token || !repo) return;
    try {
      var remote = await CellGitHub.readLog({
        token: state.token,
        owner: repo.owner,
        repo: repo.repo,
      });
      state.data = remote.data;
      render();
    } catch (err) {
      if (isAuthFailure(err)) {
        clearToken();
        toast("令牌无效或已过期。请用新令牌重新生成 data/editor.enc.json。");
        return;
      }
      toast("已解锁。GitHub 上的最新内容暂时没读到，先显示站点上的副本。");
    }
  }

  async function load() {
    renderClock();
    nameInput.value = storageGet(localStorage, NAME_KEY) || "";
    rememberDevice.checked = rememberPreferred();
    state.token = readStoredToken();
    setEditorChrome();
    var stamp = Date.now();
    var logResponse;
    var keyResponse;
    try {
      var pair = await Promise.all([
        fetch("data/log.json?t=" + stamp, { cache: "no-store" }),
        fetch("data/editor.enc.json?t=" + stamp, { cache: "no-store" }),
      ]);
      logResponse = pair[0];
      keyResponse = pair[1];
    } catch (err) {
      updatedLine.textContent = "读不到记录";
      todayBody.append(emptyNote("读不到 data/log.json"));
      return;
    }
    if (!logResponse.ok) {
      updatedLine.textContent = "读不到记录";
      todayBody.append(emptyNote("读不到 data/log.json"));
      return;
    }
    state.data = await logResponse.json();
    if (keyResponse && keyResponse.ok) {
      try {
        state.keyFile = await keyResponse.json();
        state.keyStatus = CellCrypto.inspectKey(state.keyFile);
      } catch (err) {
        state.keyStatus = "invalid";
      }
    } else {
      state.keyStatus = "unconfigured";
    }
    render();
    if (state.token) await refreshFromApi();
  }

  document.getElementById("edit-toggle").addEventListener("click", function () {
    if (state.token && document.body.classList.contains("is-editor")) {
      lock();
      return;
    }
    if (state.token) {
      setEditorChrome();
      if (state.data) render();
      return;
    }
    if (state.keyStatus === "ready") {
      unlockError.hidden = true;
      unlockError.textContent = "";
      unlockPassword.value = "";
      rememberDevice.checked = rememberPreferred();
      unlockDialog.showModal();
      unlockPassword.focus();
      return;
    }
    showLockedMessage();
  });

  unlockForm.addEventListener("submit", onUnlock);
  document.getElementById("unlock-cancel").addEventListener("click", function () {
    unlockPassword.value = "";
    unlockDialog.close();
  });
  document.getElementById("unconfigured-close").addEventListener("click", function () {
    unconfiguredDialog.close();
  });
  document.getElementById("add-event").addEventListener("click", function () {
    openEvent(null);
  });
  document.getElementById("add-plan").addEventListener("click", function () {
    openPlan(null);
  });
  addCultureButton.addEventListener("click", function () {
    openCulture(null);
  });
  document.getElementById("event-form").addEventListener("submit", onEventSubmit);
  document.getElementById("plan-form").addEventListener("submit", onPlanSubmit);
  document.getElementById("culture-form").addEventListener("submit", onCultureSubmit);
  document.getElementById("event-cancel").addEventListener("click", function () {
    eventDialog.close();
  });
  document.getElementById("plan-cancel").addEventListener("click", function () {
    planDialog.close();
  });
  document.getElementById("culture-cancel").addEventListener("click", function () {
    cultureDialog.close();
  });
  document.getElementById("event-delete").addEventListener("click", function () {
    if (state.editingEventId) deleteEntry("event", state.editingEventId);
  });
  document.getElementById("plan-delete").addEventListener("click", function () {
    if (state.editingPlanId) deleteEntry("plan", state.editingPlanId);
  });
  document.getElementById("add-vessel").addEventListener("click", function () {
    document.getElementById("vessel-rows").append(vesselRow({ type: "皿", count: 0 }));
  });
  document.getElementById("event-culture").addEventListener("change", function () {
    fillVesselChips(document.getElementById("event-vessel-chips"), document.getElementById("event-vessel"), document.getElementById("event-culture").value);
  });
  document.getElementById("plan-culture").addEventListener("change", function () {
    fillVesselChips(document.getElementById("plan-vessel-chips"), document.getElementById("plan-vessel"), document.getElementById("plan-culture").value);
  });
  nameInput.addEventListener("change", function () {
    storageSet(localStorage, NAME_KEY, nameInput.value.trim());
  });
  document.getElementById("event-type").addEventListener("change", syncEventExtras);
  document.getElementById("event-vessel").addEventListener("input", syncEventExtras);
  rememberDevice.addEventListener("change", function () {
    persistRemember(rememberDevice.checked);
  });
  document.getElementById("main").addEventListener("click", function (event) {
    var button = event.target.closest("button[data-action]");
    if (!button || state.saving) return;
    var action = button.getAttribute("data-action");
    var id = button.getAttribute("data-id");
    if (action === "filter") {
      state.filter = id;
      renderHistory();
      return;
    }
    if (!state.token) return;
    if (action === "done") markDone(id, true);
    else if (action === "undo") markDone(id, false);
    else if (action === "edit-plan") openPlan(id);
    else if (action === "edit-event") openEvent(id);
    else if (action === "edit-culture") openCulture(id);
  });
  confirmOk.addEventListener("click", function () {
    confirmDialog.close("ok");
  });
  document.getElementById("confirm-cancel").addEventListener("click", function () {
    confirmDialog.close("cancel");
  });
  confirmDialog.addEventListener("close", function () {
    if (!confirmResolver) return;
    var resolve = confirmResolver;
    confirmResolver = null;
    resolve(confirmDialog.returnValue === "ok");
  });

  load();
})();
