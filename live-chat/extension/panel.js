const el = id => document.getElementById(id);
const statusLine = el("status");
const encoder = new TextEncoder();
const queue = [];
const recent = new Map();
// The room document (and its capture history) is replaced on refresh.
const captured = new Map();
let activeRoom;
const delaySelect = el("delay");
let opening = false, manuallyClosed = false;
let usb, pending, priority, timer, pumpTimer, stateTimer, drainTimer;
let listening = false, draining = false, robotState = "", readySince = -Infinity;
let total = 0, skipped = 0, sequence = 0;

function clock() {
  return new Date().toTimeString().slice(0, 8);
}

el("version").textContent = "v" + (globalThis.chrome?.runtime?.getManifest?.().version ?? "DEV");
el("clock").textContent = clock();
setInterval(() => { el("clock").textContent = clock(); }, 1000);

function logEvent(message, warn = false) {
  const entry = document.createElement("li");
  const time = document.createElement("time");
  time.textContent = clock();
  entry.classList.toggle("warn", warn);
  entry.append(time, message);
  const log = el("log");
  log.prepend(entry);
  if (log.children.length > 50) log.lastChild.remove();
}

function robotBusy() {
  return draining || (!!robotState && robotState !== "idle");
}

function status(message, warn = false) {
  logEvent(message, warn);
  statusLine.textContent = message;
  statusLine.classList.toggle("warn", warn);
}

function stage(index, message, warn = false) {
  if (pending) pending.stage = index;
  for (const [i, step] of [...el("stages").children].entries()) {
    step.className = i === index ? "now" : i < index ? "done" : "";
    if (i === index) step.setAttribute("aria-current", "step");
    else step.removeAttribute("aria-current");
  }
  status(message, warn);
}

function controls() {
  el("connect").disabled = opening;
  el("connect").textContent = opening ? "正在连接" : usb ? "断开连接" : "连接机器人";
  el("connect").classList.toggle("active", !!usb);
  el("device").classList.toggle("active", !!usb);
  el("room").classList.toggle("active", listening);
  el("auto").disabled = !listening;
  const labels = {launcher: "请打开 AI.AGENT 或 FAIRY", starting: "启动中", speaking: "正在说话", listening: "正在听", connecting: "正在连接 AI", activating: "正在激活"};
  const activity = labels[robotState] || (draining ? "等待播放结束" : robotState === "idle" ? "已待机" : "");
  el("device").textContent = usb ? "USB 已连接" + (activity ? " · " + activity : "") : "USB 未连接";
  el("send").disabled = !usb || !!pending || robotBusy();
  el("dance").disabled = el("send").disabled;
  el("mode").textContent = el("auto").checked
    ? "按接收顺序转发，失败后可手动重试。"
    : "自动转发已暂停，可手动选择消息。";
  el("count").textContent = queue.length;
  el("total").textContent = total;
  el("skipped").textContent = skipped;
  el("empty").hidden = !!queue.length;
  el("hint").textContent = listening ? "正在监听直播间，等待新弹幕" : "在直播间点击扩展图标，开始接收弹幕";
  el("monitor").classList.toggle("busy", !!pending);
  // Keep the underlying FIFO order intact when a priority choice changes.
  const list = el("messages");
  const ordered = priority ? [priority, ...queue.filter(item => item !== priority)] : queue;
  for (const [index, item] of ordered.entries()) {
    if (list.children[index] !== item.row) list.insertBefore(item.row, list.children[index] || null);
    const chosen = item === priority;
    item.row.classList.toggle("priority", chosen);
    item.note.textContent = chosen ? "下一条处理" : item.reason || "";
    item.action.disabled = !usb;
    item.action.textContent = chosen ? "取消优先" : item.reason ? "重试" :
      pending || robotBusy() || el("auto").checked ? "下一条" : "转发";
  }
}

function remove(item) {
  const index = queue.indexOf(item);
  if (index >= 0) queue.splice(index, 1);
  if (priority === item) priority = null;
  item.row.remove();
}

function insert(item) {
  const index = queue.findIndex(other => other.order > item.order);
  const at = index < 0 ? queue.length : index;
  el("messages").insertBefore(item.row, queue[at]?.row || null);
  queue.splice(at, 0, item);
}

