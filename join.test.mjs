import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {doc,collection,getDoc,getDocs,setDoc,updateDoc,writeBatch,query,where,limit,orderBy,documentId,serverTimestamp} from 'firebase/firestore';

const html=await readFile(new URL('./index.html',import.meta.url),'utf8');
const base='match /members/{uid} { allow get: if request.auth != null && request.auth.uid == uid; }';
const membersOnly='match /rooms/mabaku/items/{id} { allow read: if request.auth != null && get(/databases/$(database)/documents/members/$(request.auth.uid)).data.active == true; }';
const fragment=await readFile(new URL('./join-rules.fragment.txt',import.meta.url),'utf8');
const rules="rules_version = '2'; service cloud.firestore { match /databases/{database}/documents { "+base+' '+membersOnly+' '+fragment+' } }';
const env=await initializeTestEnvironment({projectId:'demo-mabaku',firestore:{rules}});
const context=(id,sign_in_provider)=>env.authenticatedContext(id,{firebase:{sign_in_provider}}).firestore();
const admin=context('owner','google.com'), guest=context('guest','anonymous'), other=context('other','anonymous'), member=context('old','google.com');
const anon=env.unauthenticatedContext().firestore();
const req=(db,id)=>doc(db,'joinRequests',id);
const mem=(db,id)=>doc(db,'members',id);
const items=db=>collection(db,'rooms','mabaku','items');
const queue=db=>query(collection(db,'joinRequests'),where('status','==','pending'),orderBy(documentId()),limit(50));
const payload={nickname:'まーちゃん',status:'pending',createdAt:serverTimestamp()};
try{
 await env.clearFirestore();
 await env.withSecurityRulesDisabled(async c=>{
   const db=c.firestore();
   await setDoc(doc(db,'roomAdmins','owner'),{active:true});
   await setDoc(mem(db,'owner'),{active:true});
   await setDoc(mem(db,'old'),{active:true});
   await setDoc(doc(items(db),'sample'),{name:'テスト'});
 });
 await assertSucceeds(getDocs(items(member)));
 await assertFails(getDocs(items(guest)));
 await assertFails(getDocs(queue(anon)));
 await assertFails(setDoc(req(anon,'guest'),payload));
 await assertFails(setDoc(req(other,'guest'),payload));
 await assertFails(setDoc(req(guest,'guest'),{...payload,status:'approved'}));
 await assertSucceeds(setDoc(req(guest,'guest'),payload));
 await assertSucceeds(getDoc(req(guest,'guest')));
 await assertFails(getDoc(req(other,'guest')));
 await assertFails(getDocs(queue(guest)));
 await assertFails(getDocs(queue(member)));
 await assertFails(setDoc(doc(guest,'roomAdmins','guest'),{active:true}));
 await assertFails(setDoc(mem(guest,'guest'),{active:true,nickname:'まーちゃん'}));
 await assertFails(updateDoc(req(guest,'guest'),{status:'approved',reviewedAt:serverTimestamp()}));
 assert.equal((await assertSucceeds(getDocs(queue(admin)))).size,1);
 await assertFails(setDoc(mem(admin,'guest'),{active:true,nickname:'まーちゃん'}));
 await assertFails(updateDoc(req(admin,'guest'),{status:'approved',reviewedAt:serverTimestamp()}));
 let b=writeBatch(admin);
 b.set(mem(admin,'guest'),{active:true,nickname:'まーちゃん'});
 b.update(req(admin,'guest'),{status:'approved',reviewedAt:serverTimestamp()});
 await assertSucceeds(b.commit());
 assert.equal((await assertSucceeds(getDoc(req(guest,'guest')))).data().status,'approved');
 await assertSucceeds(getDocs(items(guest)));
 await assertSucceeds(setDoc(req(other,'other'),payload));
 await assertSucceeds(updateDoc(req(admin,'other'),{status:'declined',reviewedAt:serverTimestamp()}));
 await assertFails(getDocs(items(other)));

 // 実際の index.html の DOM を使い、申請と承認の画面操作を確認する。
 const dom=new JSDOM(html,{url:'http://localhost',runScripts:'outside-only'});
 const w=dom.window;
 w.HTMLDialogElement.prototype.close=function(){const was=this.open;this.removeAttribute('open');if(was)this.dispatchEvent(new w.Event('close'));};
 w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
 let writes=[], listener, reviewed=[], actions=[];
 const dbMock={
   doc:(_,col,id)=>({col,id}), collection:(_,col)=>col,
   query:(...args)=>args, where:(...args)=>args, limit:x=>x, orderBy:x=>x, documentId:()=>0,
   serverTimestamp:()=>1, setDoc:async(...args)=>writes.push(args),
   onSnapshot:(ref,...fns)=>{listener=fns.length===3?fns[1]:fns[0];return()=>{};},
   runTransaction:async(_,fn)=>fn({get:async()=>({data:()=>({nickname:'テスト',status:'pending'})}),set:(...x)=>reviewed.push(x),update:(...x)=>reviewed.push(x)})
 };
 const authMock={currentUser:{uid:'guest',isAnonymous:true}};
 const apis={browserLocalPersistence:'local',setPersistence:async(_,x)=>actions.push(x),signInAnonymously:async()=>{actions.push('guest');w._mab.gate(authMock.currentUser);}};
 const script=html.match(/<script type=module>([\s\S]*?)<\/script>/)[1];
 w.eval(script+'\nwindow._mab={gate,home,set:(s)=>{F=s.F;A=s.A;auth=s.auth;db={}},grant:()=>{canReview=true},openReview};');
 w._mab.set({F:dbMock,A:apis,auth:authMock});
 const pick=sel=>w.document.querySelector(sel);
 const tick=()=>new Promise(r=>setTimeout(r,0));
 pick('[data-a=guest]').click();
 await tick();
 assert.deepEqual(actions,['local','guest']);
 listener({metadata:{},data:()=>undefined});
 pick('[name=nickname]').value='テスト';
 pick('#join-panel form').dispatchEvent(new w.Event('submit',{cancelable:true}));
 await tick();
 assert.equal(writes.length,1);
 assert.equal(writes[0][1].nickname,'テスト');
 assert.match(pick('#join-panel').textContent,/申請を送りました/);
 listener({metadata:{},data:()=>({status:'approved'})});
 assert.match(pick('#join-panel').textContent,/部室に入る/);
 w._mab.openReview();
 assert.equal(pick('#modal').open,false);
 authMock.currentUser={uid:'owner',isAnonymous:false};
 w._mab.grant();
 w._mab.openReview();
 listener({docs:[{id:'guest',data:()=>({nickname:'<img src=x>'})}]});
 assert.equal(pick('#requests img'),null);
 pick('[data-a=approve]').click();
 await tick();
 assert.equal(reviewed[1][1].status,'approved');
 w.close();
 console.log('Confirmed: existing-member access, applicant privacy, owner-only review, atomic approval, and entry-point UI.');
} finally { await env.cleanup(); }
