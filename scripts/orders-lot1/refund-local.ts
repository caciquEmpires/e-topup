// Interactive walkthrough with synthetic identities and no listener.
import './loopback-only.cjs';
import './http-memory.cjs';
import {createInterface} from 'node:readline/promises';
import {scenario,evidence} from './refund-scenario.ts';

const {post,rows,close}=await scenario();
const input=createInterface({input:process.stdin,output:process.stdout});
try {
  const result=async(response:Response)=>{
    if(!response.ok) throw Error('Étape refusée ('+response.status+')');
    return response.json();
  };
  await result(await post('request','request',0));
  const review=await result(await post('approve','inspect',1));
  const {snapshot}=review;
  console.log('Simulation en mémoire uniquement. Identités fictives.',review);
  const choice=await input.question('APPROUVER, REJETER (preuves insuffisantes) ou Entrée pour quitter sans décision ? ');
  if(choice==='REJETER'){
    console.log((await result(await post('approve','reject',1,{snapshot,reason:'insufficient-evidence'}))).status);
  }else if(choice==='APPROUVER'){
    console.log((await result(await post('approve','approve',1,{snapshot,confirm:true}))).status);
    console.log((await result(await post('execute','execute',2,{snapshot}))).status);
    Object.assign(rows.get(evidence)!,{resultSnapshot:snapshot,result:'confirmed'});
    console.log((await result(await post('execute','reconcile',3,{snapshot}))).status);
  }else console.log('Demande sans décision.');
} finally {input.close();close();}
