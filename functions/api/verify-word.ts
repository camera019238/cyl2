type CpuDifficulty = 'aprendiz' | 'concursante' | 'maestro';

interface RackWordMatch {
  word: string;
  length: number;
  detail: string;
  category: 'base';
}

function normalizeSpanishWord(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[ÁÀÄÂ]/g, 'A')
    .replace(/[ÉÈËÊ]/g, 'E')
    .replace(/[ÍÌÏÎ]/g, 'I')
    .replace(/[ÓÒÖÔ]/g, 'O')
    .replace(/[ÚÙÜÛ]/g, 'U');
}

function canFormFromRack(word: string, rack: string[]): boolean {
  const pool = new Map<string, number>();
  for (const ch of rack) {
    const norm = normalizeSpanishWord(ch);
    pool.set(norm, (pool.get(norm) ?? 0) + 1);
  }
  for (const ch of word) {
    const rem = pool.get(ch) ?? 0;
    if (rem <= 0) return false;
    pool.set(ch, rem - 1);
  }
  return true;
}

function sanitizeRackSuggestions(rawList: unknown, rack: string[]): RackWordMatch[] {
  if (!Array.isArray(rawList) || rack.length === 0) return [];
  const seen = new Set<string>();
  const out: RackWordMatch[] = [];
  for (const item of rawList) {
    const rec = item as { word?: unknown; detail?: unknown };
    if (typeof rec?.word !== 'string') continue;
    const norm = normalizeSpanishWord(rec.word).replace(/[^A-ZÑ]/g, '');
    if (norm.length < 2 || norm.length > rack.length || seen.has(norm) || !canFormFromRack(norm, rack)) continue;
    seen.add(norm);
    out.push({
      word: norm,
      length: norm.length,
      detail: typeof rec.detail === 'string' && rec.detail.trim() ? rec.detail.trim() : 'palabra española verificada',
      category: 'base',
    });
  }
  return out.sort((a, b) => b.length - a.length || a.word.localeCompare(b.word, 'es'));
}

function pickCpuFromSuggestions(matches: RackWordMatch[], difficulty?: CpuDifficulty) {
  if (!difficulty) return undefined;
  if (matches.length === 0) return { word: '-', points: 0, detail: 'Sin palabra válida' };
  if (difficulty === 'maestro') {
    const best = matches[0];
    return { word: best.word, points: best.length, detail: best.detail };
  }
  if (difficulty === 'concursante') {
    const targetLen = Math.max(4, matches[0].length - (Math.random() < 0.6 ? 1 : 2));
    const pool = matches.filter((m) => m.length >= targetLen - 1 && m.length <= targetLen + 1);
    const pick = pool.length > 0 ? pool[Math.floor(Math.random() * pool.length)] : matches[Math.min(matches.length - 1, 2)];
    return { word: pick.word, points: pick.length, detail: pick.detail };
  }
  const mid = matches.filter((m) => m.length >= 3 && m.length <= 6);
  const pick = mid.length > 0 ? mid[Math.floor(Math.random() * mid.length)] : matches[matches.length - 1];
  return { word: pick.word, points: pick.length, detail: pick.detail };
}

