import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_STORE_SETTINGS as base} from '../../src/data/clientDefaults.ts';
import {commercialFields,settingsPatch,SettingsConflict,syncFields} from '../../src/services/settingsMutation.ts';

test('Paramètres · mise à jour minimale, remise identique et champs historiques',()=>{
  const current={...base,pricingPercentMargin:25,loyaltyEarnPerUsd:5,lastSyncTopupCount:30};
  const draft={...base,supportEmail:' help@example.test ',lastSyncTopupCount:10};
  assert.deepEqual(settingsPatch(base,draft,current),{supportEmail:'help@example.test'});
  assert.deepEqual(settingsPatch(base,draft,{...current,supportEmail:'help@example.test'}),{});
  assert.deepEqual(settingsPatch(base,structuredClone(base),current),{});
  assert.throws(()=>settingsPatch(base,draft,{...current,supportEmail:'different@example.test'}),SettingsConflict);
});

test('Paramètres · une révision concurrente des prix bloque le recalcul et la marge',()=>{
  const remote={...base,dopPerUsd:70};
  assert.throws(()=>settingsPatch(base,base,remote,true),SettingsConflict);
  assert.throws(()=>settingsPatch(base,{...base,pricingPercentMargin:12},remote),SettingsConflict);
  assert.deepEqual(settingsPatch(base,{...base,pricingPercentMargin:12},base),{pricingPercentMargin:12});
});

test('Paramètres · conserver les conversions liées sans remplacer une valeur concurrente',()=>{
  const draft={...base,referralBonusUsd:0.2};
  assert.deepEqual(settingsPatch(base,draft,base),{referralBonusUsd:0.2,referralBonusPts:20});
  assert.throws(()=>settingsPatch(base,draft,{...base,referralBonusPts:15}),SettingsConflict);
  assert.deepEqual(settingsPatch(base,{...base,loyaltyRedeemPtsPerUnit:150},base),{
    loyaltyRedeemPtsPerUnit:150,loyaltyRedeemPtsPerUsd:150,loyaltyRedeemPtsPerDop:150,loyaltyRedeemPtsPerHtg:150});
});

test('HEXZ · séparation stricte des compteurs et de la configuration commerciale',()=>{
  const at='2026-12-18T12:00:00.000Z';
  const stats={...base,totalFetched:10,topupCount:4,giftCardCount:6};
  const counters=syncFields(at,stats);
  assert.deepEqual(counters,{lastHexzSyncAtIso:at,lastSyncTotalProducts:10,lastSyncTopupCount:4,lastSyncGiftCardCount:6});
  assert.throws(()=>syncFields(at,{...stats,totalFetched:-1}));
  assert.equal(Object.keys(counters).some(k=>k in commercialFields(base)),false);
});

test('Prix · un recalcul ne peut utiliser des règles tronquées ou des taux invalides',()=>{
  const rule={region:'Nord',percentMargin:10,fixedMarginUsd:1};
  for(const pricingRegionRules of [Array(31).fill(rule),[{...rule,region:'a'.repeat(41)}],
    [{...rule,percentMargin:1.234}],[{...rule,percentMargin:-1}]]){
    assert.throws(()=>settingsPatch(base,{...base,pricingRegionRules},base),/Vérifiez/);
  }
  assert.throws(()=>settingsPatch(base,{...base,dopPerUsd:-1},base,true),/Vérifiez/);
  assert.deepEqual(settingsPatch(base,{...base,pricingRegionRules:[rule]},base,true),
    {pricingRegionRulesJson:JSON.stringify([rule])});
});