function enqueue(text, kind) {
  // Reserve the active item's slot in case it needs to be retried.
  if (queue.length + (pending?.item && !pending.sent ? 1 : 0) >= 20) {
    skipped++;
    controls();
    return;
  }
  const row = document.createElement("li");
  const time = document.createElement("time");
  time.textContent = clock();
  const body = document.createElement("div");
  const note = document.createElement("small");
  const tag = document.createElement("span");
  tag.className = "kind " + kind;
  tag.textContent = kind === "join" ? "入场" : kind === "gift" ? "礼物" : "弹幕";
  const label = document.createTextNode(text);
  body.append(label, note);
  const action = document.createElement("button");
  const ignore = document.createElement("button");
  const item = {text, kind, label, row, note, action, order: ++sequence};
  if (kind === "join") item.names = [text];
  action.onclick = () => {
    priority = priority === item ? null : item;
    pump();
  };
  ignore.textContent = "忽略";
  ignore.className = "quiet";
  ignore.onclick = () => {
    remove(item);
    skipped++;
    pump();
  };
  row.append(tag, time, body, action, ignore);
  insert(item);
  pump();
}

function pump() {
  clearTimeout(pumpTimer);
  controls();
  if (!usb || pending || robotBusy()) return;
  if (priority) return send(priority.text, priority);
  if (!listening || !el("auto").checked) return;
  const next = queue.find(item => !item.reason);
  if (!next) return;
  const delay = readySince + Number(delaySelect.value) * 1000 - performance.now();
  if (delay > 0) {
    el("mode").textContent = Math.ceil(delay / 1000) + " 秒后自动转发下一条";
    pumpTimer = setTimeout(pump, Math.min(delay, 1000));
    return;
  }
  send(next.text, next, true);
}

el("auto").onchange = pump;
delaySelect.onchange = pump;

function markSent() {
  if (!pending.sent && pending.item) total++;
  pending.sent = true;
  controls();
}

function finish(message, failed = false) {
  clearTimeout(timer);
  if (failed && pending?.item && !pending.sent) {
    pending.item.reason = message;
    insert(pending.item);
  }
  // Pace automatic sends from completion, including performances and failed attempts.
  readySince = usb ? performance.now() : -Infinity;
  pending = null;
  el("current").textContent = "暂无处理中的弹幕";
  el("source").textContent = "空闲";
  stage(failed ? -1 : 4, message, failed);
  pump();
}

function updateRobot(state) {
  if (robotState !== state) logEvent("DEVICE  /  " + state);
  if (state === "idle" && robotBusy()) readySince = performance.now();
  robotState = state;
  clearTimeout(stateTimer);
  if (state && state !== "idle" && state !== "launcher") {
    stateTimer = setTimeout(() => {
      robotState = "";
      el("auto").checked = false;
      priority = null;
      finish("未收到待机通知，已暂停自动转发，请检查机器人", true);
    }, 120000);
  }
  if (state === "idle" && pending?.playbackEnd) finishPlayback();
  else pump();
}

function finishPlayback() {
  if (pending.playbackEnd === "stop") finish("播放结束");
  else finish("弹幕已转发，播放中断", true);
}

function waitForDrain() {
  draining = true;
  clearTimeout(drainTimer);
  // Older builds may omit ReplyAudio. Leave time for the output queue.
  drainTimer = setTimeout(() => {
    draining = false;
    readySince = performance.now();
    if (pending?.stage === 3 && robotState === "idle") finish("已回到待机，未收到播放结束日志", true);
    else pump();
  }, 3500);
}

