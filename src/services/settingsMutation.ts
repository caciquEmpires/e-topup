import type {StoreSettings} from '../types/client.ts';
import {serializePricingRegionRules} from '../utils/clientMath.ts';

const clamp=(value:string,max:number)=>(value??'').trim().slice(0,max);

export class InvalidPricing extends Error {}
export class SettingsConflict extends Error {
  constructor(){super('Réglages modifiés ailleurs. Votre brouillon reste disponible.');}
}

// Whitelist and legacy conversions shared by creation and editing.
export function commercialFields(settings:StoreSettings){
  return {
      isPublic: settings.isPublic,
      activeCurrencies: settings.activeCurrencies,
      dopPerUsd: settings.dopPerUsd,
      htgPerUsd: settings.htgPerUsd,
      whatsappNumber: clamp(settings.whatsappNumber, 40),
      supportEmail: clamp(settings.supportEmail, 254),
      promoBannerActive: settings.promoBannerActive,
      promoBannerFr: clamp(settings.promoBannerFr, 240),
      promoBannerEs: clamp(settings.promoBannerEs, 240),
      loyaltyCashbackPercent: Math.max(0, Math.min(10, Number(settings.loyaltyCashbackPercent ?? 1))),
      loyaltyRedeemPtsPerUnit: Math.max(1, Number(settings.loyaltyRedeemPtsPerUnit ?? 100)),
      referralBonusUsd: Math.max(0, Math.min(50, Number(settings.referralBonusUsd ?? 0.1))),
      referralMinOrderUsd: Math.max(0, Math.min(1000, Number(settings.referralMinOrderUsd ?? 10))),
      referralWindowDays: Math.max(1, Math.min(365, Math.round(settings.referralWindowDays ?? 7))),
      loyaltyEarnPerUsd: Math.max(0, Number(settings.loyaltyCashbackPercent ?? 1)),
      loyaltyRedeemPtsPerUsd: Math.max(1, Number(settings.loyaltyRedeemPtsPerUnit ?? 100)),
      loyaltyRedeemPtsPerDop: Math.max(1, Number(settings.loyaltyRedeemPtsPerUnit ?? 100)),
      loyaltyRedeemPtsPerHtg: Math.max(1, Number(settings.loyaltyRedeemPtsPerUnit ?? 100)),
      referralBonusPts: Math.max(0, Math.round((settings.referralBonusUsd ?? 0.1) * 100)),
      autoFulfillHexz: settings.autoFulfillHexz,
      pricingPercentMargin: Math.max(0, Math.min(300, Number(settings.pricingPercentMargin ?? 11))),
      pricingFixedMarginUsd: Math.max(0, Math.min(500, Number(settings.pricingFixedMarginUsd ?? 0))),
      pricingRoundingMode: settings.pricingRoundingMode || 'half_dollar',
      pricingRegionRulesJson: serializePricingRegionRules(settings.pricingRegionRules || []),
  };
}

type Fields=ReturnType<typeof commercialFields>;
type Field=keyof Fields;
const pricing:Field[]=['dopPerUsd','htgPerUsd','pricingPercentMargin','pricingFixedMarginUsd',
  'pricingRoundingMode','pricingRegionRulesJson'];
const linked:Partial<Record<Field,Field[]>>={
  loyaltyCashbackPercent:['loyaltyEarnPerUsd'],
  loyaltyRedeemPtsPerUnit:['loyaltyRedeemPtsPerUsd','loyaltyRedeemPtsPerDop','loyaltyRedeemPtsPerHtg'],
  referralBonusUsd:['referralBonusPts']
};
const same=(a:unknown,b:unknown)=>Object.is(a,b)||
  (Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>v===b[i]));

// A recalculation uses the draft itself. Reject any rule that the legacy
// serializer would silently drop, truncate or round differently.
export function validatePricing(draft:StoreSettings){
  const fields=commercialFields(draft);
  const rules=JSON.parse(fields.pricingRegionRulesJson);
  if(![draft.dopPerUsd,draft.htgPerUsd].every(n=>Number.isFinite(n)&&n>0)||
    !Number.isFinite(draft.pricingPercentMargin)||draft.pricingPercentMargin!==fields.pricingPercentMargin||
    !Number.isFinite(draft.pricingFixedMarginUsd)||draft.pricingFixedMarginUsd!==fields.pricingFixedMarginUsd||
    draft.pricingRegionRules.length!==rules.length||
    draft.pricingRegionRules.some((r,i)=>r.region!==rules[i].region||
      r.percentMargin!==rules[i].percentMargin||(r.fixedMarginUsd??0)!==rules[i].fixedMarginUsd)){
    throw new InvalidPricing('Vérifiez les taux et les marges. Maximum 30 régions, 40 caractères par nom et deux décimales par marge régionale.');
  }
}

// Plan again on every Firestore retry. Counters, timestamps and unknown keys
// are never copied from a form into an existing document.
export function settingsPatch(base:StoreSettings,draft:StoreSettings,current:StoreSettings,checkPrices=false){
  const before=commercialFields(base), after=commercialFields(draft), latest=commercialFields(current);
  const changed=(Object.keys(after) as Field[]).filter(k=>!same(before[k],after[k]));
  const patch:Partial<Fields>={};
  if(checkPrices||changed.some(k=>pricing.includes(k))||JSON.stringify(base.pricingRegionRules)!==JSON.stringify(draft.pricingRegionRules)){
    validatePricing(draft);
    for(const k of pricing){
      if(!same(before[k],latest[k])&&!same(after[k],latest[k]))throw new SettingsConflict();
    }
  }
  for(const k of changed){
    if(!same(before[k],latest[k])&&!same(after[k],latest[k]))throw new SettingsConflict();
    if(!same(after[k],latest[k]))Object.assign(patch,{[k]:after[k]});
    for(const sibling of linked[k]??[]){
      const key=sibling as keyof StoreSettings;
      if(!same(base[key],current[key])&&!same(after[sibling],current[key]))throw new SettingsConflict();
      if(!same(after[sibling],current[key]))Object.assign(patch,{[sibling]:after[sibling]});
    }
  }
  return patch;
}

export function syncFields(at:string,stats:{totalFetched:number;topupCount:number;giftCardCount:number}){
  const counts=[stats.totalFetched,stats.topupCount,stats.giftCardCount];
  if(!counts.every(n=>Number.isSafeInteger(n)&&n>=0)||!Number.isFinite(Date.parse(at)))
    throw Error('Compteurs de synchronisation invalides.');
  return {lastHexzSyncAtIso:at,lastSyncTotalProducts:stats.totalFetched,
    lastSyncTopupCount:stats.topupCount,lastSyncGiftCardCount:stats.giftCardCount};
}
