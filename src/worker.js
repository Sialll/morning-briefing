import { refreshNews, BULLETINS } from "./news-catalog.js";
import { refreshSignals } from "./x-signals.js";
import { refreshArchive, ISSUE_SOURCES } from "./issue-feed.js";
import { refreshIndex, refreshCatalog, PUBLIC_TOPICS } from "./x-posts.js";
// Cloudflare Worker entry: 08:00~08:14 KST는 피드 수집 전용, 그 외에는 기존 스케줄을 그대로 사용해요.
import worker from "./index.js";
import { personalTick } from "./personal.js";
import { loadPrefs } from "./preferences.js";
import {
  collectFeed,
  ensureFeeds,
  kstCutoffFor,
  kstDateKey,
  kstParts,
} from "./index.js";

const MORNING_HOUR = 8;
const MORNING_LAST_MINUTE = 14;
const MAX_FEEDS_PER_TICK = 2;

export { collectFeed, ensureFeeds, kstCutoffFor, kstDateKey, kstParts };

function inMorningWindow(now) {
  const parts = kstParts(now);
  return parts.hour === MORNING_HOUR && parts.minute <= MORNING_LAST_MINUTE;
}

async function morningPendingFeeds(env, now) {
  const cutoffIso = kstCutoffFor(kstDateKey(now)).toISOString();
  const prefs = await loadPrefs(env.DB);
  const disabled = new Set(Array.isArray(prefs?.disabled) ? prefs.disabled : []);
  const result = await env.DB.prepare(
    `SELECT id FROM feeds
     WHERE enabled = 1
       AND (last_attempt_at IS NULL OR last_attempt_at < ?)
     ORDER BY last_attempt_at IS NULL DESC, last_attempt_at ASC, id ASC`
  ).bind(cutoffIso).all();
  return (result.results || []).filter((row) => !disabled.has(row.id));
}

async function morningTick(env, now) {
  await ensureFeeds(env);
  const pending = await morningPendingFeeds(env, now);
  if (!pending.length) return { type: "morning_wait", pending: 0 };
  // One feed per tick normally. Pair feeds only when the remaining minutes
  // would otherwise run out before generation starts at 08:15 KST.
  const ticksLeft = MORNING_LAST_MINUTE - kstParts(now).minute + 1;
  const count = Math.min(MAX_FEEDS_PER_TICK, Math.ceil(pending.length / ticksLeft));
  const [first, ...additional] = await Promise.all(
    pending.slice(0, count).map(async ({ id }) => ({
      feedId: id,
      result: await collectFeed(env, id),
    }))
  );
  const summary = { type: "morning_collect", ...first, pending: pending.length - count };
  if (additional.length) summary.additional = additional;
  return summary;
}

export default {
  async scheduled(event, env, ctx) {
    const now = new Date();
    const { hour, minute } = kstParts(now);
    // Reuse existing hourly collection triggers. Refresh only the fixed
    // reader defaults, independent of private preferences and paid summaries.
    const slot = [1,11,21,31,41].indexOf(minute);
    if (slot >= 0 && !inMorningWindow(now) && ctx?.waitUntil) {
      ctx.waitUntil(refreshIndex(env.DB, PUBLIC_TOPICS[slot],now,env).catch(()=>console.warn("public-x-feed refresh failed")));
    }
    // Spread four fixed X categories over the hour and read one public
    // domestic feed at a time. No extra cron or external AI requests.
    if(hour!==8&&env.ISSUE_ARCHIVE==="1"&&ctx?.waitUntil){
      const category=[51,8,24,40].indexOf(minute);
      if(category>=0)ctx.waitUntil(refreshCatalog(env.DB,now,env,category)
        .catch(()=>console.warn("public-x-feed catalog unavailable")));
      const news=[0,4,12,16,20,32,36,44,48,52].indexOf(minute);
      if(news>=0)ctx.waitUntil(refreshNews(env.DB,news%BULLETINS.length,now)
        .catch(()=>console.warn("publisher feed unavailable")));
    }
    // Reuse the existing ticks. Keep fixed public titles separate from the
    // private report pipeline, and never run Solar while refreshing this index.
    if (ctx?.waitUntil && env.ISSUE_ARCHIVE === "1" && minute % 4 === 2 && !inMorningWindow(now)) {
      const position=Math.floor(+now / 240000) % ISSUE_SOURCES.length;
      ctx.waitUntil(refreshArchive(env.DB, ISSUE_SOURCES[position],now).catch(()=>console.warn("issue archive failed")));
    }
    // The existing ten-minute triggers share a D1 snapshot. Only the :31
    // pass is allowed to open an isolated browser for public index links.
    if (ctx?.waitUntil && env.X_SIGNALS==="1" && minute % 10 === 1 && hour!==8) {
      ctx.waitUntil(refreshSignals(env,now,minute===31).catch(()=>console.warn("public reaction refresh failed")));
    }
    const scheduledSearch = hour === 8 && minute >= 16 && minute <= 29;
    const catchUp = (hour > 8 || (hour === 8 && minute >= 30)) && minute % 2 === 0;
    if (scheduledSearch || catchUp) {
      // Do not block publication if a search provider is slow or unavailable.
      const job = personalTick(env, now, catchUp).catch(() => console.warn("개인 브리핑 수집 실패"));
      if (ctx?.waitUntil) ctx.waitUntil(job);
      else await job;
    }
    if (!inMorningWindow(now)) {
      return worker.scheduled(event, env, ctx);
    }
    const result = await morningTick(env, now);
    console.log(JSON.stringify({
      trigger: event?.cron || "scheduled",
      now: now.toISOString(),
      ...result,
    }));
    return result;
  },
  async fetch(request, env, ctx) {
    return worker.fetch(request, env, ctx);
  },
};
