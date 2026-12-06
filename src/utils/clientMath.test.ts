import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClientSupportWhatsappUrl,
  computeDepositBreakdown,
  computeLoyaltyConversionCredit,
  computeLoyaltyPointsEarned,
  computeOrderUsdEquivalent,
  computeRetailPricesFromUsdCost,
  evaluateReferralBonusEligibility,
  generateReferralCode,
  getClientLoyaltyPointsByCurrency,
  getPublicItemPricing,
  getReferralWindowRemaining,
  ledgerEntriesToCsv,
  parsePricingRegionRulesJson,
  parseTargetSchemaJson,
  resolveMarginForRegion,
  roundUsdByMode,
  serializePricingRegionRules,
  serializeTargetSchema,
  validateAndComputePromo,
} from './clientMath.ts';
import type { ClientProfile, PromoCode, PublicCatalogItem, StoreSettings } from '../types/client.ts';

test('computeDepositBreakdown calculates percentage + fixed fees and net credit cleanly', () => {
  const res = computeDepositBreakdown(1000, {
    currency: 'HTG',
    feePercent: 2.5,
    feeFixed: 15,
  });
  assert.equal(res.grossAmount, 1000);
  assert.equal(res.feeAmount, 40);
  assert.equal(res.netCreditAmount, 960);
});

test('getPublicItemPricing respects promo prices when active and lower', () => {
  const item = {
    isPromo: true,
    priceUsd: 16.5,
    promoPriceUsd: 15.0,
    priceDop: 1122,
    promoPriceDop: null,
    priceHtg: 2460,
    promoPriceHtg: 2250,
  } as PublicCatalogItem;

  assert.deepEqual(getPublicItemPricing(item, 'USD'), {
    regularPrice: 16.5,
    effectivePrice: 15.0,
    hasPromo: true,
  });
  assert.deepEqual(getPublicItemPricing(item, 'DOP'), {
    regularPrice: 1122,
    effectivePrice: 1122,
    hasPromo: false,
  });
  assert.deepEqual(getPublicItemPricing(item, 'HTG'), {
    regularPrice: 2460,
    effectivePrice: 2250,
    hasPromo: true,
  });
});

test('validateAndComputePromo enforces active, currency, minAmount, and exhaustion rules', () => {
  const promo: PromoCode = {
    id: 'WELCOME10',
    code: 'WELCOME10',
    discountType: 'percent',
    discountValue: 10,
    currency: 'USD',
    minOrderAmount: 10,
    maxUses: 100,
    usedCount: 5,
    active: true,
    expiresAtIso: '2030-01-01T00:00:00.000Z',
  };

  assert.deepEqual(validateAndComputePromo(20, promo, 'USD', new Date('2026-12-01T00:00:00Z')), {
    valid: true,
    discountAmount: 2,
  });
  assert.equal(validateAndComputePromo(20, promo, 'HTG').reason, 'currency');
  assert.equal(validateAndComputePromo(5, promo, 'USD').reason, 'min_amount');
  assert.equal(
    validateAndComputePromo(20, { ...promo, usedCount: 100 }, 'USD').reason,
    'exhausted'
  );
  assert.equal(
    validateAndComputePromo(20, promo, 'USD', new Date('2031-01-01T00:00:00Z')).reason,
    'expired'
  );
});

test('loyalty points earn 1% per currency (100 -> 1) and redeem strictly in matching currency', () => {
  const settings = {
    loyaltyCashbackPercent: 1,
    loyaltyRedeemPtsPerUnit: 100,
  };

  // 100 USD -> 100 USD pts = $1.00 USD
  assert.equal(computeLoyaltyPointsEarned(100, 'USD', settings), 100);
  assert.equal(computeLoyaltyConversionCredit(100, 'USD', settings), 1);

  // 100 HTG -> 100 HTG pts = 1.00 HTG; 2460 HTG -> 2460 HTG pts = 24.60 HTG
  assert.equal(computeLoyaltyPointsEarned(100, 'HTG', settings), 100);
  assert.equal(computeLoyaltyPointsEarned(2460, 'HTG', settings), 2460);
  assert.equal(computeLoyaltyConversionCredit(2460, 'HTG', settings), 24.6);

  // 100 DOP -> 100 DOP pts = 1.00 DOP; 1122 DOP -> 1122 DOP pts = 11.22 DOP
  assert.equal(computeLoyaltyPointsEarned(100, 'DOP', settings), 100);
  assert.equal(computeLoyaltyPointsEarned(1122, 'DOP', settings), 1122);
  assert.equal(computeLoyaltyConversionCredit(1122, 'DOP', settings), 11.22);

  // Minimum conversion is 10 pts (0.10 unit)
  assert.equal(computeLoyaltyConversionCredit(10, 'USD', settings), 0.1);
  assert.equal(computeLoyaltyConversionCredit(9, 'USD', settings), 0);

  const profile = {
    loyaltyPointsUsd: 25,
    loyaltyPointsDop: 150,
    loyaltyPointsHtg: 2460,
  } as ClientProfile;
  assert.equal(getClientLoyaltyPointsByCurrency(profile, 'USD'), 25);
  assert.equal(getClientLoyaltyPointsByCurrency(profile, 'DOP'), 150);
  assert.equal(getClientLoyaltyPointsByCurrency(profile, 'HTG'), 2460);
});

