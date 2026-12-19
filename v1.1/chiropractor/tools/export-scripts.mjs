/**
 * Export this build's receptionist scripts as markdown.
 *
 * Reads the single source of truth (src/specialty.mjs) and writes
 * docs/SCRIPTS.md: channel scripts, rule scripts with per-channel variants,
 * email templates and the safety boundary. Credential-free, no network.
 *
 * Run: npm run scripts:doc
 */
import { writeFile } from "node:fs/promises";
import { SPECIALTY } from "../src/specialty.mjs";

const lines = [];
const push = (...items) => lines.push(...items);

push(`# ${SPECIALTY.name} - Script Pack`, "");
push(`Field: **${SPECIALTY.verticalId}** | Default plan: **${SPECIALTY.defaultTier}** | On-call route: \`${SPECIALTY.onCallRoute}\``, "");
push(`> ${SPECIALTY.focus}`, "");
push("Generated from `src/specialty.mjs` by `tools/export-scripts.mjs`. Do not edit by hand.", "");

push("## Channel scripts", "");
for (const [channel, scripts] of Object.entries(SPECIALTY.scripts || {})) {
  push(`### ${channel}`, "");
  for (const [name, text] of Object.entries(scripts)) {
    push(`- **${name}**: ${text}`);
  }
  push("");
}

push("## Rule scripts", "");
for (const rule of SPECIALTY.rules || []) {
  push(`### \`${rule.id}\` (${rule.intent}, priority: ${rule.priority || "normal"})`, "");
  if (rule.replyByChannel) {
    for (const [channel, reply] of Object.entries(rule.replyByChannel)) {
      const text = typeof reply === "function" ? "(computed at runtime)" : reply;
      push(`- **${channel}**: ${text}`);
    }
  } else if (rule.reply) {
    push(typeof rule.reply === "function" ? "- **reply**: (computed at runtime)" : `- **reply**: ${rule.reply}`);
  }
  if (rule.routing) {
    const routing = typeof rule.routing === "function" ? rule.routing() : rule.routing;
    push(`- **routing**: route \`${routing.route}\`, priority \`${routing.priority}\`, fallback \`${routing.fallback}\``);
  }
  push("");
}

push("## Email templates", "");
for (const [template, content] of Object.entries(SPECIALTY.emailTemplates || {})) {
  push(`### ${template}`, "");
  push(`**Subject:** ${content.subject}`, "");
  push("```text", content.body, "```", "");
}

push("## Safety boundary", "");
push("- Urgent anatomical danger signs are routed to emergency services in the reply text; the receptionist never diagnoses or advises treatment.");
push("- No clinical facts are invented: answers come from the approved vertical pack, the rules above, and the tenant configuration.");
push("- Spoken and written replies keep the AI disclosure and consent language composed by the compliance layer.", "");

await writeFile(new URL("../docs/SCRIPTS.md", import.meta.url), `${lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd()}\n`, "utf8");
console.log("wrote docs/SCRIPTS.md");
