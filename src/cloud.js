// Keep Cloudflare-specific RPC types outside the directly testable ES modules.
import { DurableObject } from "cloudflare:workers";
import { SearchRelay as Gate } from "./search-relay.js";
export { default } from "./worker.js";
export class SearchRelay extends DurableObject {
  constructor(ctx,env){
    super(ctx,env);
    this.gate=new Gate(ctx,env);
  }
  fetch(request){return this.gate.fetch(request);}
  // A caller can supply a one-request callback for an already validated
  // Google RSS feed. The coordinator owns admission, timing and backoff.
  searchOnce(job,read){return this.gate.searchOnce(job,read);}
}
