// Shared allowlist. Never display arbitrary stored text in the audit panel.
export const eventLabels={
  'extensions.manage':'Modification des extensions',
  'wallets.reconcile':'Rapprochement de portefeuilles',
  'finance.export':'Production d’un export financier',
  'supply.sync':'Synchronisation des flux',
  'role.grant':'Attribution de rôle',
  'role.revoke':'Révocation de rôle',
  'cms.save':'Enregistrement du brouillon',
  'cms.publish':'Publication dans le CMS privé',
  'cms.restore':'Restauration du brouillon',
  'cms.backup':'Sauvegarde du CMS',
  'cms.recover':'Récupération du CMS'
};
export type EventKind=keyof typeof eventLabels;
export type AuditPage={events:{at:number;action:EventKind|'other'}[];next:string|null};
export const eventKind=(value:unknown):value is EventKind=>typeof value==='string'&&Object.hasOwn(eventLabels,value);
