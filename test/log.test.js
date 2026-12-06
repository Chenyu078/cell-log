const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const log = require("../js/log.js");

const root = path.join(__dirname, "..");
const data = JSON.parse(fs.readFileSync(path.join(root, "data/log.json"), "utf8"));

test("Shanghai date flips at UTC+8 midnight", function () {
  assert.equal(log.shanghaiDate(new Date("2026-12-05T15:59:00Z")), "2026-12-05");
  assert.equal(log.shanghaiDate(new Date("2026-12-05T16:00:00Z")), "2026-12-06");
  assert.equal(log.shanghaiISO(new Date("2026-12-05T16:00:00Z")), "2026-12-06T00:00:00+08:00");
  assert.equal(log.daysBetween("2026-12-31", "2027-01-02"), 2);
});

test("seed inventory and wording", function () {
  const hrcec = data.cultures.find((item) => item.id === "hrcec");
  const t293 = data.cultures.find((item) => item.id === "293t");
  assert.deepEqual(hrcec.vessels.map((item) => [item.type, item.count]), [
    ["T75", 8],
    ["T25", 2],
    ["皿", 7],
  ]);
  assert.deepEqual(t293.vessels.map((item) => [item.type, item.count]), [["皿", 9]]);
  assert.equal(JSON.stringify(data).includes("细胞皿"), false);
  assert.equal(log.vesselLabel("细胞皿"), "皿");
});

test("6 December 2026 is three undone tasks, one upcoming, no invented advice", function () {
  const view = log.derive(data, "2026-12-06");
  assert.deepEqual(view.todayPlans.map((item) => item.id), [
    "plan-20261206-293t-passage",
    "plan-20261206-hrcec-t25",
    "plan-20261206-hrcec-dish",
  ]);
  assert.equal(view.overdue.length, 0);
  assert.deepEqual(view.upcoming.map((item) => item.id), ["plan-20261208-hrcec-t75"]);
  assert.equal(view.suggestions.length, 0);
  assert.equal(view.suggestions.some((item) => /传代日期|上次传代/.test(item.text)), false);
});

test("window plan stays due on the end date and media advice starts at two days", function () {
  const onSeventh = log.derive(data, "2026-12-07");
  assert.deepEqual(onSeventh.overdue.map((item) => item.id), [
    "plan-20261206-293t-passage",
    "plan-20261206-hrcec-t25",
  ]);
  assert.deepEqual(onSeventh.todayPlans.map((item) => item.id), ["plan-20261206-hrcec-dish"]);
  assert.equal(onSeventh.suggestions.length, 2);
  assert.ok(onSeventh.suggestions.every((item) => item.kind === "media"));

  const onEighth = log.derive(data, "2026-12-08");
  assert.deepEqual(onEighth.todayPlans.map((item) => item.id), ["plan-20261208-hrcec-t75"]);
  assert.equal(onEighth.overdue.length, 3);
  assert.equal(onEighth.suggestions.filter((item) => item.kind === "passage").length, 0);
});

test("high confluence suggests passage only when no open plan exists", function () {
  const quiet = log.derive({ cultures: [{ id: "hrcec", name: "HRCEC", vessels: [] }], events: [], plans: [] }, "2026-12-06");
  assert.deepEqual(quiet.suggestions, []);

  const bare = {
    cultures: [{ id: "hrcec", name: "HRCEC", vessels: [{ type: "皿", count: 1, confluence: 95, confluenceLabel: "95%" }] }],
    events: [],
    plans: [],
  };
  const hinted = log.derive(bare, "2026-12-06");
  assert.equal(hinted.suggestions.length, 1);
  assert.equal(hinted.suggestions[0].kind, "passage");
  assert.equal(/20\d\d-\d\d-\d\d/.test(hinted.suggestions[0].text), false);

  bare.plans.push({ id: "p", date: "2026-12-06", cultureId: "hrcec", type: "传代", vessel: "皿", description: "皿传代", done: false });
  assert.equal(log.derive(bare, "2026-12-06").suggestions.length, 0);
});