export async function onRequestPost(context: {
  request: Request;
  env: { GEMINI_API_KEY?: string };
}): Promise<Response> {
  try {
    const body = (await context.request.json().catch(() => ({}))) as {
      word?: unknown;
      rackLetters?: unknown;
      includeSuggestions?: unknown;
      cpuDifficulty?: unknown;
    };
    if (typeof body.word !== 'string') {
      return Response.json({ error: 'Debes enviar una palabra de texto.' }, { status: 400 });
    }
    const rack = Array.isArray(body.rackLetters)
      ? body.rackLetters
          .filter((item): item is string => typeof item === 'string')
          .map((s) => normalizeSpanishWord(s))
          .filter((s) => /^[A-ZÑ]$/.test(s))
      : [];
    const wantRackWords = body.includeSuggestions === true && rack.length >= 2;
    const cpuDifficulty =
      body.cpuDifficulty === 'aprendiz' ||
      body.cpuDifficulty === 'concursante' ||
      body.cpuDifficulty === 'maestro'
        ? body.cpuDifficulty
        : undefined;

    // Se limpia la palabra (se quitan tildes) para la comparación estricta de letras
    const normalized = normalizeSpanishWord(body.word);
    if (normalized.length < 2 || normalized.length > 20 || !/^[A-ZÑ]+$/.test(normalized)) {
      return Response.json({
        ok: true,
        word: normalized,
        valid: false,
        reason: 'La palabra debe contener al menos 2 letras españolas válidas.',
      });
    }
    if (rack.length > 0 && !canFormFromRack(normalized, rack)) {
      return Response.json({
        ok: true,
        word: normalized,
        valid: false,
        reason: 'La palabra usa letras que no estaban disponibles en el atril.',
      });
    }
    const apiKey = context.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return Response.json(
        { error: 'Falta GEMINI_API_KEY en Cloudflare Pages (Settings > Environment variables).' },
        { status: 503 },
      );
    }

    // Se enfatiza en el prompt que la validación ignora tildes
    const prompt = wantRackWords
      ? `1) Verifica si la palabra española "${normalized}" es válida según las reglas del concurso Cifras y Letras. (Nota: Ignora si le faltan tildes).\n2) Además, a partir únicamente de estas ${rack.length} fichas disponibles [${rack.join(', ')}] (cada ficha puede usarse como máximo una vez), sugiere hasta 12 palabras españolas válidas reales sin usar acentos.`
      : `Verifica si la palabra española "${normalized}" es válida según las reglas del concurso Cifras y Letras. (Nota: Ignora totalmente las tildes, da por válida la palabra aunque no las lleve).`;

    const responseSchema = wantRackWords
      ? {
          type: 'OBJECT',
          properties: {
            valid: { type: 'BOOLEAN' },
            reason: { type: 'STRING' },
            suggestions: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  word: { type: 'STRING' },
                  detail: { type: 'STRING' },
                },
                required: ['word', 'detail'],
              },
            },
          },
          required: ['valid', 'reason', 'suggestions'],
        }
      : {
          type: 'OBJECT',
          properties: {
            valid: { type: 'BOOLEAN' },
            reason: { type: 'STRING' },
          },
          required: ['valid', 'reason'],
        };

    const resp = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite-preview:generateContent',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [
              {
                // INSTRUCCIÓN MODIFICADA: Se le ordena a Gemini explícitamente perdonar las tildes
                text: 'Eres el juez lingüístico oficial de Cifras y Letras España. Responde únicamente en JSON validando si la palabra existe en el español estándar (DRAE/RAE). IMPORTANTE: Las tildes/acentos no importan; valida la palabra como correcta incluso si se te envía sin tilde (ej: da por válida CAMION). Tu explicación ("reason") debe ir en español natural y ser breve (máximo 14 palabras).',
              },
            ],
          },
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema,
            thinkingConfig: { thinkingLevel: 'LOW' },
          },
        }),
      },
    );
    if (!resp.ok) {
      return Response.json({ error: `Gemini HTTP ${resp.status}` }, { status: 502 });
    }
    const data = (await resp.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const raw = (data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '').trim();
    const parsed = JSON.parse(raw) as { valid?: unknown; reason?: unknown; suggestions?: unknown };
    const bestWords = wantRackWords ? sanitizeRackSuggestions(parsed.suggestions, rack) : undefined;
    return Response.json(
      {
        ok: true,
        word: normalized,
        valid: Boolean(parsed.valid),
        reason:
          typeof parsed.reason === 'string' && parsed.reason.trim()
            ? parsed.reason.trim()
            : 'Verificación completada.',
        bestWords,
        cpuPlay: bestWords ? pickCpuFromSuggestions(bestWords, cpuDifficulty) : undefined,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error interno.';
    return Response.json({ error: msg }, { status: 500 });
  }
}
