chrome.action.onClicked.addListener(async tab => {
  const room = /^https:\/\/live\.(bilibili|douyin)\.com\//.test(tab.url) ? tab.id : "";
  const panel = chrome.runtime.getURL("panel.html");
  const contexts = await chrome.runtime.getContexts({contextTypes: ["TAB"]});
  const existing = contexts.find(context => context.documentUrl?.split("#")[0] === panel);
  if (existing) {
    if (room) await chrome.runtime.sendMessage({room, target: existing.tabId});
    await chrome.tabs.update(existing.tabId, {active: true});
    await chrome.windows.update(existing.windowId, {focused: true});
    return;
  }
  chrome.tabs.create({url: panel + "#" + room});
});