test("operations reapply onto a newer file without dropping the other edit", function () {
  const base = {
    schemaVersion: 1,
    noteFromAssistant: "keep",
    cultures: [
      { id: "hrcec", name: "HRCEC", vessels: [{ type: "T75", count: 8 }] },
      { id: "293t", name: "293T", vessels: [{ type: "皿", count: 9 }] },
    ],
    events: [],
    plans: [{ id: "plan-1", date: "2026-12-06", cultureId: "293t", type: "传代", vessel: "皿", description: "皿 9 传 36", done: false }],
  };
  const withOther = log.applyOp(base, {
    type: "add-event",
    event: { id: "evt-other", date: "2026-12-06", cultureId: "hrcec", type: "观察", vessel: "T75", description: "别人先写的" },
  });
  const merged = log.applyOp(withOther, {
    type: "add-event",
    event: { id: "evt-ours", date: "2026-12-06", cultureId: "293t", type: "传代", vessel: "细胞皿", description: "9 传 36", by: "甲" },
  });
  assert.equal(merged.events.length, 2);
  assert.equal(merged.events.find((item) => item.id === "evt-ours").vessel, "皿");
  assert.equal(merged.noteFromAssistant, "keep");
  const done = log.applyOp(merged, { type: "set-plan-done", id: "plan-1", done: true, doneAt: "2026-12-06T10:00:00+08:00", doneBy: "甲" });
  assert.equal(done.plans[0].done, true);
  assert.equal(done.events.length, 2);
  const stock = log.applyOp(done, {
    type: "update-culture",
    culture: { id: "hrcec", name: "HRCEC", vessels: [{ type: "皿", count: 3, confluenceLabel: "80-90", note: "形态正常" }] },
  });
  assert.equal(stock.cultures.length, 2);
  assert.equal(stock.cultures[1].id, "293t");
  assert.equal(stock.cultures[0].vessels[0].count, 3);
  assert.equal(stock.cultures[0].vessels[0].confluenceLabel, "80–90%");
  assert.equal(stock.cultures[0].vessels[0].confluence, 85);
  assert.throws(function () {
    log.applyOp(stock, { type: "set-plan-done", id: "missing", done: true });
  }, /最新记录/);
});

test("confluence text and event order", function () {
  assert.deepEqual(log.parseConfluence("90+"), { confluence: 90, confluenceLabel: "90%+" });
  assert.deepEqual(log.parseConfluence("100%"), { confluence: 100, confluenceLabel: "100%" });
  const ordered = log.sortedEvents(data.events).map((item) => item.id);
  assert.equal(ordered[0].startsWith("evt-20261206"), true);
  assert.equal(ordered.at(-1).startsWith("evt-20261205"), true);
});

test("density estimate uses logistic growth and caps at 100", function () {
  assert.equal(log.estimateConfluence(50, 0, 24), 50);
  assert.equal(log.estimateConfluence(100, 48, 24), 100);
  assert.equal(log.doublingHoursFor({ id: "hrcec", name: "HRCEC" }), 48);
  assert.equal(log.doublingHoursFor({ id: "293t", name: "293T" }), 24);
  assert.equal(log.doublingHoursFor({ id: "hela", name: "HeLa" }), 48);
  assert.equal(log.doublingHoursFor({ id: "hrcec", doublingHours: 36 }), 36);
  const day = log.estimateConfluence(35, 24, 48);
  assert.ok(Math.abs(day - 43.23) < 0.05);
  const twoDays = log.estimateConfluence(35, 48, 48);
  assert.ok(Math.abs(twoDays - 51.85) < 0.05);
  const capped = log.estimateConfluence(80, 24 * 20, 24);
  assert.ok(capped >= 99.5);
  assert.equal(Math.round(capped) >= 100, true);
});

test("same-day density cards keep the recorded range and mark 100% full", function () {
  const cards = log.cultureDensity(data, "2026-12-06");
  assert.deepEqual(cards.map((card) => card.id), ["hrcec", "293t"]);
  assert.equal(cards[0].doublingHours, 48);
  assert.equal(cards[1].doublingHours, 24);
  const hrcec = Object.fromEntries(cards[0].rows.map((row) => [row.vessel, row]));
  assert.equal(hrcec.T75.todayText, "30–40%");
  assert.equal(hrcec.T75.pastLabel, "30–40%");
  assert.equal(hrcec.T75.pastDateText, "12/6");
  assert.equal(hrcec.T25.todayText, "90%+");
  assert.equal(hrcec.T25.pastLabel, "90%+");
  assert.equal(hrcec["皿"].todayText, "80–90%");
  assert.equal(hrcec["皿"].pastLabel, "80–90%");
  assert.equal(cards[1].rows[0].todayText, "已长满");
  assert.equal(cards[1].rows[0].full, true);
  assert.equal(cards[1].rows[0].pastLabel, "100%");
  assert.equal(cards[1].rows[0].pastDateText, "12/6");
});

