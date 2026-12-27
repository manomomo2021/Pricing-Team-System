/**
 * 100% in-memory Telegram voice note transcription via Gemini (zero disk writes, Vercel safe).
 * Supports Arabic (incl. Egyptian dialect), English, and any other language natively.
 */

export async function downloadTelegramFileBase64(
  botToken: string,
  fileId: string
): Promise<{ base64: string; mimeType: string }> {
  const infoRes = await fetch(
    `https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(fileId)}`
  );
  if (!infoRes.ok) {
    throw new Error(`getFile failed: HTTP ${infoRes.status}`);
  }
  const info = (await infoRes.json()) as {
    ok: boolean;
    result?: { file_path?: string };
  };
  const filePath = info.result?.file_path;
  if (!info.ok || !filePath) {
    throw new Error("Telegram did not return file_path");
  }

  const fileRes = await fetch(`https://api.telegram.org/file/bot${botToken}/${filePath}`);
  if (!fileRes.ok) {
    throw new Error(`File download failed: HTTP ${fileRes.status}`);
  }
  const buf = Buffer.from(await fileRes.arrayBuffer());
  const low = filePath.toLowerCase();
  const mimeType = low.endsWith(".mp3")
    ? "audio/mp3"
    : low.endsWith(".wav")
      ? "audio/wav"
      : low.endsWith(".m4a")
        ? "audio/mp4"
        : "audio/ogg";
  return { base64: buf.toString("base64"), mimeType };
}

export async function transcribeAudioBase64WithGemini(
  base64: string,
  mimeType: string,
  hintPrompt?: string
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY not configured");
  }
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.0-flash";
  const instruction =
    hintPrompt ??
    "Transcribe this voice message accurately verbatim. It is a frozen food export request mentioning product names (e.g., broccoli, strawberry, okra, peas, carrots, corn, mango, cauliflower, artichoke, fava beans), pack weights (400g, 1kg, 2.5kg, bulk/10kg), customer names, and/or delivery terms (FOB, EXW/EX WORK, CFR, CIF). Return ONLY the transcribed text with no extra commentary.";

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: instruction },
            { inlineData: { mimeType, data: base64 } },
          ],
        },
      ],
      generationConfig: { temperature: 0.0 },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Gemini error HTTP ${res.status}: ${errText.slice(0, 180)}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? "";
}

export async function transcribeVoiceWithGemini(
  botToken: string,
  fileId: string,
  hintPrompt?: string
): Promise<string> {
  const { base64, mimeType } = await downloadTelegramFileBase64(botToken, fileId);
  return transcribeAudioBase64WithGemini(base64, mimeType, hintPrompt);
}
