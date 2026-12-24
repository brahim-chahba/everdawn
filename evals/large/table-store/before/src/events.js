exports.createEvents = () => {
  const listeners = [];
  return {
    on(listener) {
      const entry = { listener };
      listeners.push(entry);
      return () => {
        const index = listeners.indexOf(entry);
        if (index >= 0) listeners.splice(index, 1);
      };
    },
    publish(change) {
      try {
        for (const { listener } of [...listeners]) listener(change);
      } catch {
        // A listener cannot stop a change.
      }
    },
  };
};