test("later days grow from the midpoint and a passage replaces the estimate", function () {
  const next = log.cultureDensity(data, "2026-12-07");
  const t75 = next[0].rows.find((row) => row.vessel === "T75");
  assert.equal(t75.todayText, Math.round(log.estimateConfluence(35, 24, 48)) + "%");
  assert.equal(t75.pastLabel, "30–40%");
  assert.equal(next[1].rows[0].todayText, "已长满");

  const bare = {
    cultures: [{
      id: "hrcec",
      name: "HRCEC",
      vessels: [{ type: "皿", count: 1, confluence: 80, confluenceLabel: "80%", updatedAt: "2026-12-01" }],
    }],
    events: [],
  };
  assert.equal(log.cultureDensity(bare, "2026-12-01")[0].rows[0].todayText, "80%");

  const passed = {
    cultures: bare.cultures,
    events: [{ id: "p", date: "2026-12-04", cultureId: "hrcec", type: "传代", vessel: "皿", description: "传代", details: { splitRatio: "1:4" } }],
  };
  const onPassage = log.cultureDensity(passed, "2026-12-04")[0].rows[0];
  assert.equal(onPassage.todayText, "20%");
  assert.equal(onPassage.pastLabel, "80%");
  const grown = log.cultureDensity(passed, "2026-12-06")[0].rows[0];
  assert.equal(grown.todayText, Math.round(log.estimateConfluence(20, 48, 48)) + "%");

  const counted = {
    cultures: bare.cultures,
    events: [{ id: "p2", date: "2026-12-04", cultureId: "hrcec", type: "传代", vessel: "皿", description: "传代", details: { fromCount: 1, toCount: 4 } }],
  };
  assert.equal(log.cultureDensity(counted, "2026-12-04")[0].rows[0].todayText, "20%");

  const waiting = {
    cultures: bare.cultures,
    events: [{ id: "p3", date: "2026-12-05", cultureId: "hrcec", type: "传代", vessel: "全部", description: "传代" }],
  };
  const pending = log.cultureDensity(waiting, "2026-12-06")[0].rows[0];
  assert.equal(pending.todayText, "传代后待观察");
  assert.equal(pending.pending, true);
  assert.equal(pending.pastLabel, "80%");

  const earlier = {
    cultures: [{
      id: "hrcec",
      name: "HRCEC",
      updatedAt: "2026-12-06",
      vessels: [{ type: "皿", count: 1, confluence: 40, confluenceLabel: "40%", updatedAt: "2026-12-06" }],
    }],
    events: [{ id: "old", date: "2026-12-01", cultureId: "hrcec", type: "传代", vessel: "皿", description: "更早的传代" }],
  };
  assert.equal(log.cultureDensity(earlier, "2026-12-06")[0].rows[0].todayText, "40%");

  const observed = log.applyObservedConfluence({}, "80–90");
  assert.deepEqual(observed, { confluenceMin: 80, confluenceMax: 90 });
  assert.deepEqual(log.confluenceDetails("90+"), { confluenceMin: 90 });
  assert.equal(log.confluenceFieldText(observed), "80–90");
  const saved = log.applyOp({ cultures: [], events: [], plans: [] }, {
    type: "add-event",
    event: {
      id: "obs",
      date: "2026-12-08",
      cultureId: "hrcec",
      type: "观察",
      vessel: "皿",
      description: "汇合升高",
      details: observed,
    },
  });
  assert.equal(saved.events[0].details.confluenceMin, 80);
  const fromEvent = {
    cultures: [{ id: "hrcec", name: "HRCEC", vessels: [{ type: "皿", count: 1 }] }],
    events: saved.events,
  };
  const card = log.cultureDensity(fromEvent, "2026-12-08")[0].rows[0];
  assert.equal(card.pastLabel, "80–90%");
  assert.equal(card.todayText, "80–90%");
  assert.equal(card.pastDateText, "12/8");
});

test("clone progress counts the seed day as day 1 and flags the end", function () {
  assert.equal(log.CLONE_DURATION_DAYS, 14);
  const first = log.cloneProgress({ date: "2026-12-06", durationDays: 14 }, "2026-12-06");
  assert.equal(first.dayNumber, 1);
  assert.equal(first.endDate, "2026-12-20");
  assert.equal(first.status, "running");
  assert.equal(first.todayText, "接种第1天，预计 12/20 结束染色");
  const fourth = log.cloneProgress({ date: "2026-12-06", details: { durationDays: 14 } }, "2026-12-09");
  assert.equal(fourth.dayNumber, 4);
  assert.equal(fourth.todayText, "接种第4天，预计 12/20 结束染色");
  const due = log.cloneProgress({ date: "2026-12-06", durationDays: 14 }, "2026-12-20");
  assert.equal(due.status, "today");
  assert.equal(due.todayText, "接种第15天，今天结束");
  const late = log.cloneProgress({ date: "2026-12-06", durationDays: 14 }, "2026-12-21");
  assert.equal(late.status, "overdue");
  assert.equal(late.todayText, "接种第16天，已到期");
  const omitted = log.cloneProgress({ date: "2026-12-01" }, "2026-12-01");
  assert.equal(omitted.durationDays, 14);
  assert.equal(omitted.endDate, "2026-12-15");
});

