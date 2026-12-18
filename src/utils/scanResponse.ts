import type { ScanExtractionResult } from '../types/receipt';
import { normalizeScanResult } from './catalogParser.ts';

export function parseScanApiResponse(
  ok: boolean,
  status: number,
  rawText: string,
  contentType: string | null
): { ok: true; data: ScanExtractionResult } | { ok: false; error: string } {
  const trimmed = rawText.trim();
  const looksLikeHtml =
    /^<!doctype/i.test(trimmed) ||
    /^<html/i.test(trimmed) ||
    (contentType ? contentType.toLowerCase().includes('text/html') : false);

  if (looksLikeHtml) {
    if (status === 413) {
      return {
        ok: false,
        error:
          "L'image est trop volumineuse pour être transmise. Réduisez sa taille ou importez une capture plus légère.",
      };
    }
    return {
      ok: false,
      error:
        "Le service d'analyse OCR a expiré ou est momentanément saturé. Veuillez réessayer dans quelques secondes.",
    };
  }

  let parsed: Record<string, unknown> | null = null;
  if (trimmed) {
    try {
      parsed = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      return {
        ok: false,
        error:
          "Réponse inattendue du serveur d'analyse. Réessayez dans un instant.",
      };
    }
  }

  if (!ok) {
    const serverMsg =
      parsed && typeof parsed.error === 'string' && parsed.error.trim()
        ? parsed.error.trim()
        : `Erreur serveur (${status}) lors de l'analyse de la capture.`;
    return { ok: false, error: serverMsg };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      error: "Aucune donnée reçue du service d'analyse.",
    };
  }

  return {
    ok: true,
    data: normalizeScanResult(parsed as Partial<ScanExtractionResult>),
  };
}
