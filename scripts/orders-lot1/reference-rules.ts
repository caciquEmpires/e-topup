import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

// Structural tests for the source of the transformation always need its input.
// A disposable integration clone must retain a byte-exact backup of that input.
export function referenceRules(){
  const read=(file:string)=>readFileSync(file,'utf8');
  const active=read('firestore.rules');
  if(active!==read('firestore.a4.rules'))return active;
  const backup=read('firestore.original.rules');
  if(createHash('sha256').update(backup).digest('hex')!==
    '1809d230a714a0e579f9e48a9795b252dea6ee85383dd8609692e4a4c1225e34')
    throw Error('Unexpected A4 reference');
  return backup;
}