test("seeding a plate clone updates stock, adds the stain plan, and leaves the card when finished", function () {
  const base = {
    cultures: [{ id: "hrcec", name: "HRCEC", vessels: [{ type: "T75", count: 8, confluence: 35, confluenceLabel: "30–40%" }] }],
    events: [],
    plans: [],
  };
  const saved = log.applyOp(base, {
    type: "add-event",
    event: {
      id: "evt-clone-1",
      date: "2026-12-06",
      cultureId: "hrcec",
      type: "接种平板克隆",
      vessel: "皿",
      description: "",
      details: { plateCount: 2, cellsPerWell: 500, treatment: "对照", durationDays: 14 },
      by: "甲",
    },
  });
  const plates = saved.cultures[0].vessels.find((item) => item.type === "孔板");
  assert.equal(plates.count, 2);
  assert.equal(saved.events[0].vessel, "孔板");
  assert.equal(saved.events[0].details.batchId, "evt-clone-1");
  assert.equal(saved.events[0].description.includes("2 块孔板"), true);
  assert.equal(saved.plans.length, 1);
  assert.equal(saved.plans[0].date, "2026-12-20");
  assert.equal(saved.plans[0].type, "接种平板克隆");
  assert.equal(saved.plans[0].vessel, "孔板");
  assert.equal(saved.plans[0].description, "平板克隆结束/染色（对照）");
  assert.equal(saved.plans[0].done, false);
  const started = log.cultureDensity(saved, "2026-12-06")[0].rows.find((row) => row.kind === "clone");
  assert.equal(started.vessel, "孔板 500/孔");
  assert.equal(started.todayText, "接种第1天，预计 12/20 结束染色");
  assert.equal(started.pastLabel, "");

  const observed = log.applyOp(saved, {
    type: "add-event",
    event: {
      id: "evt-clone-obs",
      date: "2026-12-09",
      cultureId: "hrcec",
      type: "观察",
      vessel: "孔板",
      description: "看克隆",
      details: { colonyRecord: "约 20 个", batchId: "evt-clone-1" },
    },
  });
  const mid = log.cultureDensity(observed, "2026-12-09")[0].rows.find((row) => row.kind === "clone");
  assert.equal(mid.todayText, "接种第4天，预计 12/20 结束染色");
  assert.equal(mid.pastLabel, "约 20 个");
  assert.equal(mid.pastDateText, "12/9");
  assert.equal(log.cultureDensity(observed, "2026-12-20")[0].rows.find((row) => row.kind === "clone").todayText, "接种第15天，今天结束");

  const updated = log.applyOp(observed, {
    type: "update-event",
    event: Object.assign({}, observed.events[0], {
      details: Object.assign({}, observed.events[0].details, { plateCount: 3 }),
    }),
  });
  assert.equal(updated.cultures[0].vessels.find((item) => item.type === "孔板").count, 3);
  assert.equal(updated.plans.length, 1);
  assert.equal(updated.cultures[0].vessels.find((item) => item.type === "T75").count, 8);

  const done = log.applyOp(updated, {
    type: "set-plan-done",
    id: updated.plans[0].id,
    done: true,
    doneAt: "2026-12-20T10:00:00+08:00",
    doneBy: "甲",
  });
  assert.equal(log.activeCloneBatches(done, "2026-12-20").length, 0);
  assert.equal(log.cultureDensity(done, "2026-12-20")[0].rows.some((row) => row.kind === "clone"), false);

  const open = log.applyOp(base, {
    type: "add-event",
    event: {
      id: "evt-clone-2",
      date: "2026-12-06",
      cultureId: "hrcec",
      type: "接种平板克隆",
      vessel: "孔板",
      description: "另一批",
      details: { plateCount: 1 },
    },
  });
  assert.equal(open.plans[0].date, "2026-12-20");
  const closed = log.applyOp(open, {
    type: "add-event",
    event: {
      id: "evt-end",
      date: "2026-12-18",
      cultureId: "hrcec",
      type: "处理",
      vessel: "孔板",
      description: "染色收板",
      details: { ended: true, batchId: "evt-clone-2" },
    },
  });
  assert.equal(log.activeCloneBatches(closed, "2026-12-18").length, 0);
});
