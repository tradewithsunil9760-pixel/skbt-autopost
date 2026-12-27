// Prints how many seconds until the next post is due (0 = one is due now).
// The keeper workflow sleeps this long, so posts go out on time without relying on GitHub's timer.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = import.meta.dir;
const read = (file: string) => JSON.parse(readFileSync(join(dir, file), "utf8"));
const config = read("posts.json");
const state = existsSync(join(dir, "state.json")) ? read("state.json") : { lastRun: {} };

const now = process.env.NOW ? new Date(process.env.NOW) : new Date();
const part = Object.fromEntries(
  new Intl.DateTimeFormat("en-US", { timeZone: config.timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short", hourCycle: "h23" })
    .formatToParts(now)
    .map((p) => [p.type, p.value]),
);
const today = `${part.year}-${part.month}-${part.day}`;
const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(part.weekday);
const nowSeconds = Number(part.hour) * 3600 + Number(part.minute) * 60 + Number(part.second);

const DAY = 86400;
let best = 7 * DAY;
if (config.live) {
  for (const post of config.posts) {
    if (!post.on) continue;
    const [h, m] = post.time.split(":").map(Number);
    const at = h * 3600 + m * 60;
    for (let offset = 0; offset < 8; offset++) {
      if (!post.days.includes((weekday + offset) % 7)) continue;
      const last = state.lastRun[post.id];
      if (post.gapDays && last && dayNumber(today) + offset - dayNumber(last) <= post.gapDays) continue;
      if (offset === 0) {
        if (state.lastRun[post.id] === today) continue;
        const late = nowSeconds - at;
        if (late >= 0 && late <= config.lateLimitMinutes * 60) { best = 0; break; }
        if (late > 0) continue;
      }
      best = Math.min(best, offset * DAY + at - nowSeconds);
      break;
    }
  }
}
console.log(Math.max(0, best));
function dayNumber(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
}
