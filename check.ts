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
