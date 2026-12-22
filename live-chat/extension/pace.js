// Keep the short USB pacing interval independent of background tab timers.
self.onmessage = () => setTimeout(() => self.postMessage(null), 12);