function response(line) {
  line = line.replace(/\x1b\[[\d;]*m/g, "");
  if (/\[Launcher\] on open|boot: Loaded app from partition/.test(line)) {
    updateRobot("launcher");
    status("设备刚启动，请在屏幕打开 AI.AGENT 或 FAIRY，等待联网", true);
    return;
  }
  const transition = line.match(/^(?:I \(\d+\) )?StateMachine: State: (\w+) -> (\w+)/);
  if (transition) {
    if (transition[2] === "idle" && !pending?.playbackEnd && ((transition[1] === "speaking" && robotState === "speaking") || pending?.stage === 3)) {
      waitForDrain();
      if (pending?.stage === 3) status("回复结束，等待音频播完");
    }
    if (transition[2] === "idle" && !pending && transition[1] === "activating") status("AI 已就绪");
    updateRobot(transition[2]);
    return;
  }
  const end = line.match(/^(?:I \(\d+\) )?ReplyAudio: id=\d+ end=(\w+)/);
  if (end && (draining || pending?.stage === 3)) {
    clearTimeout(drainTimer);
    draining = false;
    if (pending?.stage === 3) {
      // Playback and idle notifications can arrive in either order.
      pending.playbackEnd = end[1];
      if (robotState === "idle") finishPlayback();
      else status("播放已结束，等待机器人待机");
    } else {
      readySince = performance.now();
      pump();
    }
    return;
  }
  const match = line.match(/^SC2 ([a-f0-9]{8}) ([a-z]+)$/);
  if (!pending || !match || match[1] !== pending.id) return;
  pending.confirmed = true;
  const state = match[2];
  if (pending.dance && state === "dancing") {
    clearTimeout(timer);
    markSent();
    stage(2, "正在表演 · 摇摆与点头");
    timer = setTimeout(() => finish("未收到表演结束通知", true), 10000);
  } else if (pending.dance && (state === "done" || state === "interrupted")) {
    markSent();
    finish(state === "done" ? "表演结束" : "表演被打断", state !== "done");
  } else if (state === "received" || state === "sent") {
    if (state === "sent") {
      markSent();
      stage(2, "已发给 AI，等待语音回复");
    } else stage(1, "机器人已收到，正在发送给 AI");
    clearTimeout(timer);
    timer = setTimeout(() => finish("等待设备超时，请确认是否已回复", true), 45000);
  } else if (state === "speaking") {
    clearTimeout(timer);
    markSent();
    stage(3, "机器人正在回复");
    updateRobot("speaking");
  } else if (state === "busy") {
    if (!robotBusy()) waitForDrain();
    finish("机器人忙，待机后可重试", true);
  } else if (state === "error" || state === "timeout") {
    finish(state === "error" ? "AI 连接或发送失败" : "未检测到语音回复，请检查 AI 状态", true);
  }
}

const voiceSteps = [...el("stages").children].map(step => step.textContent);
async function send(text, item = null, automatic = false, dance = item?.kind === "gift") {
  if (!usb || pending || robotBusy()) return;
  text = text.replace(/[\x00-\x1f\x7f]/g, " ").trim();
  if (item) remove(item);
  const id = crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8, "0");
  pending = {id, item, dance, sent: false};
  const labels = dance ? ["准备", "发送动作", "表演中", "回正", "结束"] : voiceSteps;
  [...el("stages").children].forEach((step, i) => { step.textContent = labels[i]; });
  el("current").textContent = dance ? "表演 · " + text : text;
  if (item?.kind === "join") text = "请念出昵称，用一句话欢迎新观众，" + text;
  el("source").textContent = !item ? "测试消息" : automatic ? "自动转发" : "手动转发";
  if (!dance && (!text || encoder.encode(text).length > 240)) {
    finish("请发送 1 至 240 字节的文字（约 80 个汉字）", true);
    return;
  }
  controls();
  stage(0, dance ? "准备表演" : "正在本地合成语音");
  try {
    let frame;
    if (dance) {
      frame = encoder.encode("\nSCD " + id + "\n");
    } else {
      const reply = await fetch("http://127.0.0.1:17862/voice", {
        method: "POST", headers: {"X-Stackchan": "2"}, body: text, signal: AbortSignal.timeout(15000)
      }).catch(() => { throw Error("请先启动本地语音服务 live-chat/start.sh"); });
      if (!reply.ok) throw Error(reply.status === 422 ? await reply.text() : "语音服务异常 " + reply.status);
      const audio = new Uint8Array(await reply.arrayBuffer());
      if (pending?.id !== id) return;
      if (!audio.length || audio.length > 48000) throw Error("无效的语音长度");
      // End a partial header left by a previous interrupted USB transfer.
      const header = encoder.encode("\nSC2 " + id + " " + audio.length.toString(16).padStart(4, "0") + "\n");
      frame = new Uint8Array(header.length + audio.length);
      frame.set(header);
      frame.set(audio, header.length);
    }
    const session = usb;
    const writer = session.port.writable.getWriter();
    session.writer = writer;
    stage(1, dance ? "正在发送表演指令" : "正在通过 USB 发送语音");
    timer = setTimeout(() => {
      if (pending?.id !== id || pending.confirmed) return;
      el("auto").checked = false;
      priority = null;
      session.failure = "USB 写入卡住，已断开。请先让机器人进入 AI 模式，再重新连接";
      session.reader.cancel().catch(connectionError);
    }, 8000);
    try {
      for (let i = 0; i < frame.length; i += 512) {
        if (session !== usb || pending?.id !== id) return;
        await writer.write(frame.subarray(i, i + 512));
        if (i + 512 < frame.length) await pace();
      }
    } finally {
      if (session.writer === writer) {
        writer.releaseLock();
        session.writer = null;
      }
    }
    // A fast device may have already acknowledged the frame during write().
    if (pending?.id !== id || pending.confirmed) return;
    clearTimeout(timer);
    stage(1, "USB 写入完成，等待机器人确认");
    timer = setTimeout(() => {
      el("auto").checked = false;
      priority = null;
      finish(dance ? "表演未确认，已暂停。请检查固件是否支持表演并已进入 AI 模式" :
        "USB 已写入，但机器人未确认。已暂停，请确认 AI 已待机后手动重试", true);
    }, 7000);
  } catch (error) {
    if (pending?.id === id) finish("发送失败 " + error.message, true);
  }
}
el("dance").onclick = () => send("手动触发", null, false, true);
el("test").onsubmit = event => {
  event.preventDefault();
  send(el("question").value);
};

