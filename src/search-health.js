// Only indexes built from fixed public topics may acquire state in D1.
// A failed refresh has its own row so the last good content cannot be lost.
const valid=/^reader-x-(?:v1:[0-4]|catalog:v1:[0-3])$/;
const codes=/^(?:RSS HTTP \d{3}|RSS too large|index|timeout|format|transport|busy|unavailable|cooldown)$/;
export function failureKey(id){
  if(!valid.test(id))throw Error("unknown index");
  return "fail-v1:"+id;
}
const stamp=ms=>new Date(ms).toISOString();
const time=s=>Date.parse(s);
const decode=s=>{try{return JSON.parse(s);}catch{return null;}};

export function problemInfo(err){
  const reason=err?.name==="AbortError"?"timeout":codes.test(err?.message)?err.message:"unavailable";
  const until=Number(err?.until);
  return {reason,...(Number.isFinite(until)&&until>Date.now()?{retryAt:stamp(until)}:{}),
    ...(err?.blocked?{deferred:true}:{})};
}
export async function recordFailure(db,id,err,at){
  const key=failureKey(id);
  const meta={reason:codes.test(err?.reason)?err.reason:"unavailable"};
  if(Number.isFinite(time(err?.retryAt)))meta.retryAt=stamp(time(err.retryAt));
  if(err?.deferred){
    meta.deferred=true;
    const prev=await db.prepare("SELECT value,updated_at FROM meta WHERE key=?").bind(key).first();
    meta.attempt=decode(prev?.value)?.attempt||null;
  }else meta.attempt=at.toISOString();
  await db.prepare("INSERT INTO meta(key,value,updated_at) VALUES(?,?,?) "+
    "ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at WHERE meta.updated_at<excluded.updated_at")
    .bind(key,JSON.stringify(meta),at.toISOString()).run();
}
// A later outage can extend the provider-wide pause after an individual
// slot was last checked. Keep per-slot attempt and success timestamps.
export function withSharedWait(slot,provider){
  if(!slot?.reason||provider?.status!=="waiting"||!Number.isFinite(time(provider.retryAt))||
    time(slot.retryAt)>=time(provider.retryAt))return slot;
  return {...slot,status:"waiting",retryAt:provider.retryAt,
    reason:codes.test(provider.reason)?provider.reason:slot.reason};
}
export function indexHealth(row,failure,now,threshold=90*60000){
  const last=time(row?.updated_at),event=time(failure?.updated_at);
  const meta=decode(failure?.value);
  const failed=event<=+now&&(!(last<=+now)||event>last)&&codes.test(meta?.reason);
  const attempt=failed&&time(meta?.attempt)<=+now?time(meta.attempt):0;
  const success=last<=+now?last:0;
  const checked=Math.max(attempt,success);
  const waiting=failed&&time(meta.retryAt)>+now;
  const status=failed?(waiting?"waiting":meta.deferred?"retry":"error"):
    !success?"pending":+now-last>threshold?"stale":"ok";
  return {status,last:success?stamp(success):null,checked:checked?stamp(checked):null,
    ...(failed?{reason:meta.reason,failedAt:meta.deferred?null:stamp(event)}:{}),
    ...(waiting?{retryAt:stamp(time(meta.retryAt))}:{})};
}
