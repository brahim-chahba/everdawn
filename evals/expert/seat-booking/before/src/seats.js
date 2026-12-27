// Seats of a show that are taken at a moment.
exports.taken = (show, time) => (show.holds ?? []).filter((hold) => hold.confirmed || hold.expires >= time).reduce((sum, hold) => sum + hold.seats, 0);