let pacer;
function pace() {
  pacer ??= new Worker("pace.js");
  return new Promise((resolve, reject) => {
    pacer.onmessage = resolve;
    pacer.onerror = () => reject(new Error("USB 分块定时器启动失败"));
    pacer.postMessage(null);
  });
}

const deviceFilter = {usbVendorId: 0x303a, usbProductId: 0x1001};

async function connect(automatic = false) {
  if (opening || usb) return;
  opening = true;
  controls();
  let port, reader;
  try {
    if (automatic) {
      const ports = (await navigator.serial.getPorts()).filter(port => {
        const info = port.getInfo();
        return info.usbVendorId === deviceFilter.usbVendorId && info.usbProductId === deviceFilter.usbProductId;
      });
      if (ports.length !== 1) {
        status(ports.length ? "检测到多个已授权设备，请手动选择机器人" : "首次连接请点击「连接机器人」授权");
        return;
      }
      port = ports[0];
    } else {
      port = await navigator.serial.requestPort({filters: [deviceFilter]});
    }
    await port.open({baudRate: 115200, bufferSize: 16384});
    reader = port.readable.getReader();
    usb = {port, reader};
    manuallyClosed = false;
    status(automatic ? "已自动连接，请确认机器人处于 AI 模式" : "USB 已连接");
  } finally {
    opening = false;
    controls();
  }
  pump();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const {value, done} = await reader.read();
      if (done) break;
      const lines = (buffer + decoder.decode(value, {stream: true})).split(/\r?\n/);
      buffer = lines.pop().slice(-512);
      lines.forEach(response);
    }
  } finally {
    const session = usb;
    usb = null;
    if (session.writer) {
      session.writer.releaseLock();
      session.writer = null;
    }
    clearTimeout(stateTimer);
    clearTimeout(drainTimer);
    robotState = "";
    draining = false;
    priority = null;
    el("auto").checked = false;
    finish(session.failure || "连接已断开", true);
    reader.releaseLock();
    if (port.writable && !port.writable.locked) await port.writable.abort().catch(() => {});
    await port.close();
  }
}
function connectionError(error) {
  status(error.name === "NotFoundError" ? "未选择设备" :
    "串口连接失败，请关闭其他占用串口的面板再试。" + error.message, true);
}
el("connect").onclick = () => {
  if (!usb) return connect().catch(connectionError);
  manuallyClosed = true;
  usb.reader.cancel().catch(connectionError);
};
function reconnect() {
  if (!manuallyClosed && navigator.serial?.getPorts) connect(true).catch(connectionError);
}
if (location.protocol === "chrome-extension:") {
  navigator.serial?.addEventListener("connect", reconnect);
  reconnect();
}

