import QRCode from 'qrcode';
import type { GiftCardOrderForm } from '../types/receipt';
import { computeOrderTotals, formatMoney, getStatusVisual, roundMoney } from './orderMath';
import { resolveReceiptCategoryLabel } from './receiptCategory';
import { encodeWalletQrUrl } from './walletQr';

export interface ReceiptPngExportOptions {
  categoryLabel?: string;
  discountAmount?: number;
  promoCode?: string;
  paymentMethodLabel?: string;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapNoteText(text: string, maxCharsPerLine = 68): string[] {
  const result: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (candidate.length <= maxCharsPerLine) {
        current = candidate;
      } else {
        if (current) result.push(current);
        current = word.slice(0, maxCharsPerLine);
      }
    }
    if (current) result.push(current);
  }
  return result.slice(0, 4);
}

/**
 * Generates and downloads a crisp 2x PNG electronic receipt using native HTML5 Canvas.
 * Embeds the official E-TOPUP logo, dynamic storefront category header, PIN panel (when enabled), and a real scannable E-Wallet QR code.
 */
export async function downloadReceiptAsPng(
  form: GiftCardOrderForm,
  dateLabel: string,
  options?: ReceiptPngExportOptions
): Promise<void> {
  const categoryLabel =
    options?.categoryLabel?.trim() ||
    resolveReceiptCategoryLabel({
      category: form.category,
      catalogItemId: form.catalogItemId,
      brand: form.brand,
      productName: form.productName,
    });
  const discountAmount = Math.max(0, options?.discountAmount ?? 0);
  const promoCode = options?.promoCode?.trim() || '';
  const paymentMethodDisplay = options?.paymentMethodLabel?.trim() || form.paymentMethod;

  const hasCodePanel = Boolean(form.receiptOptions.showGiftCardCode && form.giftCardCode.trim());
  const noteLines = form.note.trim() ? wrapNoteText(form.note.trim(), 68) : [];
  const noteExtraHeight = noteLines.length > 0 ? 34 + noteLines.length * 20 : 0;
  const discountExtraHeight = discountAmount > 0 ? 28 : 0;
  const width = 920;
  const height = (hasCodePanel ? 1440 : 1330) + noteExtraHeight + discountExtraHeight;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const totals = computeOrderTotals({
    quantity: form.quantity,
    unitSellingPrice: form.unitSellingPrice,
    extraFees: form.extraFees,
    supplierPurchasePrice: form.supplierPurchasePrice,
    saleCurrency: form.saleCurrency,
  });
  const finalTotal = Math.max(0, roundMoney(totals.totalAmount - discountAmount));
  const statusVis = getStatusVisual(form.paymentStatus);

  const walletUrl = encodeWalletQrUrl(form);
  const [logoImg, qrDataUrl] = await Promise.all([
    loadImage('/assets/aistudio/-topup_e251e601.png'),
    QRCode.toDataURL(walletUrl, {
      width: 220,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#09090b', light: '#ffffff' },
    }).catch(() => ''),
  ]);
  const qrImg = qrDataUrl ? await loadImage(qrDataUrl) : null;

  // Outer dark backdrop
  ctx.fillStyle = '#09090b';
  ctx.fillRect(0, 0, width, height);

  // Receipt paper card
  const pad = 40;
  const cardW = width - pad * 2;
  const cardH = height - pad * 2;
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, pad, pad, cardW, cardH, 16);
  ctx.fill();

  // Header obsidian block
  ctx.fillStyle = '#0d0e12';
  roundRectTop(ctx, pad, pad, cardW, 182, 16);
  ctx.fill();

  // Gold top accent rule
  ctx.fillStyle = '#d4af37';
  ctx.fillRect(pad, pad + 180, cardW, 4);

  const headerSubtitle = `Reçu électronique : ${categoryLabel}`;

  // Official E-TOPUP Logo in header
  if (logoImg && logoImg.naturalWidth > 0) {
    const targetH = 44;
    const targetW = Math.min(220, (logoImg.naturalWidth / logoImg.naturalHeight) * targetH);
    ctx.drawImage(logoImg, pad + 36, pad + 34, targetW, targetH);
    ctx.fillStyle = '#d4af37';
    ctx.font = '600 14px DM Sans, sans-serif';
    ctx.fillText(headerSubtitle, pad + 36, pad + 98);
  } else {
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 28px Outfit, sans-serif';
    ctx.fillText('e-topup', pad + 36, pad + 66);
    ctx.fillStyle = '#d4af37';
    ctx.font = '600 14px DM Sans, sans-serif';
    ctx.fillText(headerSubtitle, pad + 36, pad + 92);
  }

  // Receipt number & date on right of header
  ctx.textAlign = 'right';
  ctx.fillStyle = '#a1a1aa';
  ctx.font = '500 13px DM Sans, sans-serif';
  ctx.fillText('N° DE REÇU', width - pad - 36, pad + 52);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 18px "JetBrains Mono", monospace';
  ctx.fillText(form.receiptNumber, width - pad - 36, pad + 78);
  ctx.fillStyle = '#a1a1aa';
  ctx.font = '400 13px DM Sans, sans-serif';
  ctx.fillText(dateLabel, width - pad - 36, pad + 102);

  // Status badge inside header bottom-left
  ctx.textAlign = 'left';
  const badgeW = 190;
  const badgeH = 30;
  ctx.fillStyle = statusVis.receiptBgColor;
  roundRect(ctx, pad + 36, pad + 128, badgeW, badgeH, 6);
  ctx.fill();
  ctx.strokeStyle = statusVis.receiptBorderColor;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = statusVis.receiptTextColor;
  ctx.font = '700 13px "JetBrains Mono", monospace';
  ctx.fillText(`STATUT : ${form.paymentStatus}`, pad + 48, pad + 148);

  let y = pad + 226;
  const leftX = pad + 40;
  const rightX = width - pad - 40;

  // Section 1: Client
  ctx.fillStyle = '#71717a';
  ctx.font = '700 12px DM Sans, sans-serif';
  ctx.fillText('INFORMATIONS CLIENT', leftX, y);
  y += 26;

  drawKeyValue(ctx, leftX, rightX, y, 'Client', form.customerName || '—');
  y += 28;
  if (form.receiptOptions.showWhatsappContact && form.customerWhatsapp.trim()) {
    drawKeyValue(ctx, leftX, rightX, y, 'WhatsApp', form.customerWhatsapp.trim());
    y += 28;
  }
  if (form.customerEmail.trim()) {
    drawKeyValue(ctx, leftX, rightX, y, 'Email', form.customerEmail.trim());
    y += 28;
  }
  if (form.customerOrderId.trim()) {
    drawKeyValue(ctx, leftX, rightX, y, 'ID Commande client', form.customerOrderId.trim());
    y += 28;
  }

  y += 8;
  drawDivider(ctx, leftX, rightX, y);
  y += 30;

  // Section 2: Digital Product Details
  ctx.fillStyle = '#71717a';
  ctx.font = '700 12px DM Sans, sans-serif';
  ctx.fillText('DÉTAILS DU PRODUIT NUMÉRIQUE', leftX, y);
  y += 26;

  drawKeyValue(ctx, leftX, rightX, y, 'Catégorie', categoryLabel);
  y += 28;
  drawKeyValue(ctx, leftX, rightX, y, 'Plateforme / Marque', form.brand || '—');
  y += 28;
  drawKeyValue(ctx, leftX, rightX, y, 'Produit', form.productName || '—');
  y += 28;
  if (form.faceValue.trim()) {
    drawKeyValue(ctx, leftX, rightX, y, 'Valeur faciale', `${form.faceValue.trim()} ${form.currency}`);
    y += 28;
  }
  drawKeyValue(ctx, leftX, rightX, y, 'Région / Validité', form.region || '—');
  y += 28;
  drawKeyValue(ctx, leftX, rightX, y, 'Quantité', String(totals.quantity));
  y += 28;

  if (form.receiptOptions.showUnitBreakdown) {
    drawKeyValue(
      ctx,
      leftX,
      rightX,
      y,
      'Prix unitaire',
      formatMoney(totals.unitSellingPrice, form.saleCurrency)
    );
    y += 28;
    drawKeyValue(
      ctx,
      leftX,
      rightX,
      y,
      'Sous-total',
      formatMoney(totals.subtotal, form.saleCurrency)
    );
    y += 28;
  }

  if (totals.extraFees > 0) {
    drawKeyValue(
      ctx,
      leftX,
      rightX,
      y,
      'Frais supplémentaires',
      formatMoney(totals.extraFees, form.saleCurrency)
    );
    y += 28;
  }

  if (discountAmount > 0) {
    drawKeyValue(
      ctx,
      leftX,
      rightX,
      y,
      promoCode ? `Remise promo (${promoCode})` : 'Remise promo',
      `-${formatMoney(discountAmount, form.saleCurrency)}`
    );
    y += 28;
  }

  y += 8;
  // Total Highlight Box
  ctx.fillStyle = '#0d0e12';
  roundRect(ctx, leftX, y, rightX - leftX, 64, 10);
  ctx.fill();
  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#d4af37';
  ctx.font = '700 14px DM Sans, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('TOTAL FACTURÉ', leftX + 20, y + 38);

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 26px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(formatMoney(finalTotal, form.saleCurrency), rightX - 20, y + 41);

  y += 86;
  ctx.textAlign = 'left';

  // Activation Code / PIN Box (when visible)
  if (hasCodePanel) {
    ctx.fillStyle = '#fffbeb';
    roundRect(ctx, leftX, y, rightX - leftX, 82, 10);
    ctx.fill();
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#92400e';
    ctx.font = '700 11px DM Sans, sans-serif';
    ctx.fillText("CODE D'ACTIVATION / PIN", leftX + 18, y + 26);

    ctx.fillStyle = '#09090b';
    ctx.font = '700 22px "JetBrains Mono", monospace';
    ctx.fillText(form.giftCardCode.trim(), leftX + 18, y + 58);
    y += 104;
  }

  // Section 3: Paiement
  ctx.fillStyle = '#71717a';
  ctx.font = '700 12px DM Sans, sans-serif';
  ctx.fillText('PAIEMENT & RÉFÉRENCES', leftX, y);
  y += 26;

  drawKeyValue(ctx, leftX, rightX, y, 'Moyen de paiement', paymentMethodDisplay);
  y += 28;
  if (form.paymentReference.trim()) {
    drawKeyValue(ctx, leftX, rightX, y, 'Référence paiement', form.paymentReference.trim());
    y += 28;
  }
  if (form.receiptOptions.showSupplierRef && form.supplierOrderRef.trim()) {
    drawKeyValue(ctx, leftX, rightX, y, 'Réf. fournisseur', form.supplierOrderRef.trim());
    y += 28;
  }
  if (noteLines.length > 0) {
    y += 4;
    const noteBoxH = 26 + noteLines.length * 20;
    ctx.fillStyle = '#fafafa';
    roundRect(ctx, leftX, y, rightX - leftX, noteBoxH, 8);
    ctx.fill();
    ctx.strokeStyle = '#e4e4e7';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#18181b';
    ctx.font = '700 13px DM Sans, sans-serif';
    ctx.fillText('Note :', leftX + 14, y + 20);

    ctx.fillStyle = '#3f3f46';
    ctx.font = '400 13px DM Sans, sans-serif';
    noteLines.forEach((line, idx) => {
      const textX = idx === 0 ? leftX + 58 : leftX + 14;
      ctx.fillText(line, textX, y + 20 + idx * 20);
    });
    y += noteBoxH + 12;
  }

  // Footer with QR E-Wallet block
  const footerY = height - pad - 210;
  drawDivider(ctx, leftX, rightX, footerY);

  if (qrImg) {
    const qrSize = 112;
    const qrX = leftX;
    const qrY = footerY + 20;
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, qrX, qrY, qrSize + 12, qrSize + 12, 8);
    ctx.fill();
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.drawImage(qrImg, qrX + 6, qrY + 6, qrSize, qrSize);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#09090b';
    ctx.font = '700 13px DM Sans, sans-serif';
    ctx.fillText('QR E-WALLET E-TOPUP', qrX + qrSize + 28, qrY + 30);
    ctx.fillStyle = '#52525b';
    ctx.font = '400 12px DM Sans, sans-serif';
    ctx.fillText(
      'Scannez ce QR Code pour enregistrer ce produit',
      qrX + qrSize + 28,
      qrY + 52
    );
    ctx.fillText(
      hasCodePanel ? 'et son code directement dans votre E-Wallet.' : 'directement dans votre E-Wallet.',
      qrX + qrSize + 28,
      qrY + 70
    );
    ctx.fillStyle = '#71717a';
    ctx.font = '500 11px "JetBrains Mono", monospace';
    ctx.fillText(form.receiptNumber, qrX + qrSize + 28, qrY + 98);
  }

  if (form.receiptOptions.showRegionNotice && form.region.trim()) {
    ctx.fillStyle = '#52525b';
    ctx.font = '500 11px DM Sans, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      `Validité régionale : ${form.region.trim()}`,
      width / 2,
      height - pad - 44
    );
  }
  if (form.receiptOptions.customFooterNote.trim()) {
    ctx.fillStyle = '#09090b';
    ctx.font = '600 12px DM Sans, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(form.receiptOptions.customFooterNote.trim(), width / 2, height - pad - 22);
  }

  const link = document.createElement('a');
  link.download = `${form.receiptNumber || 'recu-etopup'}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

function drawDivider(ctx: CanvasRenderingContext2D, x1: number, x2: number, y: number) {
  ctx.strokeStyle = '#e4e4e7';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
}

function drawKeyValue(
  ctx: CanvasRenderingContext2D,
  leftX: number,
  rightX: number,
  y: number,
  label: string,
  value: string
) {
  ctx.textAlign = 'left';
  ctx.fillStyle = '#52525b';
  ctx.font = '500 15px DM Sans, sans-serif';
  ctx.fillText(label, leftX, y);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#09090b';
  ctx.font = '600 15px DM Sans, sans-serif';
  ctx.fillText(value, rightX, y);
  ctx.textAlign = 'left';
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function roundRectTop(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
