// Shows whether the bot can post in each channel. Prints no secrets.
import { readFileSync } from "node:fs";

const token = process.env.TELEGRAM_BOT_TOKEN ?? "";
const config = JSON.parse(readFileSync("posts.json", "utf8"));
const botId = Number(token.split(":")[0]);
for (const [name, chat] of Object.entries(config.channels)) {
  try {
    const r: any = await (await fetch(`https://api.telegram.org/bot${token}/getChatMember?chat_id=${chat}&user_id=${botId}`)).json();
    const m = r.result;
    const ok = m && (m.status === "creator" || (m.status === "administrator" && m.can_post_messages));
    console.log(`${ok ? "OK " : "NO "} ${name}: ${m ? m.status + (m.status === "administrator" ? ` (post messages: ${m.can_post_messages})` : "") : r.description}`);
  } catch {
    console.log(`ERR ${name}: no answer from Telegram`);
  }
}

// Channels the bot was recently added to (helps find a wrong channel id).
try {
  const u: any = await (await fetch(`https://api.telegram.org/bot${token}/getUpdates?allowed_updates=["my_chat_member"]`)).json();
  const seen = new Map<string, string>();
  for (const x of u.result ?? []) {
    const m = x.my_chat_member;
    if (m) seen.set(String(m.chat.id), `${m.chat.title} -> ${m.new_chat_member.status}`);
  }
  if (!u.ok) console.log(`updates: ${u.description}`);
  for (const [id, s] of seen) console.log(`seen ${id}: ${s}`);
  if (u.ok && !seen.size) console.log("seen: none");
} catch {}
