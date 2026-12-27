import { readFileSync } from "node:fs";

const raw = readFileSync(".env", "utf8");
const lines = raw.split(/\r?\n/).filter((line) => line.trim() && !line.trim().startsWith("#"));
const keys = ["GEMINI_API_KEY", "GEMINI_MODEL", "GROQ_API_KEY", "GROQ_MODEL", "OPENROUTER_API_KEY", "OPENAI_API_KEY", "LOVABLE_API_KEY"];
const report = {};
for (const key of keys) {
  const line = lines.find((item) => item.startsWith(`${key}=`));
  if (!line) {
    report[key] = "absent";
    continue;
  }
  const value = line.slice(key.length + 1).trim().replace(/^["']|["']$/g, "");
  report[key] = value ? `set length ${value.length}` : "empty";
}
console.log(JSON.stringify(report, null, 2));
