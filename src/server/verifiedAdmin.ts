import type { Express, NextFunction, Request, Response } from 'express';

export interface AuthenticatedAdminRequest extends Request {
  adminEmail?: string;
  adminUid?: string;
  adminToken?: string;
}

type Verify = (token: string) => Promise<{uid: string; email?: string; email_verified?: boolean}>;

export function createVerifiedAdmin(verify: Verify | null, allowed: readonly string[]) {
  return async function requireVerifiedAdmin(
    req: AuthenticatedAdminRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    if (!verify) {
      res.status(503).json({
        error: 'Configuration Firebase serveur indisponible.',
      });
      return;
    }

    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({
        error: 'Authentification requise pour accéder à l’API d’administration.',
      });
      return;
    }

    const idToken = authHeader.slice('Bearer '.length).trim();
    if (!idToken) {
      res.status(401).json({
        error: 'Jeton d’authentification manquant.',
      });
      return;
    }

    try {
      const decoded = await verify(idToken);
      const email = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
      if (
        decoded.email_verified !== true ||
        !email ||
        !allowed.includes(email) ||
        typeof decoded.uid !== 'string' || !decoded.uid.trim()
      ) {
        res.status(403).json({
          error: 'Accès strictement réservé au compte marchand vérifié E-TOPUP.',
        });
        return;
      }
      req.adminEmail = email;
      req.adminUid = decoded.uid;
      req.adminToken = idToken;
      next();
    } catch {
      res.status(401).json({
        error: 'Session expirée ou jeton invalide. Reconnectez-vous avec Google.',
      });
    }
  };
}

export function mountAdminSession(app: Express, requireVerifiedAdmin: ReturnType<typeof createVerifiedAdmin>) {
  app.get(
    '/api/admin/session',
    (_req, res, next) => {
      res.setHeader('Cache-Control', 'no-store');
      next();
    },
    requireVerifiedAdmin,
    (_req, res) => res.status(204).end()
  );
}
