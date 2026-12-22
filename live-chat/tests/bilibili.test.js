const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

test("Bilibili ignores history and reads data-danmaku from reused rows", () => {
  let connect, select, update, scan;
  const row = {dataset: {danmaku: "历史消息"}, closest() { return this; }};
  const events = [];
  vm.runInNewContext(fs.readFileSync(require.resolve("../extension/capture.js"), "utf8"), {
    location: {hostname: "live.bilibili.com"},
    document: {querySelectorAll(selector) {
      assert.match(selector, /data-danmaku/);
      return [row, {closest: () => row}];
    }},
    chrome: {runtime: {onConnect: {addListener(fn) { connect = fn; }}}},
    MutationObserver: class {
      constructor(fn) { update = fn; }
      observe() {}
    },
    setTimeout(fn) { scan = fn; return 1; }, clearTimeout() {}
  });
  connect({
    name: "live",
    onMessage: {addListener(fn) { select = fn; }},
    onDisconnect: {addListener() {}},
    postMessage({text}) { if (text) events.push(text); }
  });
  select("");
  assert.deepEqual(events, []);
  row.dataset.danmaku = "新弹幕";
  update();
  scan();
  assert.deepEqual(events, ["新弹幕"]);
});

test("Bilibili notices are distinct from comments, rerendered IDs stay processed", () => {
  let connect, select, update, scan, now = 0;
  const rows = [], events = [];
  const make = (cls, textContent, dataset = {}) => ({
    dataset, textContent,
    matches: selector => selector.includes("." + cls),
    closest(selector) {
      if (selector === "[data-danmaku]") return dataset.danmaku ? this : null;
      return this;
    }
  });
  vm.runInNewContext(fs.readFileSync(require.resolve("../extension/capture.js"), "utf8"), {
    location: {hostname: "live.bilibili.com"},
    document: {querySelectorAll: () => rows},
    Date: {now: () => now},
    chrome: {runtime: {onConnect: {addListener(fn) { connect = fn; }}}},
    MutationObserver: class {
      constructor(fn) { update = fn; }
      observe() {}
    },
    setTimeout(fn) { scan = fn; return 1; }, clearTimeout() {}
  });
  connect({
    name: "live",
    onMessage: {addListener(fn) { select = fn; }},
    onDisconnect: {addListener() {}},
    postMessage({kind, text}) { if (text) events.push([kind, text]); }
  });
  rows.push(make("brush-prompt", "历史用户进入直播间"));
  select("");
  rows.push(make("brush-prompt", "欢迎 小青 进入直播间"),
            make("gift-item", "小白投喂了辣条"),
            make("danmaku-item", "", {danmaku: "小黄送出了玫瑰", dmid: "101"}),
            make("danmaku-item", "", {danmaku: "早上好", uname: "小青"}));
  update(); scan();
  assert.deepEqual(events, [["join", "小青"], ["gift", "小白投喂了辣条"],
    ["chat", "小黄送出了玫瑰"], ["chat", "早上好"]]);
  now += 61000;
  rows.splice(0, 3);
  rows[0] = {...rows[0]};
  rows[1] = {...rows[1]};
  update(); scan();
  assert.equal(events.length, 4);
  now += 600000;
  rows[0] = {...rows[0]};
  update(); scan();
  assert.equal(events.length, 4);
  rows[0] = make("danmaku-item", "", {danmaku: "小黄送出了玫瑰", dmid: "102"});
  update(); scan();
  assert.equal(events.length, 5);
});

test("rebinding keeps absent messages in history and isolates rooms", () => {
  let connect, update, scan, stop, now = 0;
  const location = {hostname: "live.bilibili.com", pathname: "/123"};
  const rows = [], events = [];
  vm.runInNewContext(fs.readFileSync(require.resolve("../extension/capture.js"), "utf8"), {
    location, document: {querySelectorAll: () => rows}, Date: {now: () => now},
    chrome: {runtime: {onConnect: {addListener(fn) { connect = fn; }}}},
    MutationObserver: class {
      constructor(fn) { update = fn; }
      observe() {}
      disconnect() {}
    },
    setTimeout(fn) { scan = fn; return 1; }, clearTimeout() {}
  });
  function bind() {
    stop?.();
    rows.length = 0;
    connect({
      name: "live",
      onMessage: {addListener(fn) { fn(""); }},
      onDisconnect: {addListener(fn) { stop = fn; }},
      postMessage(event) { if (event.text) events.push(event); }
    });
  }
  function replay() {
    rows.push({dataset: {danmaku: "旧问题", dmid: "42"}, closest() { return this; }},
              {dataset: {danmaku: "无编号", uname: "小青"}, closest() { return this; }});
    update(); scan();
  }
  bind(); replay();
  now += 61000;
  bind(); replay();
  assert.equal(events.length, 2);
  now += 601000;
  bind(); replay();
  assert.deepEqual(events.map(e => e.text), ["旧问题", "无编号", "无编号"]);
  location.pathname = "/456";
  bind(); replay();
  assert.equal(events.length, 5);
  assert.notEqual(events[0].key, events[3].key);
});