test('computeRetailPricesFromUsdCost produces consistent USD/DOP/HTG retail tiers', () => {
  const prices = computeRetailPricesFromUsdCost(14.7612);
  assert.equal(prices.priceUsd, 16.5);
  assert.equal(prices.priceDop, 1122);
  assert.equal(prices.priceHtg, 2460);
});

test('roundUsdByMode, resolveMarginForRegion, and regional pricing rules work accurately', () => {
  assert.equal(roundUsdByMode(16.38, 'half_dollar'), 16.5);
  assert.equal(roundUsdByMode(16.12, 'integer'), 17);
  assert.equal(roundUsdByMode(16.12, 'point_99'), 16.99);
  assert.equal(roundUsdByMode(16.126, 'none'), 16.13);

  const customSettings: Pick<
    StoreSettings,
    | 'dopPerUsd'
    | 'htgPerUsd'
    | 'pricingPercentMargin'
    | 'pricingFixedMarginUsd'
    | 'pricingRoundingMode'
    | 'pricingRegionRules'
  > = {
    dopPerUsd: 68,
    htgPerUsd: 150,
    pricingPercentMargin: 10,
    pricingFixedMarginUsd: 0.5,
    pricingRoundingMode: 'point_99',
    pricingRegionRules: [
      { region: 'BR', percentMargin: 20, fixedMarginUsd: 1 },
    ],
  };

  assert.deepEqual(resolveMarginForRegion('US', customSettings), {
    percentMargin: 10,
    fixedMarginUsd: 0.5,
  });
  assert.deepEqual(resolveMarginForRegion('br', customSettings), {
    percentMargin: 20,
    fixedMarginUsd: 1,
  });

  const brPrices = computeRetailPricesFromUsdCost(10, null, customSettings, 'BR');
  assert.equal(brPrices.priceUsd, 13.99);
  assert.equal(brPrices.priceDop, Math.round(brPrices.priceUsd * 68));
  assert.equal(brPrices.priceHtg, Math.ceil((brPrices.priceUsd * 150) / 10) * 10);

  const rulesJson = serializePricingRegionRules(customSettings.pricingRegionRules);
  assert.deepEqual(parsePricingRegionRulesJson(rulesJson), customSettings.pricingRegionRules);

  const schema = [
    {
      key: 'server_id',
      label: 'Server',
      type: 'select' as const,
      options: [{ value: 'na', label: 'North America' }],
    },
  ];
  const parsedSchema = parseTargetSchemaJson(serializeTargetSchema(schema));
  assert.equal(parsedSchema.length, 1);
  assert.equal(parsedSchema[0].key, 'server_id');
  assert.equal(parsedSchema[0].label, 'Server');
  assert.equal(parsedSchema[0].type, 'select');
  assert.deepEqual(parsedSchema[0].options, schema[0].options);
});

test('generateReferralCode, WhatsApp URL builder, and ledger CSV export work accurately', () => {
  assert.equal(generateReferralCode('abc123xyz999'), 'ETP-ABC1Z999');

  const waUrl = buildClientSupportWhatsappUrl(
    '+509 37 00 11 22',
    {
      receiptNumber: 'ETP-CL-101',
      productName: 'Netflix $15',
      totalAmount: 16.5,
      saleCurrency: 'USD',
      fulfillmentStatus: 'LIVRE',
    },
    'fr'
  );
  assert.ok(waUrl?.startsWith('https://wa.me/50937001122?text='));

  const csv = ledgerEntriesToCsv(
    [
      {
        id: 'tx1',
        ownerUid: 'u1',
        currency: 'USD',
        type: 'PURCHASE',
        direction: 'DEBIT',
        amount: 16.5,
        balanceBefore: 30,
        balanceAfter: 13.5,
        reference: 'ETP-CL-101',
        descriptionFr: 'Achat Netflix $15',
        descriptionEs: 'Compra Netflix $15',
        createdAtIso: '2026-12-02T12:00:00.000Z',
      },
    ],
    'es'
  );
  assert.ok(csv.includes('Saldo Antes'));
  assert.ok(csv.includes('Compra Netflix $15'));
});

