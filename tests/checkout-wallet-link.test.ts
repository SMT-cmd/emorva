import assert from "node:assert/strict";
import test from "node:test";
import {checkoutConnectionReturn,checkoutConnectionTarget,checkoutWalletContext,checkoutWalletLink} from "../src/CheckoutWalletLink";

const id="e7a1258d-b7ce-4718-93e6-069ecb184b4a";
test("checkout shortfall and return target stay in same-origin fragments",()=>{
 const wallet=new URL(checkoutWalletLink(id,1_250),"https://emorva.test");
 assert.equal(wallet.pathname,"/app/credits");
 assert.equal(wallet.search,"");
 assert.deepEqual(checkoutWalletContext(wallet.hash),{connectionId:id,suggested:"1250"});
 const target=new URL(checkoutConnectionReturn(id),wallet);
 assert.equal(target.origin,wallet.origin);
 assert.equal(target.search,"?view=requests");
 assert.equal(checkoutConnectionTarget(target.hash),id);
});
test("wallet hints reject malformed, duplicate, and unsafe values without creating an action",()=>{
 for(const input of ["#your-wallet","#connection=https://example.test","#connection="+id+"&connection="+id,"#connection="+id+"&credits=1&credits=2"]){
  assert.equal(checkoutWalletContext(input),null);
 }
 for(const bad of ["0","01","-1","1e2","1.5","1000001","9007199254740991"]){
  assert.deepEqual(checkoutWalletContext("#connection="+id+"&credits="+bad),{connectionId:id,suggested:""});
 }
 assert.equal(checkoutWalletLink("//bad.test/",10),"/app/credits");
 assert.equal(checkoutConnectionReturn("//bad.test/"),"/app?view=requests");
 assert.equal(checkoutConnectionTarget("#connection-..%2Fbad"),null);
 assert.equal(checkoutWalletContext("#connection="+id+"&credits=1000000")?.suggested,"1000000");
});
