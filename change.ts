// Applies a change picked in GitHub's "SKBT Control" form (Actions tab) to posts.json.
import { readFileSync, writeFileSync } from "node:fs";

const env = (name: string) => (process.env[name] ?? "").trim();
const keep = (value: string) => value === "" || value.startsWith("बदलाव नहीं");
const config = JSON.parse(readFileSync("posts.json", "utf8"));
const done: string[] = [];

const auto = env("AUTO");
if (!keep(auto)) {
  config.live = auto.startsWith("चालू");
  done.push(`ऑटो पोस्टिंग: ${config.live ? "चालू" : "बंद"}`);
}

const pick = env("POST");
const chosen = pick.startsWith("सभी") ? config.posts : config.posts.filter((p: any) => p.name === pick);
if (!chosen.length) throw new Error(`पोस्ट नहीं मिली: ${pick}`);

const places: Record<string, string> = { "Test चैनल": "test", "पब्लिक चैनल": "public", "VIP चैनल": "vip", "पब्लिक + VIP": "both" };
const where = env("WHERE");
const time = env("TIME");
if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error(`समय ऐसे लिखें: 09:00 या 21:30 (आपने लिखा: ${time})`);
if (time && chosen.length > 1) throw new Error("समय एक-एक पोस्ट का ही बदल सकते हैं, 'सभी पोस्ट' के साथ नहीं।");
const onOff = env("ON_OFF");

for (const post of chosen) {
  if (!keep(where)) { post.to = places[where]; done.push(`${post.name} → ${where}`); }
  if (time) { post.time = time; done.push(`${post.name} का समय → ${time}`); }
  if (!keep(onOff)) { post.on = onOff.startsWith("चालू"); done.push(`${post.name}: ${post.on ? "चालू" : "बंद"}`); }
}

writeFileSync("posts.json", JSON.stringify(config, null, 2) + "\n");
console.log(done.length ? done.join("\n") : "कोई बदलाव नहीं चुना गया");
console.log("\nअभी की सेटिंग:");
console.log(`ऑटो पोस्टिंग: ${config.live ? "चालू" : "बंद"}`);
const label = Object.fromEntries(Object.entries(places).map(([k, v]) => [v, k]));
for (const p of config.posts) console.log(`${p.on ? "✅" : "⛔"} ${p.time}  ${p.name}  → ${label[p.to] ?? p.to}`);
