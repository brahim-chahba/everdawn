exports.createEvents = () => {
  const listeners = [];
  const waiting = [];
  let busy = false;
  return {
    on(listener) {
      const entry = { listener };
      listeners.push(entry);
      return () => {
        const index = listeners.indexOf(entry);
        if (index >= 0) listeners.splice(index, 1);
      };
    },
    // Changes made by a listener wait, so that everyone sees all changes in order.
    publish(changes) {
      waiting.push(...changes);
      if (busy) return;
      busy = true;
      while (waiting.length > 0) {
        const change = waiting.shift();
        for (const { listener } of [...listeners]) {
          try {
            listener(structuredClone(change));
          } catch {
            // A listener cannot stop a change or the other listeners.
          }
        }
      }
      busy = false;
    },
  };
};
