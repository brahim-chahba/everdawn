# Night shifts get negative hours

Hi! We run a bakery and use Shiftbook for our team. Since we started baking at night the weekly report is wrong.

Ines worked on Tuesday from **22:00 to 06:00** with a 30 minute break. That should be 7.5 hours. The report shows **-990 minutes** for Tuesday, so her total and her pay for the week are too low.

What we would expect:

- A shift that ends after midnight counts the real hours.
- All of its hours belong to the day on which the shift **started**, also when that is the Sunday of the week.
- A shift from 00:00 to 24:00 is 24 hours, and one with the same start and end time is 0 hours, as today.

By the way, somebody typed a break that was longer than the shift last week and got minus hours as well. It would be better if that raised an error with a clear message instead of ending up in the pay.

Thanks!