function display({text, kind = "chat", count, error, room, key: captureKey, ttl}) {
  if (room && room !== activeRoom) {
    activeRoom = room;
    queue.splice(0).forEach(item => item.row.remove());
    recent.clear();
    if (pending) pending.item = null;
    total = skipped = 0;
  }
  if (!text) {
    listening = !error;
    el("room").textContent = error || "直播间已绑定 · 监听中";
    logEvent(error || "开始监听直播间，匹配到 " + count + " 个节点", !!error);
    pump();
    return;
  }
  const now = Date.now();
  if (captureKey) {
    const previous = captured.get(captureKey);
    captured.delete(captureKey);
    captured.set(captureKey, now);
    if (captured.size > 2000) captured.delete(captured.keys().next().value);
    if (previous !== undefined && (!ttl || now - previous < ttl)) return;
  }
  for (const [key, time] of recent) if (now - time >= 60000) recent.delete(key);
  const interaction = kind === "join" || kind === "gift";
  if (interaction && !el(kind).checked) return;
  // Three 14-character names plus the prompt fit the 240-byte voice limit.
  if (kind === "join") text = Array.from(text).slice(0, 14).join("");
  const key = kind + ":" + text;
  const matches = item => item?.kind === kind && (item.names ? item.names.includes(text) : item.text === text);
  if (recent.has(key) || queue.some(matches) || matches(pending?.item)) return;
  if (recent.size >= 500) recent.delete(recent.keys().next().value);
  recent.set(key, now);
  if (interaction) {
    logEvent((kind === "join" ? "入场 · " : "礼物 · ") + text);
    // Keep bursts of notifications from filling the entire comment queue.
    const waiting = queue.find(item => item.kind === kind && !item.reason);
    if (waiting) {
      if (kind === "join" && waiting.names.length < 3) {
        waiting.names.push(text);
        waiting.text = waiting.names.join("、");
        waiting.label.textContent = waiting.text;
      } else {
        skipped++;
        controls();
      }
      return;
    }
  }
  enqueue(text, kind);
}
let roomPort;
async function listen(tabId) {
  if (roomPort) {
    const previous = roomPort;
    roomPort = null;
    previous.disconnect();
    listening = false;
    priority = null;
    controls();
  }
  el("room").textContent = "正在绑定直播间";
  el("settingsBox").hidden = false;
  el("selector").value = "";
  el("events").value = "";
  location.hash = String(tabId);
  await chrome.scripting.executeScript({target: {tabId}, files: ["capture.js"]});
  const port = chrome.tabs.connect(tabId, {name: "live"});
  roomPort = port;
  port.onMessage.addListener(message => { if (roomPort === port) display(message); });
  port.onDisconnect.addListener(() => {
    if (roomPort !== port) return;
    listening = false;
    priority = null;
    el("auto").checked = false;
    controls();
    el("room").textContent = "监听中断，请回直播间重新点击扩展图标";
  });
  port.postMessage("");
  el("settings").onsubmit = event => {
    event.preventDefault();
    el("auto").checked = false;
    port.postMessage({chat: el("selector").value, events: el("events").value});
  };
}
const tabId = Number(location.hash.slice(1));
if (tabId) listen(tabId).catch(e => { el("room").textContent = e.message; });
el("settingsBox").hidden = !tabId;
controls();

if (location.protocol === "chrome-extension:") {
  chrome.tabs.getCurrent().then(tab => {
    chrome.runtime.onMessage.addListener(({room, target}, sender, respond) => {
      if (sender.id !== chrome.runtime.id || target !== tab.id || !Number.isInteger(room)) return;
      if (room !== Number(location.hash.slice(1)) || !listening) {
        listen(room).catch(error => { el("room").textContent = error.message; });
      }
      respond(true);
    });
  });
}
