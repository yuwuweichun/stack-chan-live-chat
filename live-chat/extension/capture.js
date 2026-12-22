// Injected only into the live room selected by the user.
(() => {
  if (globalThis.stackChanCapture) return;
  globalThis.stackChanCapture = true;
  // Keep history across panel reconnects while this document survives.
  const history = new Map();
  chrome.runtime.onConnect.addListener(port => {
    if (port.name !== "live") return;
    const bili = location.hostname === "live.bilibili.com";
    const chat = bili ? ".danmaku-item[data-danmaku], .danmaku-item .danmaku-content"
                      : '[data-e2e="live-chat-message"], .webcast-chatroom___item';
    const notices = bili
      ? ".chat-item, .brush-prompt, .welcome-msg, .gift-item, .penury-gift-msg, #welcome-area-bottom-vm"
      : '.webcast-chatroom___item, [data-e2e="live-chat-message"], [class*="webcast-chatroom___bottom-message"], [class*="webcast-chatroom___bottom_message"]';
    const rowSelector = bili ? ".danmaku-item, .chat-item" : ".webcast-chatroom___item";
    let selector, eventSelector, seen, observer, timer;
    const room = location.hostname + (location.pathname || "").replace(/\/+$/, "");

    function read(node) {
      const row = node.closest(rowSelector) || node;
      const data = row.dataset;
      const raw = row.textContent?.replace(/[\u200b-\u200d\ufeff]/g, "").trim() || "";
      const author = data.uname || row.querySelector?.('.user-name, .username, [class*="webcast-chatroom___nickname"]')
        ?.textContent.trim().replace(/[：:]$/, "");
      const id = data.danmakuId || data.dmid || data.msgId || data.messageId || data.timestamp;
      const danmaku = bili ? node.closest("[data-danmaku]")?.dataset.danmaku : null;
      let kind = "chat", text;
      // Never interpret the body of a normal comment as a platform event.
      if (danmaku != null) {
        if (selector === chat || node.matches(selector)) text = danmaku;
      } else if (bili && row.matches(".danmaku-item")) {
        if (node.matches(selector)) text = node.textContent;
      } else {
        const notice = node.matches(eventSelector);
        const comment = !bili && raw.match(/^[^：:]{1,80}[：:]\s*(.+)$/s);
        const join = raw.match(/^(?:欢迎\s*)?([^：:]{1,64}?)\s*(?:(?:进入|加入|来到)了?(?:本|该)?直播间|来了)[！!。~～]*$/);
        const gift = raw.match(/^([^：:]{1,64}?)\s*(?:送出|赠送|投喂)了?(.{0,80})$/s);
        if (!notice && node.matches(selector)) {
          text = selector === chat ? comment?.[1] : node.textContent;
        } else if (comment) {
          if (selector === chat) text = comment[1];
          else if (node.matches(selector)) text = node.textContent;
        } else if (join) {
          kind = "join";
          text = author || join[1];
        } else if (gift || (bili && row.matches(".gift-item, .penury-gift-msg") && raw)) {
          kind = "gift";
          text = raw;
        }
      }
      text = text?.trim().slice(0, 300);
      if (!text) return;
      const key = JSON.stringify([room, kind, id, id ? "" : author || (bili ? "" : raw), text]);
      return {key, kind, text, id};
    }

    function scan(initial) {
      const nodes = [...document.querySelectorAll(selector + ", " + eventSelector)].slice(-240);
      const fresh = new Map();
      const now = Date.now();
      for (const node of nodes) {
        const event = read(node);
        if (!event) continue;
        const {key, kind, text, id} = event;
        if (seen.get(node) === key) continue;
        seen.set(node, key);
        // Virtual lists replace DOM nodes when scrolling or rendering history.
        const previous = history.get(key);
        history.delete(key);
        history.set(key, now);
        if (history.size > 2000) history.delete(history.keys().next().value);
        const ttl = id ? 0 : kind === "chat" ? 600000 : 60000;
        if (initial || (previous !== undefined && (!ttl || now - previous < ttl))) continue;
        fresh.set(kind + text, {kind, text, key, ttl});
      }
      if (initial) port.postMessage({count: nodes.length, room});
      for (const event of [...fresh.values()].slice(-20)) port.postMessage(event);
    }
    function stop() {
      clearTimeout(timer);
      observer?.disconnect();
    }
    port.onDisconnect.addListener(stop);
    port.onMessage.addListener(custom => {
      stop();
      selector = (typeof custom === "string" ? custom : custom.chat).trim() || chat;
      eventSelector = custom.events?.trim() || notices;
      seen = new WeakMap();
      try { scan(true); } catch { port.postMessage({error: "CSS 选择器无效"}); return; }
      observer = new MutationObserver(() => {
        if (!timer) timer = setTimeout(() => { timer = null; scan(false); }, 150);
      });
      timer = null;
      observer.observe(document.body, {childList: true, subtree: true, characterData: true,
                                      attributes: true, attributeFilter: ["data-danmaku", "data-msg-id", "data-dmid"]});
    });
  });
})();
