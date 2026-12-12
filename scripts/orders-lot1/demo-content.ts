import { startWorkspace, type Site } from '../../src/server/admin/content.ts';
import type { Policy, Scope } from '../../src/server/admin/access.ts';

export const assets=new Set(['/assets/aistudio/-topup_e251e601.png']);
export const demoScope:Scope={entity:'demo-entity',market:'demo-market',region:'demo-global',currency:'USD'};
const home={fr:'Accueil',es:'Inicio'};
const offers={fr:'Offres',es:'Ofertas'};
export const demoSite:Site={
  theme:'light',pages:[
    {slug:'home',title:home,sections:[{kind:'banner',asset:[...assets][0],alt:offers,target:'offers'}]},
    {slug:'offers',title:offers,sections:[{kind:'text',body:{fr:'Catalogue de démonstration',es:'Catálogo de demostración'}},
      {kind:'shop',category:'gift_cards',label:{fr:'Voir les cartes cadeaux',es:'Ver tarjetas de regalo'}},
      {kind:'shop',category:'topup_game',label:{fr:'Voir les recharges de jeux',es:'Ver recargas de juegos'}}]}
  ],menu:[{slug:'offers',rank:2,label:offers},{slug:'home',rank:1,label:home}]
};
export const demoWorkspace=()=>startWorkspace(demoScope,demoSite,assets);
export const contentPolicy=(uid:string):Policy=>({uid,version:1,revoked:false,grants:[
  {action:'cms.edit',effect:'allow',scope:demoScope},{action:'cms.publish',effect:'allow',scope:demoScope},
  {action:'campaigns.simulate',effect:'allow',scope:demoScope},
  {action:'notifications.simulate',effect:'allow',scope:demoScope},{action:'audit.read',effect:'allow',scope:demoScope},
  {action:'extensions.manage',effect:'allow',scope:demoScope}
]});

export function demoCampaign(now:number){
  return {scope:demoScope,starts:now,simulated:0,suppressed:0,
    promo:{id:'demo-sale',code:'DEMO',active:true,currency:demoScope.currency,discountType:'percent',
      discountValue:10,minOrderAmount:5,maxUses:3,usedCount:0,expiresAtIso:new Date(now+86400000).toISOString()}};
}
export function demoAudience(consent:boolean){
  return {scope:demoScope,subtotalMinor:1250,
    settings:{channel:'in-app',configured:true,lang:'es',consent,remaining:1}};
}
