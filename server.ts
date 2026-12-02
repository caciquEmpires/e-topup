import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { classifyScanFailure, runHedgedModelCall } from './src/utils/scanResilience.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const SCAN_SYSTEM_INSTRUCTION = `Assistant OCR strict pour captures d'écran de fournisseurs de cartes cadeaux numériques (HEXZ Distribution, Reloadly, Bitrefill, etc.).
RÈGLES :
- Extrais uniquement les champs clairement visibles sur l'image ; retourne null si absent, coupé ou illisible.
- N'invente jamais de code, prix, référence, quantité ou région.
- Convertis les prix à virgule (ex: "4,8640 US$") en nombre décimal (4.864).
- Conserve le libellé/code pays visible pour la région (ex: "US (Estados Unidos)").
- Extrais le code/PIN visible dans Códigos/PIN dans "giftCardCode", sinon null.
- Liste les champs ambigus dans "uncertainFields" et rédige "confidenceNotes" en français (1-2 phrases).`;

function sanitizeScanResponse(raw: Record<string, unknown>) {
  const cleanStr = (v: unknown): string | null => {
    if (typeof v !== 'string') return null;
    const t = v.trim();
    return t.length > 0 ? t : null;
  };
  const cleanNum = (v: unknown): number | null => {
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return v;
    if (typeof v === 'string') {
      const normalized = v.trim().replace(',', '.');
      if (!normalized) return null;
      const n = Number(normalized);
      return Number.isFinite(n) && n >= 0 ? n : null;
    }
    return null;
  };

  const labels: Array<[string, string]> = [
    ['brand', 'Marque'],
    ['productName', 'Nom du produit'],
    ['faceValue', 'Valeur faciale'],
    ['currency', 'Devise'],
    ['region', 'Région'],
    ['quantity', 'Quantité'],
    ['giftCardCode', 'Code / PIN carte cadeau'],
    ['supplierPurchasePrice', "Prix d'achat fournisseur"],
    ['supplierOrderRef', 'Référence commande fournisseur'],
    ['supplierOrderDate', 'Date de commande fournisseur'],
    ['supplierOrderStatus', 'Statut commande fournisseur'],
  ];

  const quantityRaw = cleanNum(raw.quantity);
  const result = {
    brand: cleanStr(raw.brand),
    productName: cleanStr(raw.productName),
    faceValue: cleanNum(raw.faceValue),
    currency: cleanStr(raw.currency),
    region: cleanStr(raw.region),
    quantity: quantityRaw !== null && quantityRaw >= 1 ? Math.round(quantityRaw) : null,
    giftCardCode: cleanStr(raw.giftCardCode),
    supplierPurchasePrice: cleanNum(raw.supplierPurchasePrice),
    supplierOrderRef: cleanStr(raw.supplierOrderRef),
    supplierOrderDate: cleanStr(raw.supplierOrderDate),
    supplierOrderStatus: cleanStr(raw.supplierOrderStatus),
    uncertainFields: Array.isArray(raw.uncertainFields)
      ? raw.uncertainFields.filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
      : [],
    missingFields: [] as string[],
    confidenceNotes: cleanStr(raw.confidenceNotes) ?? '',
  };

  for (const [key, label] of labels) {
    if ((result as Record<string, unknown>)[key] === null) {
      result.missingFields.push(label);
    }
  }

  return result;
}

const SCAN_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    brand: { type: Type.STRING, nullable: true },
    productName: { type: Type.STRING, nullable: true },
    faceValue: { type: Type.NUMBER, nullable: true },
    currency: { type: Type.STRING, nullable: true },
    region: { type: Type.STRING, nullable: true },
    quantity: { type: Type.INTEGER, nullable: true },
    giftCardCode: { type: Type.STRING, nullable: true },
    supplierPurchasePrice: { type: Type.NUMBER, nullable: true },
    supplierOrderRef: { type: Type.STRING, nullable: true },
    supplierOrderDate: { type: Type.STRING, nullable: true },
    supplierOrderStatus: { type: Type.STRING, nullable: true },
    uncertainFields: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    confidenceNotes: { type: Type.STRING },
  },
  required: ['uncertainFields', 'confidenceNotes'],
};

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/scan-supplier-screenshot', async (req: Request, res: Response) => {
    try {
      const { imageBase64, mimeType } = req.body as {
        imageBase64?: string;
        mimeType?: string;
      };

      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ error: 'Aucune image valide fournie.' });
        return;
      }

      const allowedMimes = ['image/png', 'image/jpeg', 'image/jpg'];
      const resolvedMime =
        typeof mimeType === 'string' && allowedMimes.includes(mimeType.toLowerCase())
          ? mimeType.toLowerCase() === 'image/jpg'
            ? 'image/jpeg'
            : mimeType.toLowerCase()
          : 'image/png';

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        res.status(503).json({
          error:
            "Clé API Gemini non configurée côté serveur. Vérifiez votre panneau Settings > Secrets.",
        });
        return;
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          timeout: 20000,
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z+]+;base64,/, '');

      const callModel = async (
        model: string,
        thinkingLevel: ThinkingLevel,
        abortSignal: AbortSignal
      ) => {
        const response = await ai.models.generateContent({
          model,
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: resolvedMime,
                  data: cleanBase64,
                },
              },
              {
                text: "Extrais uniquement les champs visibles de carte cadeau ou de commande depuis cette capture fournisseur.",
              },
            ],
          },
          config: {
            abortSignal,
            systemInstruction: SCAN_SYSTEM_INSTRUCTION,
            thinkingConfig: { thinkingLevel },
            responseMimeType: 'application/json',
            responseSchema: SCAN_RESPONSE_SCHEMA,
          },
        });
        return response.text;
      };

      // Launch primary gemini-4-hydrogen immediately; if it stalls >6.5s or hits a transient
      // 503/429 error, hedge in parallel with fast gemini-3.1-flash-lite within a 22s total cap.
      const rawText = (
        await runHedgedModelCall(
          (signal) => callModel('gemini-4-hydrogen', ThinkingLevel.LOW, signal),
          (signal) => callModel('gemini-3.1-flash-lite', ThinkingLevel.MINIMAL, signal),
          { hedgeAfterMs: 6500, totalTimeoutMs: 22000 }
        )
      ).trim();

      const parsed = JSON.parse(rawText || '{}') as Record<string, unknown>;
      const sanitized = sanitizeScanResponse(parsed);
      res.json(sanitized);
    } catch (error) {
      const classified = classifyScanFailure(error);
      if (classified.isExpectedUpstream) {
        console.warn(`[scan-ocr] Service amont indisponible (${classified.status}): ${classified.reason}`);
      } else {
        console.error('Erreur interne lors du scan fournisseur:', error);
      }
      res.status(classified.status).json({ error: classified.userMessage });
    }
  });

  // Ensure any unknown /api/* route returns JSON instead of HTML SPA fallback
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Point de terminaison API introuvable.' });
  });

  // Express JSON error middleware (catches PayloadTooLargeError 413, bad JSON 400, etc.)
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api')) {
      const e = err as { type?: string; status?: number; message?: string };
      if (e?.type === 'entity.too.large' || e?.status === 413) {
        res.status(413).json({
          error: "L'image envoyée est trop volumineuse. Réduisez sa taille ou réessayez.",
        });
        return;
      }
      res.status(e?.status && e.status >= 400 ? e.status : 500).json({
        error: "Erreur de traitement de la requête d'analyse.",
      });
      return;
    }
    next(err);
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build introuvable.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`E-TOPUP server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
