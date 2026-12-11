import assert from "node:assert/strict";
import {test} from "node:test";
import {canonicalLga,canonicalState,locationKey,lgaSuggestions,NG_LOCATIONS,ngStates} from "../shared/nigeria-locations.ts";

test("all Nigerian states, the FCT and all 774 LGAs are represented",()=>{
 assert.equal(ngStates.length,37);
 assert.equal(Object.values(NG_LOCATIONS).flat().length,774);
 assert.equal(NG_LOCATIONS.Lagos.length,20);
 assert.equal(NG_LOCATIONS.Ogun.length,20);
 assert.equal(NG_LOCATIONS["Federal Capital Territory"].length,6);
 assert.equal(canonicalState("Lagos State"),"Lagos");
 assert.equal(canonicalState("abuja fct"),"Federal Capital Territory");
});
test("LGA suggestions resolve short names within the selected state without guessing",()=>{
 assert.deepEqual(lgaSuggestions("Ogun","Owode"),["Obafemi Owode"]);
 assert.deepEqual(lgaSuggestions("Lagos","Owode"),[]);
 assert.equal(canonicalLga("Ogun","obafemi-owode"),"Obafemi Owode");
 assert.equal(canonicalLga("Ogun","Owode"),"");
 assert.equal(canonicalLga("Lagos","Obafemi Owode"),"");
 assert.equal(locationKey("  Obafemi - Owode  "),"obafemi owode");
});
