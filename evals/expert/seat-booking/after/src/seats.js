// Seats of a show that are taken at a moment. `kept` are ids whose hold does not end now.
exports.taken = (show, time, kept) => (show.holds ?? []).filter((hold) => hold.confirmed || hold.expires > time || kept.has(hold.id)).reduce((sum, hold) => sum + hold.seats, 0);
