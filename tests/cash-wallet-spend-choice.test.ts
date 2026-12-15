import {test} from "node:test";
import assert from "node:assert/strict";
import {parseWalletSpendTestQuote,walletSpendTestUiAllowed} from "../src/cash-wallet-spend-test-choice";
test("cash wallet UI is origin and runtime gated and displays only the exact approved test amounts",()=>{
 const isolated="https://emorva-wallet-test-123.pages.dev",live="https://emorva.pages.dev";
 assert.equal(walletSpendTestUiAllowed(isolated,"true",isolated),true);
 assert.equal(walletSpendTestUiAllowed(isolated,undefined,isolated),false);
 assert.equal(walletSpendTestUiAllowed(live,"true",live),false);
 assert.equal(walletSpendTestUiAllowed(isolated,"true",live),false);
 const q={status:"quoted_test_only",quoteId:"ws-test-ABCDEFGHIJKLMNOP",currency:"NGN",totalKobo:600000,expiresMs:2000,secret:"redacted"};
 assert.equal(parseWalletSpendTestQuote(q,1000)?.totalKobo,600000);
 assert.equal(Object.hasOwn(parseWalletSpendTestQuote(q,1000)??{},"secret"),false);
 for(const tampered of [{currency:"USD"},{totalKobo:1},{status:"charged"},{expiresMs:999},{quoteId:"hidden"}])
  assert.equal(parseWalletSpendTestQuote({...q,...tampered},1000),null);
});