test('validateAndComputePromo never makes an order free (minimum payable amount)', () => {
  const promo: PromoCode = {
    code: 'FREE100',
    discountType: 'fixed',
    discountValue: 500,
    currency: 'ALL',
    active: true,
    maxUses: 10,
    usedCount: 0,
    minOrderAmount: 0,
  } as unknown as PromoCode;
  assert.deepEqual(validateAndComputePromo(20, promo, 'USD'), { valid: true, discountAmount: 19.99 });
  assert.deepEqual(validateAndComputePromo(300, promo, 'HTG'), { valid: true, discountAmount: 299 });
  assert.deepEqual(validateAndComputePromo(0.005, promo, 'USD'), { valid: true, discountAmount: 0 });
});

test('evaluateReferralBonusEligibility awards $0.10 USD (10 pts) strictly for > $10 USD within 7 days', () => {
  const settings = {
    dopPerUsd: 68,
    htgPerUsd: 148.99,
    referralBonusUsd: 0.1,
    referralMinOrderUsd: 10,
    referralWindowDays: 7,
  };
  const signup = Date.parse('2026-12-01T00:00:00.000Z');
  const day3 = Date.parse('2026-12-04T00:00:00.000Z');
  const day7Exact = Date.parse('2026-12-08T00:00:00.000Z');
  const day8Expired = Date.parse('2026-12-08T00:00:01.000Z');

  // Exactly $10.00 USD -> must fail (needs > $10 USD)
  assert.equal(
    evaluateReferralBonusEligibility({
      referredByUid: 'ETP-SPON1234',
      referralRewarded: false,
      accountCreatedAtMs: signup,
      orderCreatedAtMs: day3,
      orderTotalAmount: 10,
      orderCurrency: 'USD',
      settings,
    }).eligible,
    false
  );

  // $10.50 USD on day 7 -> passes with $0.10 USD (10 pts)
  const okUsd = evaluateReferralBonusEligibility({
    referredByUid: 'ETP-SPON1234',
    referralRewarded: false,
    accountCreatedAtMs: signup,
    orderCreatedAtMs: day7Exact,
    orderTotalAmount: 10.5,
    orderCurrency: 'USD',
    settings,
  });
  assert.equal(okUsd.eligible, true);
  assert.equal(okUsd.bonusUsd, 0.1);
  assert.equal(okUsd.bonusUsdPoints, 10);

  // Equivalent in HTG (> $10 USD = > 1489.9 HTG) -> 1600 HTG passes
  assert.ok(computeOrderUsdEquivalent(1600, 'HTG', settings) > 10);
  assert.equal(
    evaluateReferralBonusEligibility({
      referredByUid: 'ETP-SPON1234',
      referralRewarded: false,
      accountCreatedAtMs: signup,
      orderCreatedAtMs: day3,
      orderTotalAmount: 1600,
      orderCurrency: 'HTG',
      settings,
    }).eligible,
    true
  );

  // 680 DOP = exactly $10 -> fails; 700 DOP > $10 -> passes
  assert.equal(
    evaluateReferralBonusEligibility({
      referredByUid: 'ETP-SPON1234',
      referralRewarded: false,
      accountCreatedAtMs: signup,
      orderCreatedAtMs: day3,
      orderTotalAmount: 680,
      orderCurrency: 'DOP',
      settings,
    }).eligible,
    false
  );
  assert.equal(
    evaluateReferralBonusEligibility({
      referredByUid: 'ETP-SPON1234',
      referralRewarded: false,
      accountCreatedAtMs: signup,
      orderCreatedAtMs: day3,
      orderTotalAmount: 700,
      orderCurrency: 'DOP',
      settings,
    }).eligible,
    true
  );

  // Expired (> 7 days) -> fails
  assert.equal(
    evaluateReferralBonusEligibility({
      referredByUid: 'ETP-SPON1234',
      referralRewarded: false,
      accountCreatedAtMs: signup,
      orderCreatedAtMs: day8Expired,
      orderTotalAmount: 25,
      orderCurrency: 'USD',
      settings,
    }).reason,
    'expired_window'
  );

  // Already rewarded -> fails
  assert.equal(
    evaluateReferralBonusEligibility({
      referredByUid: 'ETP-SPON1234',
      referralRewarded: true,
      accountCreatedAtMs: signup,
      orderCreatedAtMs: day3,
      orderTotalAmount: 25,
      orderCurrency: 'USD',
      settings,
    }).reason,
    'already_rewarded'
  );

  const rem = getReferralWindowRemaining('2026-12-01T00:00:00.000Z', day3, 7);
  assert.equal(rem.withinWindow, true);
  assert.equal(rem.daysLeft, 4);
});
