export function binding(raw) {
 return {
  prepare(text) {
   return {bind(...args) {
    const st=raw.prepare(text);
    // D1 accepts ArrayBuffer blobs; node:sqlite binds them as byte views.
    args=args.map(value=>value instanceof ArrayBuffer?new Uint8Array(value):value);
    // D1 accepts ordered arguments for explicitly numbered SQLite placeholders.
    // Node SQLite exposes those placeholders as named parameters instead.
    const numbered=[...new Set(Array.from(text.matchAll(/\?([1-9]\d*)\b/g),match=>Number(match[1])))];
    const params=numbered.length?[Object.fromEntries(numbered.map(index=>["?"+index,args[index-1]]))]:args;
    return {
     first:async()=>{const v=st.get(...params);return v?{...v}:null;},
     all:async()=>({results:st.all(...params).map(v=>({...v}))}),
     run:async()=>({meta:{changes:Number(st.run(...params).changes)}})
    };
   }};
  },
  async batch(stmts) {
   raw.exec("BEGIN IMMEDIATE");
   try{
    const result=[];
    for(const stmt of stmts)result.push(await stmt.run());
    raw.exec("COMMIT");
    return result;
   }catch(error){raw.exec("ROLLBACK");throw error;}
  }
 };
}
