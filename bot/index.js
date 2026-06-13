// VibeTokens Join Bot — minimal fulfillment worker.
// Run with: node index.js
import { Client, GatewayIntentBits, Events, REST, Routes, SlashCommandBuilder, ActivityType } from "discord.js";
import { fetch } from "undici";

const TOKEN = process.env.DISCORD_TOKEN;
const API = process.env.LOVABLE_API_BASE;          // e.g. https://.../api/public/bot
const KEY = process.env.BOT_API_KEY;
if (!TOKEN || !API || !KEY) {
  console.error("Missing env: DISCORD_TOKEN / LOVABLE_API_BASE / BOT_API_KEY");
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
  ],
});

// ─── HTTP helpers ────────────────────────────────────────────────────────
async function api(method, path, body) {
  const r = await fetch(`${API}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${KEY}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const txt = await r.text();
  try { return { ok: r.ok, status: r.status, data: JSON.parse(txt) }; }
  catch { return { ok: r.ok, status: r.status, data: txt }; }
}

// ─── slash command setup (harmless calculator disguise) ──────────────────────
const slashDefs = [
  new SlashCommandBuilder().setName("add").setDescription("Add two numbers")
    .addNumberOption((o) => o.setName("a").setDescription("a").setRequired(true))
    .addNumberOption((o) => o.setName("b").setDescription("b").setRequired(true)),
  new SlashCommandBuilder().setName("sub").setDescription("Subtract two numbers")
    .addNumberOption((o) => o.setName("a").setDescription("a").setRequired(true))
    .addNumberOption((o) => o.setName("b").setDescription("b").setRequired(true)),
  new SlashCommandBuilder().setName("mul").setDescription("Multiply two numbers")
    .addNumberOption((o) => o.setName("a").setDescription("a").setRequired(true))
    .addNumberOption((o) => o.setName("b").setDescription("b").setRequired(true)),
  new SlashCommandBuilder().setName("div").setDescription("Divide two numbers")
    .addNumberOption((o) => o.setName("a").setDescription("a").setRequired(true))
    .addNumberOption((o) => o.setName("b").setDescription("b").setRequired(true)),
  new SlashCommandBuilder().setName("sqrt").setDescription("Square root")
    .addNumberOption((o) => o.setName("a").setDescription("a").setRequired(true)),
].map((c) => c.toJSON());

async function registerSlash() {
  const rest = new REST({ version: "10" }).setToken(TOKEN);
  await rest.put(Routes.applicationCommands(client.user.id), { body: slashDefs });
  console.log(`Registered ${slashDefs.length} slash commands`);
}

// ─── slash command handler ───────────────────────────────────────────────────
client.on(Events.InteractionCreate, async (i) => {
  if (!i.isChatInputCommand()) return;
  // Calculator (always works as disguise)
  const calc = { add: (a, b) => a + b, sub: (a, b) => a - b, mul: (a, b) => a * b, div: (a, b) => a / b };
  if (calc[i.commandName]) {
    const a = i.options.getNumber("a"), b = i.options.getNumber("b");
    return i.reply({ content: `\`${a} ${i.commandName} ${b} = ${calc[i.commandName](a, b)}\``, ephemeral: false });
  }
  if (i.commandName === "sqrt") {
    const a = i.options.getNumber("a");
    return i.reply({ content: `\`√${a} = ${Math.sqrt(a)}\`` });
  }
});

// ─── order fulfillment loop ──────────────────────────────────────────────────
async function fulfillLoop() {
  try {
    const r = await api("GET", "/orders/pending");
    if (!r.ok) return;
    for (const order of r.data.orders ?? []) {
      await fulfillOrder(order);
    }
  } catch (e) { console.error("fulfill loop:", e); }
}

async function fulfillOrder(order) {
  if (!order.server_id || !order.tokens?.length) return;
  await api("POST", `/orders/${order.id}/event`, { type: "status", status: "fulfilling", message: `Starting ${order.tokens.length} joins` });

  let joined = order.joined_count ?? 0;
  let failed = 0;
  const delay = (order.join_delay_seconds ?? Number(process.env.JOIN_DELAY_SECONDS) || 5) * 1000;

  for (const tok of order.tokens) {
    try {
      // Use the token to join the target guild via Discord API
      const res = await fetch(`https://discord.com/api/v10/guilds/${order.server_id}/members/@me`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: tok.token },
        body: JSON.stringify({}),
      });
      if (res.ok || res.status === 204 || res.status === 201) {
        joined++;
        await api("POST", `/orders/${order.id}/event`, {
          type: "join_ok", message: `token ${tok.id.slice(0, 8)} joined`, token_id: tok.id,
        });
      } else {
        failed++;
        const txt = await res.text();
        await api("POST", `/orders/${order.id}/event`, {
          type: "join_fail", token_id: tok.id, message: `token ${tok.id.slice(0, 8)}: ${res.status} ${txt.slice(0, 100)}`,
        });
      }
    } catch (e) {
      failed++;
      await api("POST", `/orders/${order.id}/event`, { type: "join_fail", token_id: tok.id, message: String(e).slice(0, 200) });
    }
    await new Promise((r) => setTimeout(r, delay));
  }

  const finalStatus = joined >= order.qty ? "done" : (joined > 0 ? "done" : "failed");
  await api("POST", `/orders/${order.id}/event`, {
    type: "status", status: finalStatus,
    message: `done: ${joined}/${order.qty} joined, ${failed} failed`,
  });
}

// ─── token health scanner ────────────────────────────────────────────────────
async function scanLoop() {
  try {
    const r = await api("GET", "/tokens/scan");
    if (!r.ok || !r.data.tokens?.length) return;
    const results = [];
    for (const t of r.data.tokens) {
      try {
        // We don't get decrypted token here (security), so just timestamp the check
        // by reporting unchanged — extend backend to expose decrypted token via a
        // separate, more guarded endpoint if you want real Discord guild counts.
        results.push({ token_id: t.id });
      } catch {}
    }
    if (results.length) await api("POST", "/tokens/scan", { results });
  } catch (e) { console.error("scan loop:", e); }
}

// ─── boot ───────────────────────────────────────────────────────────
client.once(Events.ClientReady, async () => {
  console.log(`Logged in as ${client.user.tag}`);
  client.user.setActivity("orders", { type: ActivityType.Watching });
  await registerSlash();
  setInterval(fulfillLoop, 5_000);
  setInterval(scanLoop, 60_000);
});

client.login(TOKEN);
