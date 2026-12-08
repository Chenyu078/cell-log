(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.CellLog = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  var TIMEZONE = "Asia/Shanghai";
  var TYPES = ["换液", "传代", "处理", "观察", "接种平板克隆", "冻存", "其他"];
  var TYPE_RANK = { 传代: 0, 处理: 1, 换液: 2, 观察: 3, 接种平板克隆: 4, 其他: 5 };
  var CLONE_DURATION_DAYS = 14;
  var DEFAULT_MEDIA_DAYS = 2;
  var UPCOMING_DAYS = 7;
  var HIGH_CONFLUENCE = 90;

  function shanghaiDate(date) {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: TIMEZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date || new Date());
  }

  function shanghaiISO(date) {
    var parts = new Intl.DateTimeFormat("en-US", {
      timeZone: TIMEZONE,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).formatToParts(date || new Date());
    function get(type) {
      var found = parts.find(function (part) {
        return part.type === type;
      });
      return found ? found.value : "";
    }
    var hour = get("hour");
    if (hour === "24") hour = "00";
    return get("year") + "-" + get("month") + "-" + get("day") + "T" + hour + ":" + get("minute") + ":" + get("second") + "+08:00";
  }

  function shanghaiWeekday(date) {
    return new Intl.DateTimeFormat("zh-CN", {
      timeZone: TIMEZONE,
      weekday: "long",
    }).format(date || new Date());
  }

  function dayMatch(iso) {
    return /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  }

  function parseDay(iso) {
    var match = dayMatch(iso);
    if (!match) return null;
    return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }

  function pad(number) {
    return String(number).padStart(2, "0");
  }

  function formatDay(ms) {
    var date = new Date(ms);
    return date.getUTCFullYear() + "-" + pad(date.getUTCMonth() + 1) + "-" + pad(date.getUTCDate());
  }

  function addDays(iso, days) {
    var ms = parseDay(iso);
    if (ms == null) return iso;
    return formatDay(ms + days * 86400000);
  }

  function daysBetween(from, to) {
    var start = parseDay(from);
    var end = parseDay(to);
    if (start == null || end == null) return null;
    return Math.round((end - start) / 86400000);
  }

  function formatZhDay(iso) {
    var match = dayMatch(iso);
    if (!match) return iso || "";
    return Number(match[1]) + "年" + Number(match[2]) + "月" + Number(match[3]) + "日";
  }

  function formatZhShort(iso) {
    var match = dayMatch(iso);
    if (!match) return iso || "";
    return Number(match[2]) + "月" + Number(match[3]) + "日";
  }

  function formatUpdated(value) {
    if (!value) return "";
    var day = formatZhDay(value);
    var time = /T(\d{2}):(\d{2})/.exec(value);
    if (!time) return day;
    return day + " " + time[1] + ":" + time[2];
  }

  function vesselLabel(value) {
    if (value == null) return "";
    return String(value).replaceAll("细胞皿", "皿").trim();
  }

  function trimNum(number) {
    if (!Number.isFinite(number)) return "";
    var rounded = Math.round(number * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : String(rounded);
  }

  function parseConfluence(input) {
    if (input == null) return { confluence: null, confluenceLabel: "" };
    var raw = String(input).trim();
    if (!raw) return { confluence: null, confluenceLabel: "" };
    var range = raw.match(/(\d+(?:\.\d+)?)\s*[%％]?\s*[-~–—到至]\s*(\d+(?:\.\d+)?)\s*[%％]?/);
    if (range) {
      var low = Number(range[1]);
      var high = Number(range[2]);
      var mid = Math.round(((low + high) / 2) * 10) / 10;
      return { confluence: mid, confluenceLabel: trimNum(low) + "–" + trimNum(high) + "%" };
    }
    var plus = raw.match(/(\d+(?:\.\d+)?)\s*[%％]?\s*\+/);
    if (plus) {
      var plusNumber = Number(plus[1]);
      return { confluence: plusNumber, confluenceLabel: trimNum(plusNumber) + "%+" };
    }
    var percent = raw.match(/(\d+(?:\.\d+)?)\s*[%％]/);
    if (percent) {
      var percentNumber = Number(percent[1]);
      return { confluence: percentNumber, confluenceLabel: trimNum(percentNumber) + "%" };
    }
    if (/^\d+(?:\.\d+)?$/.test(raw)) {
      var plain = Number(raw);
      return { confluence: plain, confluenceLabel: trimNum(plain) + "%" };
    }
    return { confluence: null, confluenceLabel: raw };
  }

  function confluenceNumber(vessel) {
    if (!vessel) return null;
    if (typeof vessel.confluence === "number" && Number.isFinite(vessel.confluence)) return vessel.confluence;
    return parseConfluence(vessel.confluenceLabel || "").confluence;
  }

  function confluenceText(vessel) {
    if (!vessel) return "";
    if (vessel.confluenceLabel) return vessel.confluenceLabel;
    var number = confluenceNumber(vessel);
    if (number == null) return "";
    return trimNum(number) + "%";
  }

  function planEnd(plan) {
    if (plan && plan.dateEnd && plan.date && plan.dateEnd >= plan.date) return plan.dateEnd;
    return (plan && plan.date) || "";
  }

  function classifyPlan(plan, today) {
    if (!plan || !plan.date) return "invalid";
    if (plan.done) return "done";
    var end = planEnd(plan);
    if (end < today) return "overdue";
    if (plan.date <= today && end >= today) return "today";
    if (plan.date > today && plan.date <= addDays(today, UPCOMING_DAYS)) return "upcoming";
    if (plan.date > today) return "later";
    return "later";
  }

  function cultureName(data, id) {
    var list = (data && data.cultures) || [];
    var found = null;
    for (var i = 0; i < list.length; i += 1) {
      if (list[i] && list[i].id === id) found = list[i];
    }
    if (found && found.name) return found.name;
    return id || "未指定";
  }

  function mediaThreshold(data) {
    var value = data && data.suggestMediaChangeAfterDays;
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) return value;
    return DEFAULT_MEDIA_DAYS;
  }

  function comparePlans(data) {
    return function (a, b) {
      var rankA = Object.prototype.hasOwnProperty.call(TYPE_RANK, a.type) ? TYPE_RANK[a.type] : 9;
      var rankB = Object.prototype.hasOwnProperty.call(TYPE_RANK, b.type) ? TYPE_RANK[b.type] : 9;
      if (rankA !== rankB) return rankA - rankB;
      var nameA = cultureName(data, a.cultureId);
      var nameB = cultureName(data, b.cultureId);
      if (nameA !== nameB) return nameA < nameB ? -1 : 1;
      var vesselA = a.vessel || "";
      var vesselB = b.vessel || "";
      if (vesselA !== vesselB) return vesselA < vesselB ? -1 : 1;
      var idA = a.id || "";
      var idB = b.id || "";
      return idA < idB ? -1 : idA > idB ? 1 : 0;
    };
  }

  function latestWholeMedia(events, cultureId) {
    var latest = null;
    (events || []).forEach(function (event) {
      if (!event || event.cultureId !== cultureId || event.type !== "换液" || !event.date) return;
      if (event.vessel && event.vessel !== "全部") return;
      if (!latest || event.date > latest) latest = event.date;
    });
    return latest;
  }

  function hasOpenPassage(plans, cultureId, vesselType) {
    return (plans || []).some(function (plan) {
      if (!plan || plan.done || plan.type !== "传代" || plan.cultureId !== cultureId) return false;
      var vessel = plan.vessel || "全部";
      return vessel === "全部" || vessel === vesselType;
    });
  }

  function buildSuggestions(data, today) {
    var suggestions = [];
    var cultures = (data && data.cultures) || [];
    var events = (data && data.events) || [];
    var plans = (data && data.plans) || [];
    var threshold = mediaThreshold(data);

    cultures.forEach(function (culture) {
      if (!culture || !culture.id) return;
      var whole = latestWholeMedia(events, culture.id);
      if (whole) {
        var gap = daysBetween(whole, today);
        if (gap != null && gap >= threshold) {
          suggestions.push({
            kind: "media",
            cultureId: culture.id,
            vessel: "全部",
            text: culture.name + "：距上次全部换液已 " + gap + " 天（" + formatZhShort(whole) + "），可考虑换液",
          });
        }
      } else {
        var byVessel = {};
        events.forEach(function (event) {
          if (!event || event.cultureId !== culture.id || event.type !== "换液" || !event.date || !event.vessel) return;
          if (!byVessel[event.vessel] || event.date > byVessel[event.vessel]) byVessel[event.vessel] = event.date;
        });
        Object.keys(byVessel).forEach(function (vessel) {
          var last = byVessel[vessel];
          var vesselGap = daysBetween(last, today);
          if (vesselGap != null && vesselGap >= threshold) {
            suggestions.push({
              kind: "media",
              cultureId: culture.id,
              vessel: vessel,
              text: culture.name + " " + vesselLabel(vessel) + "：距上次换液已 " + vesselGap + " 天（" + formatZhShort(last) + "），可考虑换液",
            });
          }
        });
      }

      (culture.vessels || []).forEach(function (vessel) {
        var level = confluenceNumber(vessel);
        if (level == null || level < HIGH_CONFLUENCE) return;
        if (hasOpenPassage(plans, culture.id, vessel.type)) return;
        suggestions.push({
          kind: "passage",
          cultureId: culture.id,
          vessel: vessel.type,
          text: culture.name + " " + vesselLabel(vessel.type) + "：汇合 " + confluenceText(vessel) + "，没有未完成的传代计划，可考虑传代",
        });
      });
    });

    return suggestions;
  }

  function derive(data, today) {
    var source = data || {};
    var day = today || shanghaiDate();
    var groups = { overdue: [], today: [], upcoming: [], later: [], done: [] };
    ((source.plans) || []).forEach(function (plan) {
      var kind = classifyPlan(plan, day);
      if (kind === "invalid") return;
      if (kind === "done") {
        var doneDay = plan.doneAt ? String(plan.doneAt).slice(0, 10) : "";
        if (doneDay === day) groups.done.push(plan);
        return;
      }
      groups[kind].push(plan);
    });
    var compare = comparePlans(source);
    groups.overdue.sort(compare);
    groups.today.sort(compare);
    groups.done.sort(compare);
    function byDate(a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      return compare(a, b);
    }
    groups.upcoming.sort(byDate);
    groups.later.sort(byDate);
    return {
      today: day,
      overdue: groups.overdue,
      todayPlans: groups.today,
      upcoming: groups.upcoming,
      later: groups.later,
      doneToday: groups.done,
      suggestions: buildSuggestions(source, day),
      threshold: mediaThreshold(source),
    };
  }

  function sortedEvents(events) {
    return (events || [])
      .map(function (event, index) {
        return { event: event, index: index };
      })
      .sort(function (a, b) {
        var dateA = (a.event && a.event.date) || "";
        var dateB = (b.event && b.event.date) || "";
        if (dateA !== dateB) return dateA < dateB ? 1 : -1;
        var timeA = (a.event && a.event.time) || "";
        var timeB = (b.event && b.event.time) || "";
        if (timeA !== timeB) return timeA < timeB ? -1 : 1;
        return a.index - b.index;
      })
      .map(function (row) {
        return row.event;
      });
  }

  function detailSummary(details) {
    if (!details || typeof details !== "object") return [];
    var bits = [];
    if (details.splitRatio) bits.push("分瓶比 " + details.splitRatio);
    if (details.fromCount != null && details.toCount != null) bits.push(details.fromCount + " → " + details.toCount);
    else if (details.fromCount != null) bits.push("从 " + details.fromCount);
    else if (details.toCount != null) bits.push("到 " + details.toCount);
    if (details.reagent || details.concentration) {
      bits.push([details.reagent, details.concentration].filter(Boolean).join(" "));
    }
    if (details.confluenceMin != null && details.confluenceMax != null) {
      if (details.confluenceMin === details.confluenceMax) bits.push("汇合 " + details.confluenceMin + "%");
      else bits.push("汇合 " + details.confluenceMin + "–" + details.confluenceMax + "%");
    } else if (details.confluenceMin != null) {
      bits.push("汇合 ≥ " + details.confluenceMin + "%");
    }
    if (details.plateCount != null) bits.push("孔板 " + details.plateCount + " 块");
    if (details.cellsPerWell != null) bits.push("每孔 " + details.cellsPerWell);
    if (details.treatment) bits.push(String(details.treatment));
    if (details.durationDays != null) bits.push("预计 " + details.durationDays + " 天");
    if (details.colonyRecord) bits.push(String(details.colonyRecord));
    if (details.ended === true) bits.push("已结束");
    return bits;
  }

  function blankToNull(value) {
    if (value == null) return null;
    var text = String(value).trim();
    return text ? text : null;
  }

  function cleanDetails(details, previous) {
    var next = Object.assign({}, previous || {}, details || {});
    Object.keys(next).forEach(function (key) {
      if (next[key] === "" || next[key] == null || Number.isNaN(next[key])) delete next[key];
    });
    return next;
  }

  function cleanEvent(event) {
    var next = Object.assign({}, event);
    next.vessel = vesselLabel(next.vessel);
    next.time = blankToNull(next.time);
    next.by = blankToNull(next.by);
    var details = cleanDetails(null, next.details);
    if (Object.keys(details).length) next.details = details;
    else delete next.details;
    return next;
  }

  function cleanPlan(plan) {
    var next = Object.assign({}, plan);
    next.vessel = vesselLabel(next.vessel);
    next.dateEnd = next.dateEnd && next.date && next.dateEnd >= next.date ? next.dateEnd : null;
    next.done = Boolean(next.done);
    next.doneAt = next.done ? next.doneAt || null : null;
    next.doneBy = next.done ? blankToNull(next.doneBy) : null;
    next.by = blankToNull(next.by);
    var details = cleanDetails(null, next.details);
    if (Object.keys(details).length) next.details = details;
    else delete next.details;
    return next;
  }

  function cleanCulture(culture) {
    var next = Object.assign({}, culture);
    next.note = next.note == null ? "" : String(next.note);
    next.by = blankToNull(next.by);
    next.vessels = (culture.vessels || []).map(function (vessel) {
      var parsed = parseConfluence(vessel.confluenceLabel != null ? vessel.confluenceLabel : vessel.confluence);
      var copy = Object.assign({}, vessel);
      copy.type = vesselLabel(copy.type);
      copy.count = Number(copy.count);
      copy.confluence = parsed.confluence;
      copy.confluenceLabel = parsed.confluenceLabel;
      copy.note = copy.note == null ? "" : String(copy.note);
      return copy;
    });
    return next;
  }

  function applyOp(data, op) {
    var next = structuredClone(data || {});
    if (!Array.isArray(next.cultures)) next.cultures = [];
    if (!Array.isArray(next.events)) next.events = [];
    if (!Array.isArray(next.plans)) next.plans = [];
    if (!op || !op.type) return next;

    if (op.type === "add-event" || op.type === "update-event") {
      var eventIndex = next.events.findIndex(function (item) {
        return item && op.event && item.id === op.event.id;
      });
      var previous = eventIndex === -1 ? null : next.events[eventIndex];
      var event = ensureCloneEvent(cleanEvent(op.event));
      if (eventIndex === -1) next.events.push(event);
      else next.events[eventIndex] = event;
      if (event.type === "接种平板克隆") {
        var previousPlates = previous && previous.type === "接种平板克隆" && previous.details ? Number(previous.details.plateCount) || 0 : 0;
        var nextPlates = event.details ? Number(event.details.plateCount) || 0 : 0;
        adjustClonePlates(next, event.cultureId, nextPlates - previousPlates, event.details && event.details.treatment, event.date);
        upsertClonePlan(next, event);
      }
      return next;
    }

    if (op.type === "delete-event") {
      next.events = next.events.filter(function (item) {
        return !item || item.id !== op.id;
      });
      return next;
    }

    if (op.type === "add-plan" || op.type === "update-plan") {
      var plan = cleanPlan(op.plan);
      var planIndex = next.plans.findIndex(function (item) {
        return item && item.id === plan.id;
      });
      if (planIndex === -1) next.plans.push(plan);
      else next.plans[planIndex] = plan;
      return next;
    }

    if (op.type === "delete-plan") {
      next.plans = next.plans.filter(function (item) {
        return !item || item.id !== op.id;
      });
      return next;
    }

    if (op.type === "set-plan-done") {
      var target = next.plans.find(function (item) {
        return item && item.id === op.id;
      });
      if (!target) {
        var missing = new Error("这条计划已经不在最新记录里");
        missing.code = "MISSING";
        throw missing;
      }
      target.done = Boolean(op.done);
      target.doneAt = target.done ? op.doneAt || null : null;
      target.doneBy = target.done ? op.doneBy || null : null;
      return next;
    }

    if (op.type === "add-culture" || op.type === "update-culture") {
      var culture = cleanCulture(op.culture);
      var cultureIndex = next.cultures.findIndex(function (item) {
        return item && item.id === culture.id;
      });
      if (cultureIndex === -1) next.cultures.push(culture);
      else next.cultures[cultureIndex] = culture;
      return next;
    }

    return next;
  }

  function makeId(prefix) {
    var rand = Math.random().toString(36).slice(2, 8);
    return prefix + "-" + Date.now().toString(36) + "-" + rand;
  }

  function cultureIdFromName(name, cultures) {
    var base = String(name || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    var id = base || "c-" + Date.now().toString(36);
    var used = {};
    (cultures || []).forEach(function (culture) {
      if (culture && culture.id) used[culture.id] = true;
    });
    if (!used[id]) return id;
    var n = 2;
    while (used[id + "-" + n]) n += 1;
    return id + "-" + n;
  }

  function parseRepository(value) {
    if (!value || typeof value !== "string" || value.indexOf("/") < 0) return null;
    var parts = value.split("/");
    if (!parts[0] || !parts[1]) return null;
    return { owner: parts[0], repo: parts[1] };
  }

  function oneLine(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function doublingHoursFor(culture) {
    var value = culture && Number(culture.doublingHours);
    if (Number.isFinite(value) && value > 0) return value;
    var id = String((culture && culture.id) || "").replace(/\s+/g, "").toLowerCase();
    var name = String((culture && culture.name) || "").replace(/\s+/g, "").toLowerCase();
    if (id === "hrcec" || name === "hrcec") return 48;
    if (id === "293t" || name === "293t") return 24;
    return 48;
  }

  function estimateConfluence(percent, hoursElapsed, doublingHours) {
    var start = Number(percent);
    if (!Number.isFinite(start)) return null;
    if (start >= 100) return 100;
    if (start <= 0) return 0;
    var hours = Number(hoursElapsed);
    if (!Number.isFinite(hours) || hours <= 0) return start;
    var doubling = Number(doublingHours);
    if (!Number.isFinite(doubling) || doubling <= 0) return Math.min(100, start);
    var capacity = 100;
    var rate = Math.LN2 / doubling;
    var next = capacity / (1 + (capacity / start - 1) * Math.exp(-rate * hours));
    if (!Number.isFinite(next) || next >= 100) return 100;
    if (next < 0) return 0;
    return next;
  }

  function formatGrown(value) {
    if (value == null || !Number.isFinite(Number(value))) return "暂无";
    var rounded = Math.round(Number(value));
    if (rounded >= 100) return "已长满";
    if (rounded <= 0) return "0%";
    return rounded + "%";
  }

  function formatSlashDay(iso) {
    var match = dayMatch(iso);
    if (!match) return "";
    return Number(match[2]) + "/" + Number(match[3]);
  }

  function clockStamp(date, time) {
    var match = dayMatch(date);
    if (!match) return "";
    var day = match[1] + "-" + match[2] + "-" + match[3];
    var clock = "";
    var timeMatch = /^(\d{2}):(\d{2})/.exec(time || "");
    if (timeMatch) clock = timeMatch[1] + ":" + timeMatch[2];
    return day + "T" + clock;
  }

  function hoursFrom(fromDate, toDate, fromTime) {
    var days = daysBetween(fromDate, toDate);
    if (days == null || days < 0) return 0;
    // 同一天保持记录值；跨天才估算。历史某天按整天，查看今天则用到此刻钟点
    if (days <= 0) return 0;
    if (toDate !== shanghaiDate()) return days * 24;
    var startDay = parseDay(fromDate);
    if (startDay == null) return 0;
    var startMs = startDay;
    var timeMatch = /^(\d{2}):(\d{2})/.exec(fromTime || "");
    if (timeMatch) startMs += (Number(timeMatch[1]) * 60 + Number(timeMatch[2])) * 60000;
    var now = new Date();
    var parts = new Intl.DateTimeFormat("en-US", {
      timeZone: TIMEZONE,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).formatToParts(now);
    function get(type) {
      var found = parts.find(function (part) { return part.type === type; });
      return found ? found.value : "0";
    }
    var hour = get("hour");
    if (hour === "24") hour = "00";
    var endMs = Date.UTC(Number(get("year")), Number(get("month")) - 1, Number(get("day")), Number(hour), Number(get("minute")));
    var hours = (endMs - startMs) / 3600000;
    return hours > 0 ? hours : 0;
  }

  function confluenceDetails(input) {
    var parsed = parseConfluence(input);
    if (parsed.confluence == null) return null;
    var raw = String(input || "").trim();
    var range = raw.match(/(\d+(?:\.\d+)?)\s*[%％]?\s*[-~–—到至]\s*(\d+(?:\.\d+)?)/);
    if (range) return { confluenceMin: Number(range[1]), confluenceMax: Number(range[2]) };
    if (/[+＋]/.test(raw)) return { confluenceMin: parsed.confluence };
    return { confluenceMin: parsed.confluence, confluenceMax: parsed.confluence };
  }

  function confluenceFieldText(details) {
    if (!details) return "";
    var min = details.confluenceMin;
    var max = details.confluenceMax;
    var hasMin = typeof min === "number" && Number.isFinite(min);
    var hasMax = typeof max === "number" && Number.isFinite(max);
    if (hasMin && hasMax) {
      if (min === max) return trimNum(min);
      return trimNum(Math.min(min, max)) + "–" + trimNum(Math.max(min, max));
    }
    if (hasMin) return trimNum(min) + "+";
    return "";
  }

  function eventConfluence(details) {
    if (!details) return null;
    var min = details.confluenceMin;
    var max = details.confluenceMax;
    var hasMin = typeof min === "number" && Number.isFinite(min);
    var hasMax = typeof max === "number" && Number.isFinite(max);
    if (!hasMin && !hasMax) return null;
    if (hasMin && hasMax) {
      var low = Math.min(min, max);
      var high = Math.max(min, max);
      if (low === high) return { value: low, label: trimNum(low) + "%" };
      return {
        value: Math.round(((low + high) / 2) * 10) / 10,
        label: trimNum(low) + "–" + trimNum(high) + "%",
      };
    }
    if (hasMin) return { value: min, label: trimNum(min) + "%+" };
    return { value: max, label: trimNum(max) + "%" };
  }

  function applyObservedConfluence(details, raw) {
    var next = Object.assign({}, details || {});
    delete next.confluenceMin;
    delete next.confluenceMax;
    var parsed = confluenceDetails(raw);
    if (!parsed) return next;
    if (parsed.confluenceMin != null) next.confluenceMin = parsed.confluenceMin;
    if (parsed.confluenceMax != null) next.confluenceMax = parsed.confluenceMax;
    return next;
  }

  function dilutionFactor(details) {
    if (!details || typeof details !== "object") return null;
    var text = details.splitRatio == null ? "" : String(details.splitRatio);
    var match = text.match(/(\d+(?:\.\d+)?)\s*[:：/比]\s*(\d+(?:\.\d+)?)/);
    if (match) {
      var left = Number(match[1]);
      var right = Number(match[2]);
      if (left > 0 && right > 0) return right / left;
    }
    if (typeof details.fromCount === "number" && typeof details.toCount === "number" && details.fromCount > 0 && details.toCount > 0) {
      return details.toCount / details.fromCount;
    }
    return null;
  }

  function vesselHits(eventVessel, type) {
    var vessel = vesselLabel(eventVessel);
    if (!type) return !vessel || vessel === "全部";
    if (vessel === type || vessel === "全部") return true;
    return false;
  }

  function latestDensity(culture, events, type) {
    var best = null;
    function consider(item) {
      if (!item || !item.date || item.value == null) return;
      if (!best || item.stamp >= best.stamp) best = item;
    }
    (culture.vessels || []).forEach(function (vessel) {
      if (!vessel || vesselLabel(vessel.type) !== type) return;
      var value = confluenceNumber(vessel);
      if (value == null) return;
      var date = String(vessel.updatedAt || culture.updatedAt || "").slice(0, 10);
      var label = confluenceText(vessel);
      consider({
        value: value,
        label: label || trimNum(value) + "%",
        date: date,
        stamp: clockStamp(date, ""),
      });
    });
    (events || []).forEach(function (event) {
      if (!event || event.cultureId !== culture.id || event.type !== "观察") return;
      if (!vesselHits(event.vessel, type)) return;
      var parsed = eventConfluence(event.details);
      if (!parsed) return;
      var date = String(event.date || "").slice(0, 10);
      consider({
        value: parsed.value,
        label: parsed.label,
        date: date,
        stamp: clockStamp(event.date, event.time),
      });
    });
    return best;
  }


  function latestMediaFor(events, cultureId, type) {
    var latest = null;
    (events || []).forEach(function (event) {
      if (!event || event.cultureId !== cultureId || !event.date) return;
      // 传代当天培养基是新鲜的，新细胞从传代日起算换液间隔
      if (event.type !== "换液" && event.type !== "传代") return;
      if (!vesselHits(event.vessel, type)) return;
      var date = String(event.date).slice(0, 10);
      if (!latest || date > latest) latest = date;
    });
    return latest;
  }

  function latestPassageAfter(events, cultureId, type, afterStamp) {
    var best = null;
    (events || []).forEach(function (event) {
      if (!event || event.cultureId !== cultureId || event.type !== "传代") return;
      if (!vesselHits(event.vessel, type)) return;
      var date = String(event.date || "").slice(0, 10);
      var item = { date: date, time: event.time || "", stamp: clockStamp(event.date, event.time), details: event.details || null };
      if (!item.date || !(item.stamp > afterStamp)) return;
      if (!best || item.stamp >= best.stamp) best = item;
    });
    return best;
  }

  function vesselTypesFor(culture, events) {
    var types = [];
    function add(type) {
      var label = vesselLabel(type);
      if (!label || label === "全部") return;
      if (types.indexOf(label) === -1) types.push(label);
    }
    (culture.vessels || []).forEach(function (vessel) {
      add(vessel && vessel.type);
    });
    (events || []).forEach(function (event) {
      if (!event || event.cultureId !== culture.id) return;
      if (event.type !== "观察" && event.type !== "传代") return;
      add(event.vessel);
    });
    return types;
  }

  function presentNumber(value) {
    var text = formatGrown(value);
    return { todayText: text, full: text === "已长满", pending: false };
  }

  function densityRow(culture, events, type, today) {
    var record = latestDensity(culture, events, type);
    var mediaDate = latestMediaFor(events, culture.id, type);
    var mediaDays = mediaDate ? daysBetween(mediaDate, today) : null;
    var row = {
      vessel: type,
      pastLabel: record ? record.label : "",
      pastDate: record ? record.date : "",
      pastDateText: record ? formatSlashDay(record.date) : "",
      mediaDate: mediaDate || "",
      mediaDays: mediaDays,
      mediaText: mediaDays != null ? "上次换液已 " + mediaDays + " d" : "",
      todayText: "暂无",
      full: false,
      pending: false,
    };
    if (!record) return row;
    var passage = latestPassageAfter(events, culture.id, type, record.stamp);
    if (passage && passage.date && passage.date <= today) {
      var factor = dilutionFactor(passage.details);
      // 传代后过往记录改为新细胞的接种密度，不再沿用传代前的汇合
      row.pastDate = passage.date;
      row.pastDateText = formatSlashDay(passage.date);
      if (!factor) {
        row.pastLabel = "";
        row.todayText = "传代后待观察";
        row.pending = true;
        return row;
      }
      var seeded = record.value / factor;
      row.pastLabel = formatGrown(seeded);
      var sincePassage = hoursFrom(passage.date, today, passage.time);
      var grown = sincePassage <= 0 ? seeded : estimateConfluence(seeded, sincePassage, doublingHoursFor(culture));
      return Object.assign(row, presentNumber(grown));
    }
    var hours = hoursFrom(record.date, today);
    if (hours <= 0) {
      if (record.value >= 100) {
        row.todayText = "已长满";
        row.full = true;
      } else {
        row.todayText = record.label;
      }
      return row;
    }
    return Object.assign(row, presentNumber(estimateConfluence(record.value, hours, doublingHoursFor(culture))));
  }

  function positiveInt(value, fallback) {
    var number = Number(value);
    if (!Number.isInteger(number) || number < 1) return fallback;
    return number;
  }

  function cloneBatchId(seed) {
    if (!seed) return "";
    if (seed.details && seed.details.batchId) return String(seed.details.batchId);
    return seed.id ? String(seed.id) : "";
  }

  function cloneDescription(details) {
    var plates = details && details.plateCount ? details.plateCount : 1;
    var parts = ["接种 " + plates + " 块孔板"];
    if (details && details.cellsPerWell != null) parts.push("每孔 " + details.cellsPerWell + " 个细胞");
    if (details && details.treatment) parts.push(String(details.treatment));
    parts.push("预计 " + ((details && details.durationDays) || CLONE_DURATION_DAYS) + " 天");
    return parts.join("，");
  }

  function ensureCloneEvent(event) {
    if (!event || event.type !== "接种平板克隆") return event;
    var details = Object.assign({}, event.details || {});
    details.plateCount = positiveInt(details.plateCount, 1);
    details.durationDays = positiveInt(details.durationDays, CLONE_DURATION_DAYS);
    if (details.cellsPerWell != null && details.cellsPerWell !== "") {
      var cells = Number(details.cellsPerWell);
      if (Number.isInteger(cells) && cells >= 0) details.cellsPerWell = cells;
      else delete details.cellsPerWell;
    }
    if (details.treatment != null) {
      var treatment = String(details.treatment).trim();
      if (treatment) details.treatment = treatment;
      else delete details.treatment;
    }
    if (!details.batchId) details.batchId = event.id;
    event.vessel = "孔板";
    event.details = details;
    if (!String(event.description || "").trim()) event.description = cloneDescription(details);
    return event;
  }

  function adjustClonePlates(data, cultureId, delta, note, when) {
    if (!delta || !cultureId) return;
    var culture = (data.cultures || []).find(function (item) {
      return item && item.id === cultureId;
    });
    if (!culture) return;
    if (!Array.isArray(culture.vessels)) culture.vessels = [];
    var vessel = culture.vessels.find(function (item) {
      return item && vesselLabel(item.type) === "孔板";
    });
    if (!vessel) {
      if (delta < 0) return;
      culture.vessels.push({
        type: "孔板",
        count: delta,
        confluence: null,
        confluenceLabel: "",
        note: note ? String(note) : "",
        updatedAt: when || "",
      });
    } else {
      var count = (Number(vessel.count) || 0) + delta;
      vessel.count = count < 0 ? 0 : count;
      vessel.type = "孔板";
      vessel.updatedAt = when || vessel.updatedAt || "";
      if (note) vessel.note = String(note);
    }
    if (when) culture.updatedAt = when;
  }

  function upsertClonePlan(data, event) {
    var details = event.details || {};
    var batchId = details.batchId || event.id;
    var end = addDays(event.date, details.durationDays || CLONE_DURATION_DAYS);
    var description = "平板克隆结束/染色";
    if (details.treatment) description += "（" + details.treatment + "）";
    if (!Array.isArray(data.plans)) data.plans = [];
    var existing = data.plans.find(function (plan) {
      if (!plan) return false;
      var planDetails = plan.details || {};
      return planDetails.batchId === batchId || planDetails.seedEventId === event.id;
    });
    if (existing) {
      if (existing.done) return;
      existing.date = end;
      existing.cultureId = event.cultureId;
      existing.type = "接种平板克隆";
      existing.vessel = "孔板";
      existing.description = description;
      existing.details = Object.assign({}, existing.details || {}, {
        batchId: batchId,
        seedEventId: event.id,
        durationDays: details.durationDays,
      });
      return;
    }
    var safeId = String(event.id || batchId).replace(/[^a-zA-Z0-9-]/g, "");
    data.plans.push({
      id: "plan-clone-" + (safeId || "batch"),
      date: end,
      dateEnd: null,
      cultureId: event.cultureId,
      type: "接种平板克隆",
      vessel: "孔板",
      description: description,
      done: false,
      doneAt: null,
      doneBy: null,
      details: {
        batchId: batchId,
        seedEventId: event.id,
        durationDays: details.durationDays,
      },
      by: event.by || null,
    });
  }

  function cloneProgress(seed, today) {
    var date = String((seed && (seed.date || (seed.details && seed.date))) || "").slice(0, 10);
    var rawDays = seed && seed.durationDays != null ? seed.durationDays : seed && seed.details && seed.details.durationDays;
    var duration = positiveInt(rawDays, CLONE_DURATION_DAYS);
    var end = addDays(date, duration);
    var elapsed = daysBetween(date, today);
    if (!date || elapsed == null || elapsed < 0) {
      return {
        dayNumber: 0,
        durationDays: duration,
        endDate: end,
        endText: formatSlashDay(end),
        status: "upcoming",
        todayText: "预计 " + formatSlashDay(end) + " 结束染色",
      };
    }
    var dayNumber = elapsed + 1;
    var status = "running";
    var todayText = "接种第" + dayNumber + "天，预计 " + formatSlashDay(end) + " 结束染色";
    if (today === end) {
      status = "today";
      todayText = "接种第" + dayNumber + "天，今天结束";
    } else if (today > end) {
      status = "overdue";
      todayText = "接种第" + dayNumber + "天，已到期";
    }
    return {
      dayNumber: dayNumber,
      durationDays: duration,
      endDate: end,
      endText: formatSlashDay(end),
      status: status,
      todayText: todayText,
    };
  }

  function cloneSeeds(data) {
    return ((data && data.events) || []).filter(function (event) {
      return event && event.type === "接种平板克隆";
    });
  }

  function endedCloneIds(data) {
    var ended = {};
    var seeds = cloneSeeds(data);
    function mark(seed) {
      if (!seed) return;
      ended[cloneBatchId(seed)] = true;
    }
    function findSeed(batchId, seedEventId) {
      return seeds.find(function (seed) {
        if (seedEventId && seed.id === seedEventId) return true;
        return batchId && cloneBatchId(seed) === batchId;
      });
    }
    ((data && data.plans) || []).forEach(function (plan) {
      if (!plan || !plan.done) return;
      var details = plan.details || {};
      mark(findSeed(details.batchId, details.seedEventId));
    });
    ((data && data.events) || []).forEach(function (event) {
      if (!event || (event.type !== "处理" && event.type !== "其他")) return;
      if (!event.details || event.details.ended !== true) return;
      var date = String(event.date || "").slice(0, 10);
      var candidates = seeds.filter(function (seed) {
        return seed.cultureId === event.cultureId && String(seed.date || "").slice(0, 10) <= date;
      });
      if (event.details.batchId) {
        mark(findSeed(event.details.batchId, null));
        return;
      }
      var vessel = vesselLabel(event.vessel);
      if (vessel && vessel !== "孔板" && vessel !== "全部") return;
      candidates.sort(function (a, b) {
        var left = String(a.date || "");
        var right = String(b.date || "");
        if (left === right) return 0;
        return left < right ? -1 : 1;
      });
      mark(candidates[candidates.length - 1]);
    });
    return ended;
  }

  function clonePastRecord(data, seed) {
    var batchId = cloneBatchId(seed);
    var seedDate = String(seed.date || "").slice(0, 10);
    var best = null;
    ((data && data.events) || []).forEach(function (event) {
      if (!event || event.type !== "观察" || event.cultureId !== seed.cultureId) return;
      if (!vesselHits(event.vessel, "孔板")) return;
      var details = event.details || {};
      if (details.batchId && details.batchId !== batchId) return;
      var date = String(event.date || "").slice(0, 10);
      if (!date || (seedDate && date < seedDate)) return;
      var label = "";
      if (details.colonyRecord) label = String(details.colonyRecord).trim();
      else {
        var parsed = eventConfluence(details);
        if (parsed && parsed.label) label = parsed.label;
        else if (event.description) label = String(event.description).trim();
      }
      if (!label) return;
      var stamp = clockStamp(event.date, event.time);
      if (!best || stamp >= best.stamp) best = { label: label, date: date, stamp: stamp };
    });
    return best;
  }

  function activeCloneBatches(data, today) {
    var day = today || shanghaiDate();
    var ended = endedCloneIds(data || {});
    return cloneSeeds(data).filter(function (seed) {
      return !ended[cloneBatchId(seed)];
    }).map(function (seed) {
      var progress = cloneProgress(seed, day);
      var past = clonePastRecord(data, seed);
      return {
        id: cloneBatchId(seed),
        cultureId: seed.cultureId,
        vessel: seed.details && seed.details.cellsPerWell != null ? "孔板 " + seed.details.cellsPerWell + "/孔" : "孔板",
        count: seed.details && seed.details.plateCount != null ? seed.details.plateCount : null,
        cellsPerWell: seed.details && seed.details.cellsPerWell != null ? seed.details.cellsPerWell : null,
        seedDate: String(seed.date || "").slice(0, 10),
        kind: "clone",
        dayNumber: progress.dayNumber,
        durationDays: progress.durationDays,
        endDate: progress.endDate,
        status: progress.status,
        todayText: progress.todayText,
        pastLabel: past ? past.label : "",
        pastDate: past ? past.date : "",
        pastDateText: past ? formatSlashDay(past.date) : "",
        full: progress.status === "today" || progress.status === "overdue",
        pending: false,
      };
    });
  }

  function cultureDensity(data, today) {
    var day = today || shanghaiDate();
    var events = (data && data.events) || [];
    var clones = activeCloneBatches(data, day);
    return ((data && data.cultures) || []).filter(Boolean).map(function (culture) {
      var types = [];
      (culture.vessels || []).forEach(function (vessel) {
        var type = vesselLabel(vessel && vessel.type);
        if (!type || type === "孔板" || type === "全部") return;
        if (!(Number(vessel.count) > 0)) return;
        if (types.indexOf(type) === -1) types.push(type);
      });
      var rows = types.map(function (type) {
        return densityRow(culture, events, type, day);
      });
      clones.forEach(function (row) {
        if (row.cultureId === culture.id) rows.push(row);
      });
      if (!rows.length) rows = [densityRow(culture, events, "", day)];
      return {
        id: culture.id || "",
        name: culture.name || culture.id || "未命名",
        doublingHours: doublingHoursFor(culture),
        rows: rows,
      };
    });
  }

  return {
    TIMEZONE: TIMEZONE,
    TYPES: TYPES,
    UPCOMING_DAYS: UPCOMING_DAYS,
    HIGH_CONFLUENCE: HIGH_CONFLUENCE,
    shanghaiDate: shanghaiDate,
    shanghaiISO: shanghaiISO,
    shanghaiWeekday: shanghaiWeekday,
    addDays: addDays,
    daysBetween: daysBetween,
    formatZhDay: formatZhDay,
    formatZhShort: formatZhShort,
    formatUpdated: formatUpdated,
    vesselLabel: vesselLabel,
    parseConfluence: parseConfluence,
    confluenceNumber: confluenceNumber,
    confluenceText: confluenceText,
    planEnd: planEnd,
    classifyPlan: classifyPlan,
    cultureName: cultureName,
    derive: derive,
    sortedEvents: sortedEvents,
    detailSummary: detailSummary,
    applyOp: applyOp,
    makeId: makeId,
    cultureIdFromName: cultureIdFromName,
    parseRepository: parseRepository,
    oneLine: oneLine,
    doublingHoursFor: doublingHoursFor,
    estimateConfluence: estimateConfluence,
    confluenceDetails: confluenceDetails,
    confluenceFieldText: confluenceFieldText,
    applyObservedConfluence: applyObservedConfluence,
    cultureDensity: cultureDensity,
    cloneProgress: cloneProgress,
    activeCloneBatches: activeCloneBatches,
    CLONE_DURATION_DAYS: CLONE_DURATION_DAYS,
  };
});
