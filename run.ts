// Posts the day's SKBT posts to Telegram. GitHub runs this from .github/workflows/keeper.yml,
// so it works while the user's computer is off.
//   MODE=schedule  send what is due now, once a day each, and remember it in state.json
//   MODE=test      send one of each kind to the test channel only, remember nothing
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

type Post = { id: string; name: string; on: boolean; to: string; time: string; days: number[]; gapDays?: number; type: "text" | "poll"; photos?: string; texts?: string[] };
type Config = { live: boolean; timezone: string; lateLimitMinutes: number; videoShare: number; channels: Record<string, string>; posts: Post[] };
type State = { lastRun: Record<string, string>; next: Record<string, number>; videoNext: number; usedPolls: string[]; log: string[] };

const dir = import.meta.dir;
const read = (file: string) => JSON.parse(readFileSync(join(dir, file), "utf8"));
const config: Config = read("posts.json");
const polls: { question: string; options: string[] }[] = read("polls.json");
const statePath = join(dir, "state.json");
const state: State = existsSync(statePath) ? read("state.json") : { lastRun: {}, next: {}, videoNext: 0, usedPolls: [], log: [] };
const saveState = () => writeFileSync(statePath, JSON.stringify(state, null, 2) + "\n");
const mode = process.env.MODE === "test" ? "test" : "schedule";
const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
if (!token) throw new Error("TELEGRAM_BOT_TOKEN secret is not set");

const pollKey = (question: string) => question.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");
const files = (folder: string, pattern: RegExp) => {
  const path = join(dir, "media", folder);
  return existsSync(path)
    ? readdirSync(path).filter((file) => pattern.test(file)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map((file) => join(path, file))
    : [];
};
const videos = files("videos", /\.mp4$/i);

async function api(method: string, body: Record<string, unknown> | FormData) {
  let answer: any;
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      ...(body instanceof FormData ? { body } : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(180_000),
    });
    answer = await response.json();
  } catch {
    throw new Error("no answer from Telegram"); // The real error can contain the URL, which contains the token.
  }
  if (!answer.ok) throw new Error(String(answer.description));
}

async function sendMedia(chat_id: string, caption: string, kind: "video" | "photo", file: string) {
  const form = new FormData();
  form.set("chat_id", chat_id);
  form.set("caption", caption);
  form.set(kind, Bun.file(file), basename(file));
  if (kind === "video") {
    form.set("supports_streaming", "true");
    form.set("width", "720");
    form.set("height", "1280");
  }
  await api(kind === "video" ? "sendVideo" : "sendPhoto", form);
}

// Mostly videos; now and then the post's own photo.
function pickMedia(post: Post, index: number, forceKind?: "video" | "photo"): { kind: "video" | "photo"; file: string } | null {
  const photos = post.photos ? files(post.photos, /\.(png|jpe?g)$/i) : [];
  const usePhoto = forceKind ? forceKind === "photo" : Math.random() >= config.videoShare;
  if (photos.length && (usePhoto || !videos.length)) return { kind: "photo", file: photos[index % photos.length] };
  if (videos.length) return { kind: "video", file: videos[state.videoNext++ % videos.length] };
  return null;
}

const targets = (to: string) => (mode === "test" ? ["test"] : to === "both" ? ["public", "vip"] : [to]);
let failures = 0;
function note(line: string, ok = true) {
  if (!ok) failures++;
  console.log(`${ok ? "OK " : "ERR"} ${line}`);
  if (mode === "schedule") state.log = [`${new Date().toISOString()} ${ok ? "OK" : "ERR"} ${line}`, ...state.log].slice(0, 200);
}

async function run(post: Post, forceKind?: "video" | "photo") {
  if (post.type === "poll") {
    const poll = polls.find((p) => !state.usedPolls.includes(pollKey(p.question)));
    if (!poll) return note(`${post.name}: no new polls left`, false);
    // Polls sent only to the test channel stay unused, so the real channels still get them later.
    if (mode === "schedule" && targets(post.to).some((name) => name !== "test")) {
      state.usedPolls.push(pollKey(poll.question)); // Saved first, so a poll is never sent twice.
      saveState();
    }
    for (const name of targets(post.to)) {
      try {
        await api("sendPoll", { chat_id: config.channels[name], question: poll.question, options: poll.options.map((text) => ({ text })), is_anonymous: true });
        note(`${post.name} → ${name}: ${poll.question}`);
      } catch (error) {
        note(`${post.name} → ${name}: ${(error as Error).message}`, false);
      }
    }
    return;
  }
  const texts = post.texts ?? [];
  const index = mode === "test" ? 0 : (state.next[post.id] ?? 0) % texts.length;
  if (mode === "schedule") state.next[post.id] = index + 1;
  const media = pickMedia(post, index, forceKind);
  saveState();
  for (const name of targets(post.to)) {
    try {
      if (media) await sendMedia(config.channels[name], texts[index], media.kind, media.file);
      else await api("sendMessage", { chat_id: config.channels[name], text: texts[index] });
      note(`${post.name} → ${name} (${media ? `${media.kind} ${basename(media.file)}` : "text"})`);
    } catch (error) {
      note(`${post.name} → ${name}: ${(error as Error).message}`, false);
    }
  }
}

function localNow() {
  const now = process.env.NOW ? new Date(process.env.NOW) : new Date();
  const part = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: config.timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return { day: `${part.year}-${part.month}-${part.day}`, weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(part.weekday), minutes: Number(part.hour) * 60 + Number(part.minute) };
}

if (mode === "test") {
  let photoShown = false;
  for (const post of config.posts) {
    await run(post, post.type === "text" && post.photos && !photoShown ? ((photoShown = true), "photo") : "video");
  }
} else if (!config.live) {
  console.log("posts.json has live: false, so nothing is sent.");
} else {
  const now = localNow();
  for (const post of config.posts) {
    const [hours, minutes] = post.time.split(":").map(Number);
    const late = now.minutes - (hours * 60 + minutes);
    if (!post.on || !post.days.includes(now.weekday) || late < 0 || late > config.lateLimitMinutes) continue;
    if (state.lastRun[post.id] === now.day) continue;
    // gapDays: 1 means a day off after each post (every other day).
    if (post.gapDays && state.lastRun[post.id] && dayNumber(now.day) - dayNumber(state.lastRun[post.id]) <= post.gapDays) continue;
    state.lastRun[post.id] = now.day;
    saveState();
    await run(post);
  }
  saveState();
}
if (failures) process.exit(1);
function dayNumber(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
}
