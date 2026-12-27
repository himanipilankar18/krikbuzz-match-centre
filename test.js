import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: "AQ.Ab8RN6KBxNsY06L_YeKZhvcwoTJvedaTdqpk1mOkrAjMLVsDyg" });

async function main() {
  const interaction = await ai.interactions.create({
    model: "gemini-helium",
    input: "Explain how AI works in a few words",
  });
  console.log(interaction.output_text);
}

await main();