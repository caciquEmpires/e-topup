import { json, type Express, type Request, type Response, type NextFunction, type RequestHandler, type ErrorRequestHandler } from 'express';
import { normalizeScanResult } from '../utils/catalogParser.ts';
import { detectImageMime, estimateBase64Bytes, MAX_SCAN_IMAGE_BYTES } from '../utils/imageGuard.ts';
import { classifyScanFailure } from '../utils/scanResilience.ts';
import { createRateLimiter } from '../utils/rateLimit.ts';
import type { AuthenticatedAdminRequest } from './verifiedAdmin.ts';

type Analyze = (data: string, mime: string) => Promise<string | null>;

export function mountSupplierScan(app: Express, admin: RequestHandler, analyze: Analyze, now = Date.now) {
  const minute = createRateLimiter({windowMs: 60_000, max: 4});
  const day = createRateLimiter({windowMs: 86_400_000, max: 150});
  const bodyError: ErrorRequestHandler = (error, _req, res, _next) => {
    const large = error.status === 413;
    res.status(large ? 413 : 400).json({error: large ? 'Image trop volumineuse.' : 'Requête invalide.'});
  };
  app.post('/api/scan-supplier-screenshot',
    (_req: Request,res: Response,next: NextFunction) => { res.set('Cache-Control','no-store'); next(); },
    admin,
    json({limit:'8mb'}),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      const uid = req.adminUid;
      if (!uid) return void res.sendStatus(403);
      const time = now();
      const retry = Math.max(minute.retryAfterSeconds(uid,time),day.retryAfterSeconds(uid,time));
      if (retry) {
        res.set('Retry-After',String(retry));
        return void res.status(429).json({error:'Trop de scans. Patientez avant de réessayer.'});
      }
      minute.consume(uid,time);
      day.consume(uid,time);
      const input = req.body?.imageBase64;
      if (typeof input !== 'string' || !input) {
        return void res.status(400).json({error:'Aucune image valide fournie.'});
      }
      const data = input.trim().replace(/^data:image\/(?:png|jpe?g);base64,/i,'');
      if (estimateBase64Bytes(data) > MAX_SCAN_IMAGE_BYTES) {
        return void res.status(413).json({error:'Image trop volumineuse (6 Mo maximum).'});
      }
      const mime = data.includes(':') ? null : detectImageMime(data);
      if (!mime) return void res.status(400).json({error:'Le fichier doit être une image PNG ou JPEG valide.'});
      try {
        const text = await analyze(data,mime);
        if (text === null) {
          return void res.status(503).json({error:'Clé API Gemini non configurée côté serveur.'});
        }
        const result = JSON.parse(text);
        if (!result || typeof result !== 'object' || Array.isArray(result)) throw Error('Invalid scan');
        res.json(normalizeScanResult(result));
      } catch (error) {
        // Provider exceptions may contain card codes, image data or credentials.
        const failure = classifyScanFailure(error);
        res.status(failure.status).json({error:failure.userMessage});
      }
    },
    bodyError
  );
}
