// Provider-specific adapter for the EXISTING private Emorva service-binding contract.
// Pass a dedicated @proofage/node client and isolated D1 store. Do not expose this
// handler as a public route. The caller owns member authentication and expiry.
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const hostedOrigin = 'https://idv.proofage.net';
const knownPending = new Set(['created','started','documents_required','submitted',
  'review','resubmission_requested','abandoned','expired']);
const reply = (payload, status=200) => Response.json(payload, {status, headers:{
  'cache-control':'private, no-store', 'referrer-policy':'no-referrer',
}});
const invalid = () => reply({error:'Verification temporarily unavailable.'}, 503);

function safeHostedLink(raw) {
  if (typeof raw!=='string'||raw.length>2000) return null;
  try {
    const u=new URL(raw);
    return u.origin===hostedOrigin&&!u.username&&!u.password&&/^\/q\/[A-Za-z0-9_-]+$/.test(u.pathname)
      ? u.href : null;
  } catch { return null; }
}

export function createProofAgeService({
  client, db, workspaceId, callbackUrl, expectedMode,
  verifiedPrivateConfig=false, verifiedNoPaymentMethod=false, maxReservations=450,
  wallClock=()=>Math.floor(Date.now()/1000),
}){
  const query=(s,...params)=>db.prepare(s).bind(...params);
  let callback;
  try { callback=new URL(callbackUrl); } catch {}
  const configOK = !!client&&!!db&&uuid.test(workspaceId??'')&&
    callback?.protocol==='https:'&&!callback?.username&&!callback?.password&&
    /^\/app\/?$/.test(callback.pathname)&&callback.searchParams.getAll('age-check').join(',')==='return'&&(!callback.hash||callback.hash==='#age-verification')&&
    ['live','test'].includes(expectedMode)&&verifiedPrivateConfig===true&&
    (expectedMode==='test'||verifiedNoPaymentMethod===true)&&
    Number.isInteger(maxReservations)&&maxReservations>0&&maxReservations<=450;
  const openAttempt=(key)=>query('SELECT expires_at, verification_id FROM proofage_reservations WHERE workspace_id=? AND attempt_id=?',workspaceId,key).first();
  const matchesWorkspace=async()=>{
    const w=await client.workspace().get();
    return w?.id===workspaceId&&w.mode===expectedMode&&w.flow_type==='age'&&
      w.age_mode==='document_verification'&&w.age_threshold===18&&
      w.verification_type==='documents_and_liveness'&&
      w.webhook_include_document_data===false&&w.allow_expired_documents===false;
  };

  return { async fetch(request) {
    const route=new URL(request.url);
    if (route.origin!=='https://age-assurance.internal'||request.method!=='POST'||
      !['/begin','/check'].includes(route.pathname)) return reply({error:'Not found.'},404);
    if (!configOK) return invalid();
    try {
      const raw=await request.text();
      if (raw.length>1024) return reply({error:'Invalid request.'},400);
      const {attemptId,expiresAt,minimumAge}=JSON.parse(raw);
      const now=wallClock();
      if (!uuid.test(attemptId??'')||minimumAge!==18||!Number.isInteger(expiresAt)||
        expiresAt<=now||expiresAt>now+1200) return reply({error:'Invalid request.'},400);
      if (!await matchesWorkspace()) return invalid();

      if(route.pathname==='/begin'){
        // Monotonic reservations, not completed-check counts: even abandoned vendor
        // links stay usable longer than our app session, so never refund this budget.
        await query(`INSERT OR IGNORE INTO proofage_reservations(workspace_id,attempt_id,expires_at)
          SELECT ?,?,? WHERE (SELECT COUNT(*) FROM proofage_reservations WHERE workspace_id=?) < ?`,
          workspaceId,attemptId,expiresAt,workspaceId,maxReservations).run();
        const reservation=await openAttempt(attemptId);
        if(!reservation) return reply({error:'Free verification capacity reached.'},429);
        if(reservation.expires_at!==expiresAt||wallClock()>=expiresAt) return invalid();
        // Same create request and idempotency key on retries; never store the hosted URL.
        const data=await client.verifications().create({external_id:attemptId,callback_url:callback.href},{idempotencyKey:attemptId});
        const url=safeHostedLink(data?.url);
        if(!url||!uuid.test(data?.id??'')||data?.external_id!==attemptId||
          (reservation.verification_id&&reservation.verification_id!==data.id)||wallClock()>=expiresAt) return invalid();
        await query('UPDATE proofage_reservations SET verification_id=? WHERE workspace_id=? AND attempt_id=? AND (verification_id IS NULL OR verification_id=?)',
          data.id,workspaceId,attemptId,data.id).run();
        if ((await openAttempt(attemptId))?.verification_id!==data.id) return invalid();
        return reply({attemptId,url});
      }

      const reservation=await openAttempt(attemptId);
      if(!reservation?.verification_id||reservation.expires_at!==expiresAt) return reply({attemptId,decision:'pending'});
      const v=client.verifications(reservation.verification_id);
      const outcome=await v.get();
      if (outcome?.id!==reservation.verification_id||outcome?.external_id!==attemptId||
          outcome?.erasure!=null||outcome?.reauth!=null||wallClock()>=expiresAt) return invalid();
      if (knownPending.has(outcome.status)) return reply({attemptId,decision:'pending'});
      if (outcome.status==='declined') return reply({attemptId,decision:'failed'});
      if (outcome.status!=='approved') return invalid();

      if (expectedMode!=='live') return reply({attemptId,decision:'pending'});

      // ProofAge Private mode documents the age_threshold field for ID checks.
      // Only use the explicit result for this exact verification and threshold.
      // A null verdict can still be pending; generic approval is not age proof.
      const evidence=await v.estimation();
      if (evidence?.verification_id!==reservation.verification_id||
        evidence?.age_threshold?.minimum!==18||evidence.gender!==null||wallClock()>=expiresAt) return invalid();
      const passed=evidence.age_threshold.passed;
      if(passed===null)return reply({attemptId,decision:'pending'});
      if(passed===false)return reply({attemptId,decision:'failed'});
      if(passed!==true)return invalid();
      return reply({attemptId,decision:'passed',ageAtLeast18:true});
    } catch (error) {
      if (error?.statusCode===402&&error?.code==='PAYMENT_METHOD_REQUIRED') {
        return reply({error:'Free verification capacity reached.'},429);
      }
      return invalid();
    }
  }};
}
