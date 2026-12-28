// One reader tab only. This is client code, injected next to the nonce-protected
// UI script; the server never writes visitor queries into D1 or a shared cache.
export const lookupCacheScript = String.raw`
const lookupWithCache = (() => {
  const bucket = 'morning.reader.recent.v1';
  const lifetime = 5 * 60 * 1000;
  const staleLifetime=86400000;
  const records = new Map();
  function valid(entry) {
    const age = Date.now() - entry?.savedAt;
    return age >= 0 && age < (entry?.x ? staleLifetime : lifetime) && Array.isArray(entry.value?.items)
      && entry.value.items.length <= 15 && Array.isArray(entry.value.registered)
      && entry.value.registered.length <= 5 && (entry.value.items.length || entry.value.registered.length)
      && ['ok','partial'].includes(entry.value.status)
      && Number.isFinite(Date.parse(entry.value.asOf));
  }
  function prune() {
    for (const [k, v] of records) if (!valid(v)) records.delete(k);
    while (records.size > 24) records.delete(records.keys().next().value);
    try {
      if (records.size) sessionStorage.setItem(bucket, JSON.stringify([...records]));
      else sessionStorage.removeItem(bucket);
    } catch { /* Storage can be blocked. The in-memory copy still works. */ }
  }
  try {
    const saved = JSON.parse(sessionStorage.getItem(bucket) || '[]');
    for (const [key,entry] of saved) {
      if (typeof key !== 'string' || !entry || typeof entry!=='object') continue;
      // Records saved before the X fallback was introduced lack the x flag.
      // Determine their route from the structured key, not from their contents.
      try{entry.x=JSON.parse(key)[0]==='/api/now/x';}catch{continue;}
      if(valid(entry))records.set(key,entry);
    }
  } catch { /* No access to session storage or a corrupt record. */ }
  prune();

  async function lookupWithCache(post, path, payload, signal, registered = []) {
    if (path !== '/api/now/search' && path !== '/api/now/x') return post(path, payload, signal);
    const key = JSON.stringify([path,payload.daily ? payload.day : 'live',payload.keyword.trim().replace(/\s+/g,' ')]);
    if (payload.daily && !payload.day) return post(path, payload, signal);
    prune();
    const previous = records.get(key);
    const recent=prior=>{
      if(!prior || !valid(prior))return null;
      if(path!=='/api/now/x')return prior.value;
      const cutoff=payload.daily ? Date.parse(payload.day+'T08:00:00+09:00') : Date.parse(payload.asOf)||Date.now();
      const items=prior.value.items.filter(item=>{
        const age=cutoff-Date.parse(item.publishedAt);
        return age>=0 && age<staleLifetime;
      });
      return items.length?{...prior.value,items}:null;
    };
    const snapshot=recent(previous);
    if (snapshot && !payload.retry && !(Date.parse(snapshot.retryAt)<=Date.now()) && Date.now()-previous.savedAt<lifetime) return { ...snapshot, cached:true };
    let result;
    try {
      result = await post(path, payload, signal);
    } catch (err) {
      if (signal?.aborted || !recent(previous)) throw err;
      result = {status:'error',items:[]};
    }
    if (signal?.aborted) throw new Error('취소된 조회예요.');
    // A failed refresh must never extend a previous snapshot's expiry.
    const backup=recent(previous);
    if (backup && (result.status === 'error' ||
        (result.status === 'partial' && !result.items?.length))) {
      return { ...backup, cached:true, status:'partial',retryAt:result.retryAt,retryProvider:result.retryProvider,reason:result.reason,
        warning:path==='/api/now/x'?'공개 색인 연결이 지연돼 이 탭에서 확인한 같은 기간의 X 글만 보여 드려요.':'새 결과를 받지 못해 직전 조회 결과를 보여 드려요.' };
    }
    // Keep the edition's registered articles and search results together.
    const value = { ...result, registered, cached:false, asOf:result.asOf || payload.asOf || new Date().toISOString() };
    if (registered.length && value.status === 'empty') value.status = 'ok';
    const entry = { savedAt: Date.now(), x:path==='/api/now/x', value };
    if (valid(entry)) {
      records.delete(key);
      records.set(key, entry);
    } else if (result.status === 'empty') records.delete(key);
    prune();
    return value;
  }
  lookupWithCache.persist=prune;
  return lookupWithCache;
})();
`;
