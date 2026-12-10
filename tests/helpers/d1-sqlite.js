export function binding(raw) {
 return {
  prepare(text) {
   return {bind(...args) {
    const st=raw.prepare(text);
    return {
     first:async()=>{const v=st.get(...args);return v?{...v}:null;},
     all:async()=>({results:st.all(...args).map(v=>({...v}))}),
     run:async()=>({meta:{changes:Number(st.run(...args).changes)}})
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
