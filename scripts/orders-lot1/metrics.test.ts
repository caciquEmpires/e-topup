import test from 'node:test';
import assert from 'node:assert/strict';
import {merchantOrders,merchantCards,walletBalances,measurement,defaultCommercialFilters as filters}
  from '../../src/components/admin/metricSource.ts';

test('Filtres marchands simultanés, sans attribuer de marché à partir de la région',()=>{
  for(const days of [7,30,90] as const){
    const now=Date.UTC(2026,11,12);
    const source=merchantOrders('demo',{...filters,days,currency:'HTG',product:'  Alpha  '},now);
    assert.deepEqual(source,{path:'users/demo/orders',operation:'count',conditions:[
      ['ownerId','==','demo'],['saleCurrency','==','HTG'],['createdAt','>=',now-days*86400000],
      ['createdAt','<=',now],['productName','==','Alpha']]});
  }
  for(const patch of [{supplier:'other'},{market:'Haïti'}])
    assert.equal(merchantOrders('demo',{...filters,...patch},Date.now()),null);
  for(const uid of [null,'','demo/other']){
    assert.equal(merchantOrders(uid,filters,Date.now()),null);
    assert.equal(merchantCards(uid),null);
    assert.equal(walletBalances(uid,'USD'),null);
  }
});

test('Zéro, somme monétaire et valeur indisponible restent distincts',()=>{
  for(const value of [Infinity,NaN,undefined,null,'0',-1,1e20]){
    assert.equal(measurement('count',value),null);
    assert.equal(measurement('balance',value),null);
  }
  assert.equal(measurement('count',1.5),null);
  assert.equal(measurement('count',0),0);
  assert.equal(measurement('count',125000),125000);
  assert.equal(measurement('balance',0),0);
  assert.equal(measurement('balance',0.1+0.2),0.3);
  assert.deepEqual(walletBalances('demo','USD')?.conditions,[['currency','==','USD']]);
  assert.deepEqual(merchantCards('demo')?.conditions,[['ownerId','==','demo'],['status','==','ACTIF']]);
});

import {readFileSync} from 'node:fs';
test('Les deux candidats hors déploiement couvrent les champs des compteurs marchands',()=>{
  const candidates=JSON.parse(readFileSync('docs/knowledge-base/ADMIN_METRICS_INDEXES.json','utf8'));
  assert.equal(candidates.indexes.length,2);
  for(const product of ['','Alpha']){
    const query=merchantOrders('demo',{...filters,product},Date.now())!;
    const names=query.conditions.filter(([,op])=>op==='==').map(([field])=>field);
    const index=candidates.indexes[product?1:0];
    assert.equal(index.collectionGroup,'orders');
    assert.equal(index.queryScope,'COLLECTION');
    assert.deepEqual(index.fields,[...names,'createdAt'].map(fieldPath=>({fieldPath,order:'ASCENDING'})));
  }
});
