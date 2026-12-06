(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.CellLog = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  var TIMEZONE = "Asia/Shanghai";
  var TYPES = ["换液", "传代", "处理", "观察", "其他"];
  var TYPE_RANK = { 传代: 0, 处理: 1, 换液: 2, 观察: 3, 其他: 4 };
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
      var event = cleanEvent(op.event);
      var eventIndex = next.events.findIndex(function (item) {
        return item && item.id === event.id;
      });
      if (eventIndex === -1) next.events.push(event);
      else next.events[eventIndex] = event;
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

  function hoursFrom(fromDate, toDate) {
    var days = daysBetween(fromDate, toDate);
    if (days == null || days <= 0) return 0;
    return days * 24;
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

  function latestPassageAfter(events, cultureId, type, afterStamp) {
    var best = null;
    (events || []).forEach(function (event) {
      if (!event || event.cultureId !== cultureId || event.type !== "传代") return;
      if (!vesselHits(event.vessel, type)) return;
      var date = String(event.date || "").slice(0, 10);
      var item = { date: date, stamp: clockStamp(event.date, event.time), details: event.details || null };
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
    var row = {
      vessel: type,
      pastLabel: record ? record.label : "",
      pastDate: record ? record.date : "",
      pastDateText: record ? formatSlashDay(record.date) : "",
      todayText: "暂无",
      full: false,
      pending: false,
    };
    if (!record) return row;
    var passage = latestPassageAfter(events, culture.id, type, record.stamp);
    if (passage && passage.date && passage.date <= today) {
      var factor = dilutionFactor(passage.details);
      if (!factor) {
        row.todayText = "传代后待观察";
        row.pending = true;
        return row;
      }
      var seeded = record.value / factor;
      var sincePassage = hoursFrom(passage.date, today);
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

  function cultureDensity(data, today) {
    var day = today || shanghaiDate();
    return ((data && data.cultures) || []).filter(Boolean).map(function (culture) {
      var types = vesselTypesFor(culture, (data && data.events) || []);
      var rows = types.map(function (type) {
        return densityRow(culture, data.events, type, day);
      });
      if (!rows.length) rows = [densityRow(culture, data.events, "", day)];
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
  };
});
