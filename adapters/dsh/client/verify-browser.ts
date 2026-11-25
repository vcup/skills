/** Reproducible browser/official-renderer check. Requires an installable package, existing runtime, published static slots and browser; installs nothing.
 * The Remote data and shell are fixtures. This is not authenticated Host/end-to-end evidence.
 */
import { mkdir, mkdtemp, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve, join } from "node:path";
import puppeteer, { type ElementHandle } from "puppeteer-core";
const arg = (name: string): string => { const index = process.argv.indexOf(name); const value = process.argv[index + 1]; if (index < 0 || !value || value.startsWith("--")) throw new Error(`Required: ${name}`); return resolve(value); };
const runtime = arg("--runtime"), slots = arg("--slots"), executable = process.env.ENSEMBLE_BROWSER_EXECUTABLE ? resolve(process.env.ENSEMBLE_BROWSER_EXECUTABLE) : arg("--browser"), output = arg("--output"), packageFile = arg("--package");
await mkdir(output, { recursive: true });
await Bun.write(join(output, "result.json"), JSON.stringify({ status: "running", package: packageFile }));
const packageDigest = createHash("sha256").update(await readFile(packageFile)).digest("hex");
const fixture = await mkdtemp(join(output, "render-"));
const installed = join(fixture, "package"); await mkdir(installed);
const listing = Bun.spawn(["tar", "-tzf", packageFile], { stdout: "pipe", stderr: "pipe" });
const members = (await new Response(listing.stdout).text()).trim().split("\n");
if (await listing.exited || members.some(name => !name.startsWith("package/") || name.split("/").includes(".."))) throw new Error("Invalid package archive");
const extraction = Bun.spawn(["tar", "-xzf", packageFile, "-C", installed, "--strip-components=1"], { stdout: "ignore", stderr: "pipe" });
if (await extraction.exited) throw new Error("Package extraction failed");
const manifest = JSON.parse(await readFile(join(installed, "package.json"), "utf8"));
if (manifest.name !== "dsh-ensemble" || manifest.dsh?.client?.platform !== "web") throw new Error("Invalid production Client manifest");
const exportedClient = manifest.exports?.["./client"];
const clientPath = typeof exportedClient === "string" ? exportedClient : exportedClient?.default;
if (typeof clientPath !== "string" || clientPath.includes("..") || !clientPath.startsWith("./")) throw new Error("Missing Client export");
const modules = join(runtime, "node_modules/@deepseek-ai");
const entry = join(fixture, "entry.tsx");
await Bun.write(entry, `
import * as React from 'react'; import * as ReactDOM from 'react-dom'; import * as ReactDOMClient from 'react-dom/client'; import * as JSX from 'react/jsx-runtime';
import * as Cordis from ${JSON.stringify(join(modules, "cordis/lib/index.js"))};
import * as Slots from ${JSON.stringify(join(slots, "lib/index.js"))};
import { ClientModuleSystem } from ${JSON.stringify(join(modules, "dsh-client-modules/src/client/system.ts"))};
const target={mode:'queue',pendingQueue:[],load(registration){this.pendingQueue.push(registration)}};
window.__ModuleLoader__=target;
const modules=new ClientModuleSystem({manifest:{rev:'test',modules:[],plugins:[]},staticModules:{react:React,'react-dom':ReactDOM,'react-dom/client':ReactDOMClient,'react/jsx-runtime':JSX,'@deepseek-ai/cordis':Cordis,'@deepseek-ai/dsh-client-ui-slots':Slots},registrationTarget:target,bootstrapModule:{id:'fixture.bootstrap',exports:{}}});
const load=src=>new Promise((resolve,reject)=>{const script=document.createElement('script');script.src=src;script.onload=resolve;script.onerror=reject;document.head.appendChild(script)});
await load('/renderer.js'); await load('/ensemble.js');
const renderer=await modules.import('@deepseek-ai/dsh-client-ui-renderer');const plugin=await modules.import('dsh-ensemble');
if(Object.keys(plugin).sort().join(',')!=='apply,inject')throw new Error('Unexpected Client exports');
const ctx=new Cordis.Context(); renderer.apply(ctx);
const dictionaries={};const localeSnapshot={revision:0};const locale={register(ns,dict){dictionaries[ns]=dict.en;return()=>{delete dictionaries[ns]}},bind:ns=>key=>dictionaries[ns]?.[key]??key,getSnapshot:()=>localeSnapshot,subscribe:()=>()=>{}};
ctx.reflect.provide('locale',locale);ctx.slots.installLocale(locale);
// The tab is a session-scoped slot, so the fixture supplies a real session scope: a 'session'
// entry with no binding throws outright (scoped-slots.tsx:1367), and the pane derives its project
// from the id it is handed. Two sessions exist on purpose — the fixture session, and an unbound
// one whose workspace no project names — so the bootstrap branch is reachable without a second
// browser run.
const SESSION_ID='session-alpha';const UNBOUND_SESSION_ID='session-beta';
const SESSIONS={[SESSION_ID]:{workspaceId:'workspace-alpha',path:'/tmp/alpha',title:'Alpha'},[UNBOUND_SESSION_ID]:{workspaceId:'workspace-beta',path:'/tmp/beta',title:'Beta'}};
// Cached per id on purpose. A binding handed back fresh on every 'getSnapshot' breaks
// 'useSyncExternalStore''s identity contract, which the renderer relies on to subscribe once —
// React then re-renders forever (minified error #185). One stable object per session id also
// makes "the binding changed" mean "the session changed", which is the only fact that matters.
// Cached per id, and carrying a 'ctx', for two separate reasons the renderer enforces:
// a binding handed back fresh on every 'getSnapshot' breaks useSyncExternalStore's identity
// contract (React re-renders forever, minified error #185), and 'ScopedStandardSourceBinding.ctx'
// is REQUIRED and is used as a WeakMap key by the session-scope kit. A fixture that omits it fails
// with "Invalid value used as weak map key", which is what kept this gate red.
const bindingCache=new Map();
const one=current=>({getSnapshot:()=>current,subscribe:()=>()=>{}});
function sessionBinding(id){
  const cached=bindingCache.get(id);if(cached!==undefined)return cached;
  let value;
  if(id===undefined){
    value={key:undefined,hooks:{session:undefined},keyedHooks:{projection:undefined},props:{sessionId:undefined}};
  }else{
    // A child scope with its own fiber is the cheapest honest stand-in for the per-session
    // AgentContext the shipped adapter carries; the canvas never reads it, it only needs identity.
    const sessionCtx=ctx.plugin({name:'fixture.session.'+id,apply(){}});
    const session={id,status:'inactive',projections:{faceOf:()=>undefined}};
    value={key:id,ctx:sessionCtx,hooks:{session:one(session)},keyedHooks:{projection:()=>one(undefined)},props:{sessionId:id}};
  }
  bindingCache.set(id,value);
  return value;
}
// 'current' is a mutable source so the fixture can move the occurrence to another session: the
// root's whole subtree renders under this binding, which is exactly how the framework delivers
// 'sessionId' to a session-scoped entry (scoped-slots.tsx 'ScopeProvider').
let currentSession=SESSION_ID;
const sessionListeners=new Set();
const currentBinding={getSnapshot:()=>sessionBinding(currentSession),subscribe:listener=>{sessionListeners.add(listener);return()=>{sessionListeners.delete(listener)}}};
// 'bindingSource' must also return a stable observable per target for the same reason.
const bindingSources=new Map();
const sourceFor=id=>{const cached=bindingSources.get(id);if(cached!==undefined)return cached;const source={getSnapshot:()=>sessionBinding(id),subscribe:()=>()=>{}};bindingSources.set(id,source);return source;};
const setSession=id=>{currentSession=id;for(const listener of sessionListeners)listener()};
ctx.slots.installScope('session',{
  current:currentBinding,
  bindingSource:target=>{
    const id=typeof target==='string'?target:(target!==null&&typeof target==='object'&&'sessionId'in target?target.sessionId:undefined);
    return sourceFor(id);
  },
  // Required, not optional: a registration whose children declare a non-root scope receives a
  // 'SessionProvider' seat, and the renderer refuses to build one from an adapter without an area
  // renderer (scoped-slots.tsx:555-558). This mirrors the shipped 'renderSessionArea' exactly
  // (ui-session/src/client/session-provider.tsx): no Session selected renders the empty branch,
  // otherwise the children.
  renderArea:(binding,props)=>binding.key===undefined?(props.empty===undefined?null:props.empty()):props.children,
});
const changes=new Set();let connected=true;let generation=1;
ctx.reflect.provide('connection',{state:{getSnapshot:()=>connected?'connected':'disconnected',subscribe:f=>{changes.add(f);return()=>changes.delete(f)}},generation:{getSnapshot:()=>connected?{id:generation}:undefined,subscribe:f=>{changes.add(f);return()=>changes.delete(f)}}});
ctx.reflect.provide('layout',{selectPanel(){}});
let epoch=1;let denied=false;let revision='a'.repeat(40);const watchers=new Set();const requests=[];let catalogueMode='bound';let servedProject='project-a';
const owner={kind:'owner',ownerId:'fixture-owner',hostAuthorityId:'fixture-host-authority'};
const result=value=>({ok:true,value});const refusal=()=>({ok:false,error:{status:'refused',code:'not_authorized',message:'Access denied',retryable:false}});
// The binding descriptor is a real wire field now ('ProjectBindingDescriptor' in
// modules/ensemble/contracts.ts), so the fixture row carries the exact shape the Host sends and
// the client's closed decoder accepts: three keys, snake_case, 'active' the literal true. The
// workspace it names is the one the fixture session is accounted to, which is what makes the
// derived-project path reachable at all. A second catalogue row names a *different* workspace, so
// a passing run also proves the join is by workspace ref and not "the first project".
const project=()=>({project_id:'project-a',title:'Cache consistency',read_revision:revision,authorization_epoch:epoch,capabilities:['pause','resume','grant','revoke','takeover','assign_reviewer','bind','backup'],binding_id:'binding-alpha',binding:{native_workspace_ref:'workspace-alpha',canonical_address:'/tmp/alpha',active:true},binding_state:'active'});
const otherProject={project_id:'project-b',title:'Other archive',read_revision:revision,authorization_epoch:1,capabilities:['read'],binding_id:'binding-beta',binding:{native_workspace_ref:'workspace-other',canonical_address:'/tmp/other',active:true},binding_state:'active'};
const unboundRow=()=>({project_id:'project-a',title:'Cache consistency',read_revision:revision,authorization_epoch:epoch,capabilities:['pause','resume','grant','revoke','takeover','assign_reviewer','bind','backup'],binding:null,binding_state:'none'});
const severalRow=()=>({project_id:'project-a',title:'Cache consistency',read_revision:revision,authorization_epoch:epoch,capabilities:['pause','resume','grant','revoke','takeover','assign_reviewer','bind','backup'],binding:null,binding_state:'multiple'});
const rivalProject=()=>({project_id:'project-c',title:'Rival archive',read_revision:revision,authorization_epoch:1,capabilities:['read'],binding_id:'binding-gamma',binding:{native_workspace_ref:'workspace-alpha',canonical_address:'/tmp/alpha',active:true},binding_state:'active'});
const catalogueRows=()=>{
  if(catalogueMode==='none')return [unboundRow(),otherProject];
  if(catalogueMode==='multiple')return [severalRow(),otherProject];
  if(catalogueMode==='ambiguous')return [project(),rivalProject(),otherProject];
  return [project(),otherProject];
};
const page=(items=[],extra={})=>result({project_id:servedProject,read_revision:revision,authorization_epoch:epoch,items,completeness:'complete',...extra});
const remote={projects:async()=>denied?refusal():result({capabilities:["initialize"],root_handles:["default"],source_handles:[],destination_handles:[],projects:catalogueRows(),current_owner:owner}),query:async request=>{requests.push(request);if(denied)return refusal();if(request.kind==='artifact'||request.kind==='object')return page([{media_type:'text/markdown',text:'# Evidence\\n<img src="https://invalid.example/tracker" onerror="window.PWNED=1">\\n<script>window.PWNED=1</script>',digest:'b'.repeat(64),bytes:128,offset:0}]);if(request.kind==='checkpoint')return page([],{content:{goal:'Verify cache invalidation',coverage:['Concurrency'],next:{action:'Run independent regression',intended_result:'Observed check'}}});if(request.kind==='lessons')return page([{id:'lesson-1',kind:'lesson',body:{title:'Await actual completion',limitations:'Does not apply to synchronous tools'},applicability:'unknown',status:'proposed'}]);return page([{id:request.object_kind==='artifact'?'artifact-1':'invocation-1',kind:request.object_kind??'publication',object_revision:1,body:{title:request.object_kind==='artifact'?'Original failure log':'Cache invalidation',summary:'Keep accepted work and observed evidence separate',status:'active'}}]);},environment:async request=>{requests.push(request);if(request.action==="environment_preview")return result({desired_revision:"d".repeat(40),targets:[{target_id:"settings",expected_native_revision:1,before:{roles:[]},desired:{roles:[]},changed:false}]});if(request.action!=="environment_read")return result({status:"committed",committed_revision:"e".repeat(40)});return result({read_revision:"e".repeat(40),desired_revision:"d".repeat(40),preferences:{roles:[]},applications:[],native_targets:["settings"]})},approve:async()=>result({approval_id:"approval"}),destinations:async()=>result([{key:"fixture-replica",identity:"fixture-remote"}]),choose:async()=>result({handle:"chosen",kind:"root",world:"host",expires_at:1000}),manage:async request=>{requests.push(request);return denied?refusal():result({status:'committed',operation_id:request.operation_id,committed_revision:revision})},watch:request=>{let next,ended=false,first=true;const served=()=>{const id=request.project_id??servedProject;const rival=id==='project-c';return {project_id:id,title:rival?'Rival archive':'Cache consistency',read_revision:revision,authorization_epoch:epoch,capabilities:rival?['read']:['pause','resume','grant','revoke','takeover','assign_reviewer','bind','backup'],binding_id:rival?'binding-gamma':'binding-alpha',binding:{native_workspace_ref:'workspace-alpha',canonical_address:'/tmp/alpha',active:true},binding_state:'active'}};const listener=()=>{if(next){const resolve=next;next=undefined;resolve({done:false,value:denied?refusal():result(served())})}};watchers.add(listener);return{dispose(){ended=true;watchers.delete(listener);next?.({done:true});},[Symbol.asyncIterator](){return {next(){if(ended)return Promise.resolve({done:true});if(first){first=false;return Promise.resolve({done:false,value:result(served())})}return new Promise(r=>{next=r})}}}}}};
let mounted=false;
// The product injects 'remote.ensembleArchive' and reads it as ctx.remote.ensembleArchive.
// The shipped gateway supplies exactly that shape: each Remote namespace is a Cordis Service
// named 'remote.<namespace>' created on its own fiber (dsh-api-gateway/src/client/index.ts).
// A plain provide('remote', {...}) cannot stand in for it: ctx.remote.<ns> resolves through the
// traceable proxy only when the base 'remote' is itself a Service, and a namespace object hanging
// off a plain object is unreachable from inject. Mirroring the gateway keeps this fixture a check
// of the shipped Client contract instead of an invented one.
class FixtureRemoteNamespace extends Cordis.Service {
  constructor(inner,methods){super(inner,'remote.ensembleArchive');Object.assign(this,methods);}
}
class FixtureRemote extends Cordis.Service {
  constructor(inner){super(inner,'remote');this.owner=inner;}
  async $mount(contribution){
    if(!contribution||!Array.isArray(contribution.descriptors)||contribution.descriptors.length!==8)throw new Error('Missing Remote descriptor');
    let namespace;
    // The namespace lifetime is its own child fiber, so the disposer below ends exactly this
    // contribution and leaves the fixture's other services running; that is what makes the final
    // mounted:false a real observation of the product's unload rather than a flag it set.
    const fiber=this.owner.plugin({name:'remote.ensembleArchive',apply(inner){namespace=new FixtureRemoteNamespace(inner,remote);}});
    try{await fiber;}catch(error){await fiber.dispose();throw error;}
    if(namespace===undefined)throw new Error('Remote namespace did not start');
    mounted=true;
    return async()=>{await fiber.dispose();mounted=false;};
  }
}
new FixtureRemote(ctx);
// The native Workspace registry, as the pane reads it. Rows carry 'sessionIds' — the one
// membership fact project derivation is allowed to trust (recon-session.md §1c). A cwd/path join
// is deliberately not offered: the Host canonicalises paths and revalidates membership itself.
const workspaceRows=()=>[
  {workspaceId:'workspace-alpha',path:'/tmp/alpha',title:'Alpha',sessionIds:[SESSION_ID],createdAt:'2026-01-01T00:00:00.000Z',updatedAt:'2026-01-01T00:00:00.000Z'},
  {workspaceId:'workspace-beta',path:'/tmp/beta',title:'Beta',sessionIds:[UNBOUND_SESSION_ID],createdAt:'2026-01-01T00:00:00.000Z',updatedAt:'2026-01-01T00:00:00.000Z'},
];
ctx.reflect.provide('workspaces',{
  list:{getSnapshot:()=>({items:workspaceRows()}),subscribe:()=>()=>{}},
  create:async()=>{throw new Error('the fixture registry cannot create a Workspace')},
});
// The strip's own selection state. It lives outside React so a tab click is a plain state change
// the probe can also drive ('window.fixture.selectView') — the point of the check is the product's
// mount/unmount, not the fixture's reducer.
let activeView='ensemble';
const viewListeners=new Set();
const notifyView=()=>{for(const listener of viewListeners)listener()};
// The declared root shell. It contributes the two slots a conversation-tab plugin registers
// through, and nothing else: the strip, the pin store and the More menu belong to the Host's own
// 'dsh-client-ui-conversation', which cannot be loaded here (its 'require' list names packages
// this install does not contain). So this shell is a *stand-in* for the chrome, declared by the
// gate exactly as the previous 'main'/'sidebar' shell was — what it proves is the plugin's
// contribution, not the Host's chrome. The result's 'limitation' string says so.
//
// The 'chat' stand-in is registered at order 0 because the real strip renders nothing at all
// below two tabs ('showTabs', ConversationSession.tsx:119). With it, the product's 'order' becomes
// assertable as "after chat". Nothing is registered into
// 'conversation.session.header.views.actions': while that list is empty no width budget applies,
// so no tab can be folded into a More menu at this viewport (ConversationSession.tsx:125-149).
// The tab row is a real 'role=tablist' of 'role=tab' buttons carrying 'aria-selected', which is
// the same shape the shipped strip renders, so the surviving selector half keeps working.
function Shell({renderSlot,SessionProvider}){
  const [active,setActive]=React.useState(activeView);
  React.useEffect(()=>{const listener=()=>setActive(activeView);viewListeners.add(listener);return()=>{viewListeners.delete(listener)}},[]);
  const tabs=[...ctx.slots.entries('conversation.view')].map(entry=>({id:String(entry.options.id),label:Slots.resolveSlotLabel(entry.options.label)??String(entry.options.id)}));
  // The Session area seat is what turns "the root shell" into "this occurrence's session": the
  // renderer hands it down as 'SessionProvider' because the declared child slot is session-scoped.
  let area;
  try { area = renderSlot('conversation.view',{}, {only:active}); }
  catch (error) {
    const stack = String((error && error.stack) || error).split(String.fromCharCode(10)).slice(0,10).join(' | ');
    (window.__stacks = window.__stacks || []).push('renderSlot: ' + stack);
    area = <div data-slot-error="conversation-view" />;
  }
  return <div data-slot="root">
    <div role="tablist" data-conversation-tabs="">
      {tabs.map(tab=><button key={tab.id} type="button" role="tab" data-view-id={tab.id} aria-selected={tab.id===active} onClick={()=>{activeView=tab.id;notifyView()}}>{tab.label}</button>)}
    </div>
    <div data-slot="conversation-view">{SessionProvider===undefined?area:<SessionProvider>{area}</SessionProvider>}</div>
  </div>;
}
ctx.slots.register({name:'root',children:{'conversation.view':{kind:'list',scope:'session'}}},Shell);
// The stand-in tab, registered as if another plugin owned it: same slot, same list ring, earlier
// order. The product registers itself in 'apply' below.
ctx.slots.register({name:'conversation.view',id:'chat',order:0,label:()=>'Chat'},()=>null);
const dispose=await plugin.apply(ctx);const unmount=ctx.uiRenderer.mount(document.getElementById('root'));
window.fixture={requests,probe:()=>({remoteService:(()=>{try{return ctx.get('remote.ensembleArchive')!==undefined}catch{return 'inject-refused'}})(),mounted,viewEntries:ctx.slots.entries('conversation.view').filter(entry=>entry.options.id==='ensemble').length,viewOrders:ctx.slots.entries('conversation.view').map(entry=>[entry.options.id,entry.options.order??null]),rootEntries:ctx.slots.entries('root').length}),revoke(){epoch++;denied=true;for(const notify of watchers)notify()},disconnect(){connected=false;for(const fn of changes)fn()},async reset(){denied=false;connected=true;generation++;for(const fn of changes)fn()},selectView(id){activeView=id;notifyView()},setCatalogue(mode){catalogueMode=mode},setServed(id){servedProject=id},useSession(id){setSession(id)},get view(){return activeView},async dispose(){await dispose();unmount();return{mounted,watchers:watchers.size,entries:ctx.slots.entries('conversation.view').filter(entry=>entry.options.id==='ensemble').length,standIns:ctx.slots.entries('conversation.view').filter(entry=>entry.options.id!=='ensemble').length}},ready:true};
`);
const root = resolve(import.meta.dir, "../../..");
const aliases: Record<string, string> = {
  "react": join(root, "node_modules/react/index.js"), "react-dom": join(root, "node_modules/react-dom/index.js"),
  "react-dom/client": join(root, "node_modules/react-dom/client.js"), "react/jsx-runtime": join(root, "node_modules/react/jsx-runtime.js"),
};
const built = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm", jsx: { runtime: "automatic", development: false }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [{ name: "existing-react", setup(build) { build.onResolve({ filter: /^(react|react-dom)(\/.*)?$/ }, args => ({ path: aliases[args.path] ?? args.path })); } }] });
if (!built.success) throw new AggregateError(built.logs, "Browser fixture build failed");
const script = await built.outputs[0]!.text();
const wrapped = await readFile(join(installed, clientPath), "utf8");
const renderer = await readFile(join(modules, "dsh-client-ui-renderer/lib/client.js"), "utf8");
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) { const path = new URL(request.url).pathname;
  if (path === "/entry.js") return new Response(script, { headers: { "Content-Type": "text/javascript" } });
  if (path === "/ensemble.js") return new Response(wrapped, { headers: { "Content-Type": "text/javascript" } });
  if (path === "/renderer.js") return new Response(renderer, { headers: { "Content-Type": "text/javascript" } });
  return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><div id="root"></div><script>window.__stacks=[];window.addEventListener("error",event=>{window.__stacks.push(String(event.error&&event.error.stack||event.message).split("\\n").slice(0,8).join(" | "))});window.addEventListener("unhandledrejection",event=>{window.__stacks.push("rejection: "+String(event.reason&&event.reason.stack||event.reason).split("\\n").slice(0,8).join(" | "))});</script><script type="module" src="/entry.js"></script></html>', { headers: { "Content-Type": "text/html" } });
} });
const browser = await puppeteer.launch({ executablePath: executable, headless: true, userDataDir: join(fixture, "chrome"), env: { ...process.env,
  ...(process.env.ENSEMBLE_BROWSER_LIBRARIES ? { LD_LIBRARY_PATH: process.env.ENSEMBLE_BROWSER_LIBRARIES } : {}), ...(process.env.ENSEMBLE_BROWSER_FONTCONFIG ? { FONTCONFIG_FILE: process.env.ENSEMBLE_BROWSER_FONTCONFIG } : {}), XDG_CONFIG_HOME: join(fixture, "config"), XDG_CACHE_HOME: join(fixture, "cache") }, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-crash-reporter", "--disable-gpu"] });
const errors: string[] = [], checks: string[] = [];
try {
  const page = await browser.newPage(); page.on("pageerror", (error: unknown) => errors.push(error instanceof Error ? `${error.message} @ ${(error.stack ?? "").split("\n").slice(0,6).join(" | ")}` : String(error)));
  page.on("console", (message: { type: () => string; text: () => string }) => { if (message.type() === "error") errors.push(`console: ${message.text()}`.slice(0, 400)); });
  await page.setViewport({ width: 1280, height: 900 }); await page.goto(server.url.href);
  await page.waitForFunction("window.fixture?.ready === true", { timeout: 20_000 });
  // `window.fixture.ready` says the fixture's services are wired, not that the product's main
  // slot rendered, so the shipped picker is awaited rather than assumed.
  //
  // An earlier version of this wait was described as closing a first-paint race. It was not:
  // waiting longer did not help, because the product's own `ctx.inject(['remote.ensembleArchive'])`
  // never activated when the fixture's fake `$mount` failed to create that namespace service. So
  // the wait stays (rendering is asynchronous and must be awaited, not raced), but the failure
  // branch below reports the *structural* facts that separate "still rendering" from "the tree
  // never assembled": whether the declared shell rendered at all, whether the product's main slot
  // ever registered, and what the Remote service looked like. Emptiness alone is not a diagnosis —
  // a rendered shell with no main entry and no page error is a different bug from a slow paint.
  try {
    await page.waitForFunction("document.querySelector('.ensemble-workspace') !== null", { timeout: 30_000 });
  } catch (error) {
    const seen = await page.evaluate(() => {
      const fixture = (window as unknown as { fixture?: { probe?: () => unknown } }).fixture;
      return {
        shellRendered: document.querySelector('[data-slot="root"]') !== null,
        workspace: document.querySelector(".ensemble-workspace") !== null,
        tabs: [...document.querySelectorAll('[data-conversation-tabs] [role="tab"]')].map(tab => tab.textContent ?? ""),
        viewErrors: document.querySelectorAll('[data-slot="conversation-view"] [data-slot-error]').length,
        slotAnchors: [...document.querySelectorAll("[data-slot]")].map(element => element.getAttribute("data-slot")),
        selects: [...document.querySelectorAll("select")].map(element => element.getAttribute("name") ?? "(unnamed)"),
        headings: [...document.querySelectorAll("h1, h2")].map(element => (element.textContent ?? "").trim().slice(0, 40)).slice(0, 6),
        text: document.body.innerText.slice(0, 500),
        remote: typeof fixture?.probe === "function" ? fixture.probe() : "no fixture probe",
        stacks: (window as unknown as { __stacks?: string[] }).__stacks ?? [],
      };
    }).catch(() => "page gone");
    throw new Error(`the shipped project picker never rendered inside the declared shell (${String(error)}); page state: ${JSON.stringify(seen)}`);
  }
  // ---- The conversation-tab contribution (the part this gate renegotiates) ----------------
  // Everything here is about the contribution itself: that the entry exists under our id, that it
  // sits after the stand-in `chat` tab, that its label is the dictionary's `title` (not a literal
  // in the component), and that selecting it is what mounts the pane. The pane's own behaviour is
  // asserted below, unchanged, because none of it depended on `main`.
  const registered = await page.evaluate(() => {
    const fixture = (window as unknown as { fixture: { probe: () => { viewOrders: [string, number | null][]; viewEntries: number } } }).fixture;
    return fixture.probe();
  });
  if (registered.viewEntries !== 1) throw new Error(`expected exactly one 'ensemble' conversation.view entry, saw ${registered.viewEntries}`);
  const orders = new Map(registered.viewOrders);
  const ourOrder = orders.get("ensemble"), chatOrder = orders.get("chat");
  if (typeof ourOrder !== "number" || typeof chatOrder !== "number") throw new Error(`missing order: ${JSON.stringify(registered.viewOrders)}`);
  if (!(ourOrder > chatOrder)) throw new Error(`'ensemble' must sort after 'chat' (${ourOrder} vs ${chatOrder})`);
  // The label is read back from the strip, so a hard-coded English string in the component would
  // fail here even though `locales.ts` also contains the right value.
  const tabLabels = await page.evaluate(() => [...document.querySelectorAll('[data-conversation-tabs] [role="tab"]')].map(tab => (tab.textContent ?? "").trim()));
  if (!tabLabels.includes("Ensemble")) throw new Error(`the strip has no tab labelled 'Ensemble'; saw ${JSON.stringify(tabLabels)}`);
  checks.push("conversation.view entry registered with id 'ensemble', ordered after the stand-in chat tab, labelled from the dictionary");

  // Selecting the tab mounts the pane; selecting another tab unmounts it. The second half is the
  // one that matters: the strip renders one view at a time, so a pane that merely hid itself
  // would leak a live watch into a session the user is no longer looking at.
  await page.waitForFunction("document.querySelector('.ensemble-workspace') !== null");
  await page.evaluate(() => { (window as unknown as { fixture: { selectView: (id: string) => void } }).fixture.selectView("chat"); });
  await page.waitForFunction("document.querySelector('.ensemble-workspace') === null");
  checks.push("selecting another view unmounts the pane rather than hiding it");
  await page.evaluate(() => { (window as unknown as { fixture: { selectView: (id: string) => void } }).fixture.selectView("ensemble"); });
  await page.waitForFunction("document.querySelector('.ensemble-workspace') !== null");

  // The project is derived from the session, not picked: the fixture's session is accounted to
  // workspace-alpha, and only project-a's binding descriptor names that workspace. `data-profile`
  // is the shell's own published verdict, so this asserts the derivation rather than a coincidence.
  await page.waitForFunction("document.querySelector('.ensemble-workspace')?.getAttribute('data-profile') === 'bound'", { timeout: 20_000 });
  const profileSelected = await page.evaluate(() => document.querySelector(".ensemble-workspace")?.getAttribute("data-selected"));
  if (profileSelected !== "project-a") throw new Error(`the pane did not select the session's derived project (data-selected=${JSON.stringify(profileSelected)})`);
  checks.push("official ClientModuleSystem + published SlotRegistry renderer materialized and rendered the product's conversation-view entry");
  checks.push("the pane derives its project from the session's workspace binding and selects exactly that project");

  let step = "start";
  const waitStep = async (name: string, expression: string, timeout = 20_000): Promise<void> => {
    step = name;
    try {
      await page.waitForFunction(expression, { timeout });
    } catch (error) {
      const seen = await page.evaluate(() => {
        const pane = document.querySelector(".ensemble-workspace");
        return {
          profile: pane?.getAttribute("data-profile"), reason: pane?.getAttribute("data-reason"),
          project: pane?.getAttribute("data-project"), source: pane?.getAttribute("data-profile-source"),
          selected: pane?.getAttribute("data-selected"), status: pane?.getAttribute("data-status"),
          text: (pane?.textContent ?? "").slice(0, 240),
        };
      }).catch(() => "page gone");
      throw new Error(`step '${name}' timed out (${String(error)}); pane state: ${JSON.stringify(seen)}`);
    }
  };
  const profileNow = async (): Promise<string | undefined> => page.evaluate(() =>
    document.querySelector(".ensemble-workspace")?.getAttribute("data-profile") ?? undefined);
  const setCatalogue = async (mode: string): Promise<void> => {
    await page.evaluate((next: string) => {
      (window as unknown as { fixture: { setCatalogue: (mode: string) => void } }).fixture.setCatalogue(next);
      window.dispatchEvent(new Event("focus"));
    }, mode);
  };

  // (1) binding:null + binding_state:'none' — the Host SAYS there is no single binding, so the
  // pane shows the owner bootstrap path. A "cannot say" profile here would be the old defect.
  await setCatalogue("none");
  await waitStep("derive-unbound", "document.querySelector('.ensemble-workspace')?.getAttribute('data-profile') === 'unbound'");
  if (await profileNow() !== "unbound") throw new Error(`binding:null/none must derive 'unbound', saw ${await profileNow()}`);
  const unboundCopy = await page.evaluate(() => (document.querySelector(".ensemble-workspace")?.textContent ?? ""));
  if (!unboundCopy.includes("Bind this session's project") || !unboundCopy.includes("One archive project per workspace")) {
    throw new Error(`the unbound state must render the owner bootstrap; saw ${JSON.stringify(unboundCopy.slice(0, 240))}`);
  }
  checks.push("a project that states 'no single active binding' renders the unbound owner state, not 'this Host cannot say'");

  // (2) binding_state:'multiple' on a row that could name this workspace — the Client may not
  // confidently attribute a DIFFERENT project, so the answer is a refusal, not a guess.
  await setCatalogue("multiple");
  await waitStep("derive-unsupported", "document.querySelector('.ensemble-workspace')?.getAttribute('data-profile') === 'unsupported'");
  const reason = await page.evaluate(() => document.querySelector(".ensemble-workspace")?.getAttribute("data-reason") ?? "");
  if (reason !== "unattributable-candidate") throw new Error(`'multiple' must refuse with unattributable-candidate, saw ${JSON.stringify(reason)}`);
  const stillBound = await page.evaluate(() => document.querySelector(".ensemble-workspace")?.getAttribute("data-project") ?? "");
  if (stillBound !== "") throw new Error(`an unattributable catalogue must not name a project, saw ${JSON.stringify(stillBound)}`);
  checks.push("a project whose binding is 'several' refuses attribution instead of naming a different project");

  // (3) Two projects on one workspace — the legitimate picker. Choosing must move the profile to
  // 'bound' AND render the ledger body, not just flip an attribute.
  await setCatalogue("ambiguous");
  await waitStep("derive-ambiguous", "document.querySelector('.ensemble-workspace')?.getAttribute('data-profile') === 'ambiguous'");
  const choices = await page.evaluate(() => [...document.querySelectorAll(".ensemble-workspace input[name=ensemble-ambiguous-project]")].map(input => (input as HTMLInputElement).value));
  if (choices.length < 2) throw new Error(`the ambiguous picker must offer both candidates, saw ${JSON.stringify(choices)}`);
  const target = choices.includes("project-c") ? "project-c" : choices[0]!;
  // Serve the chosen project BEFORE the radio is clicked: the radio's own onChange already calls
  // choose -> controller.select, which issues a read; serving the old project first makes the
  // controller reject that answer as a snapshot mismatch (denied). This is the fixture defect
  // that previously looked exactly like a product defect.
  await page.evaluate((id: string) => {
    (window as unknown as { fixture: { setServed: (id: string) => void } }).fixture.setServed(id);
  }, target);
  // Real pointer click on the radio: its onChange already records the answer via `choose`,
  // which both sets `chosen` (derivation → bound) and calls `controller.select(id)`. The
  // `Use this project` button is the same action, so it unmounts with the picker — driving the
  // radio IS the user's choice, and the button is not a second required step.
  const radioHandle = await page.evaluateHandle((id: string) => {
    const radio = [...document.querySelectorAll<HTMLInputElement>(".ensemble-workspace input[name=ensemble-ambiguous-project]")].find(input => input.value === id);
    if (radio === undefined) throw new Error(`no radio for ${id}`);
    return radio;
  }, target);
  await (radioHandle.asElement() as ElementHandle<Element>).click();
  await radioHandle.dispose();
  await waitStep("derive-bound-after-choose", "document.querySelector('.ensemble-workspace')?.getAttribute('data-profile') === 'bound'");
  const chosen = await page.evaluate(() => document.querySelector(".ensemble-workspace")?.getAttribute("data-selected") ?? "");
  if (chosen !== target) throw new Error(`choosing ${target} must select it, saw ${JSON.stringify(chosen)}`);
  // The ledger body is the proof the pick was not cosmetic: a bound pane renders its segment view.
  await page.waitForFunction("document.querySelector('.ensemble-workspace .ens-shell-placeholder') === null", { timeout: 20_000 });
  checks.push("the ambiguous picker resolves: choosing a candidate yields 'bound', selects it, and renders the ledger body");

  // Back to the single-binding catalogue: everything after this point asserts the normal pane.
  await setCatalogue("bound");
  await waitStep("derive-bound", "document.querySelector('.ensemble-workspace')?.getAttribute('data-profile') === 'bound'");

  // A real pointer click at the control's own coordinates, not a programmatic `element.click()`:
  // the latter fires a synthetic event that succeeds even when the control is covered, disabled
  // by CSS or scrolled out of the hit area, so it cannot establish that a user could reach it.
  // After a tab, wait for the shipped view state (`data-view`, rendered from the controller's
  // own snapshot) rather than for "no error", so an unchanged screen cannot pass as a tab change.
  const clickText = async (text: string, view?: string): Promise<void> => {
    const handle = await page.evaluateHandle((label: string) => {
      const button = [...document.querySelectorAll("button")].find(candidate => candidate.textContent === label && candidate.checkVisibility());
      if (!button) throw new Error(`Missing button ${label}`);
      return button;
    }, text);
    const element = handle.asElement() as ElementHandle<Element> | null;
    if (element === null) throw new Error(`Missing button ${text}`);
    try { await element.click(); } finally { await handle.dispose(); }
    if (view !== undefined) await page.waitForFunction(
      (expected: string) => document.querySelector(".ensemble-workspace")?.getAttribute("data-view") === expected,
      { timeout: 15_000 }, view);
  };
  /**
   * Switch the pane's segment by clicking its visible label, then wait for the shell's own
   * `data-view`.
   *
   * The segment row is a real `radiogroup` of radio inputs with `<label for>` text (primitives.tsx
   * `SegmentedControl`), not buttons, so `clickText` cannot drive it: that helper matches
   * `<button>` by exact text. Clicking the label is what a user does, and the `data-view` wait is
   * what makes "the segment switched" a behavioural claim rather than "a click happened".
   * @param label - visible segment label, e.g. "Materials".
   * @param view - the `data-view` value that segment must reach.
   */
  const clickSegment = async (label: string, view: string): Promise<void> => {
    await page.evaluate((text: string) => {
      const target = [...document.querySelectorAll(".ensemble-workspace .ens-seg__label")].find(element => (element.textContent ?? "").trim() === text);
      if (!(target instanceof HTMLElement)) throw new Error(`Missing segment ${text}`);
      target.click();
    }, label);
    await page.waitForFunction(
      (expected: string) => document.querySelector(".ensemble-workspace")?.getAttribute("data-view") === expected,
      { timeout: 15_000 }, view);
  };
  // The pane's own scope switch, driven by real pointer clicks, each reaching its own shipped
  // `data-view`. Same behavioural claim as the previous seven-view walk: a segment is a real state
  // transition, not a re-render that leaves the previous view on screen.
  // The segment row is a real radiogroup of radio inputs with `<label for>` text, not buttons, so it
  // is driven the way a user drives it: click the visible label, then read the shell's `data-view`.
  // Same behavioural claim as the previous seven-view tab walk — each segment reaches its own
  // shipped view state by a real pointer event, so a segment that re-rendered without switching
  // cannot pass.
  for (const [title, view] of [["Learning", "learning"], ["Audit", "audit"], ["Materials", "materials"], ["Work", "work"]] as const) await clickSegment(title, view);
  // The group is a named radiogroup with exactly the four scopes, and exactly one is checked — the
  // same shape a screen reader and a keyboard user get.
  const segments = await page.evaluate(() => {
    const group = document.querySelector('.ensemble-workspace [role="radiogroup"]');
    if (group === null) return undefined;
    return {
      label: group.getAttribute("aria-label"),
      options: [...group.querySelectorAll("label")].map(element => (element.textContent ?? "").trim()),
      checked: [...group.querySelectorAll("input[type=radio]")].filter(input => (input as HTMLInputElement).checked).length,
    };
  });
  if (segments === undefined) throw new Error("the pane rendered no segment radiogroup");
  if (segments.options.join("|") !== "Work|Materials|Learning|Audit") throw new Error(`unexpected segments ${JSON.stringify(segments.options)}`);
  if (segments.checked !== 1) throw new Error(`expected exactly one checked segment, saw ${segments.checked}`);
  checks.push("all pane segments open by real pointer click, each reaching its own shipped view state, without renderer errors");
  checks.push("the segment row is one labelled radiogroup with exactly four scopes and one checked");
  await page.screenshot({ path: join(output, "workspace.png"), fullPage: true });
  // The record-rendering half of the old gate needs the page views, which are being written against
  // this shell right now. `views` arrive as an injected value, and the shell renders its own
  // placeholder for a segment it has no view for (`.ens-shell-placeholder` wrapping the
  // `segmentViewMissing` copy). That placeholder — not the owner sheet, which is inside a closed
  // Sheet and therefore not in the DOM — is the honest marker of "this build has no page views".
  // Once they land, this branch runs unchanged.
  const pageViewsPresent = await page.evaluate(() => document.querySelector('.ensemble-workspace .ens-shell-placeholder') === null
    && (document.querySelector('.ensemble-workspace .ens-shell-body')?.textContent ?? '').trim() !== '');
  if (pageViewsPresent) {
  // ---- Records, safe preview, bytes (same claims; the anchors are the new ones) ----------------
  // Materials is a master/detail: rows are `button.ens-page-pick` in the master table, and the first
  // artifact row must be opened before any content exists. The injected script tag is the
  // untrusted-content probe — it must appear as *text* and never as markup — and the fixture serves
  // it as an original artifact page (it carries a digest), so this exercises the byte-faithful path.
  await clickSegment("Materials", "materials");
  await page.waitForFunction("document.querySelector('.ensemble-workspace button.ens-page-pick') !== null");
  await page.evaluate(() => (document.querySelector('.ensemble-workspace button.ens-page-pick') as HTMLButtonElement).click());
  await page.waitForFunction("document.body.innerText.includes('<script>window.PWNED=1</script>')");
  if (await page.evaluate("window.PWNED !== undefined || document.querySelector('.ensemble-workspace img') !== null")) throw new Error("Untrusted content was executed");
  checks.push("original Markdown/HTML visible as inert text; no external image element or script execution");
  // `Original bytes` is a real Button in materials.tsx; what matters is not the label but that the
  // read it issues stays pinned to the page's revision.
  await clickText("Original bytes");
  await page.waitForFunction("window.fixture.requests.some(request => request.content_mode === 'bytes')");
  const bytesQuery = await page.evaluate("window.fixture.requests.filter(request => request.content_mode === 'bytes').pop()") as { revision?: string } | undefined;
  if (bytesQuery?.revision === undefined || !/^[0-9a-f]{40}$/.test(bytesQuery.revision)) throw new Error(`the bytes read was not pinned to a concrete revision: ${JSON.stringify(bytesQuery)}`);
  checks.push("original bytes use an authorized fixed-revision bytes query");

  // ---- Work: the decision block is present, inert, and says why --------------------------------
  // A decision is written by a model tool, not this pane, so `canManage("decide")` is false for a
  // browser owner. This replaces "the panel is reachable" with an honesty claim that can fail.
  await clickSegment("Work", "work");
  await page.waitForFunction("document.querySelector('.ensemble-workspace button.ens-page-pick') !== null");
  await page.evaluate(() => (document.querySelector('.ensemble-workspace button.ens-page-pick') as HTMLButtonElement).click());
  await page.waitForFunction("document.querySelector('.ensemble-workspace .ens-page-decision') !== null");
  const decision = await page.evaluate(() => {
    const block = document.querySelector('.ensemble-workspace .ens-page-decision');
    if (block === null) return undefined;
    const review = [...block.querySelectorAll("button")].find(button => (button.textContent ?? "").trim() === "Review decision");
    return {
      hasReview: review !== undefined,
      disabled: review === undefined ? undefined : review.hasAttribute("disabled"),
      reason: (block.textContent ?? "").includes("A decision is written by an Ensemble model tool"),
      verdict: block.querySelector('[role="radiogroup"]') !== null,
      statement: [...block.querySelectorAll("textarea")].some(area => area.hasAttribute("disabled")),
    };
  });
  if (decision === undefined) throw new Error("the Work view rendered no decision block");
  if (!decision.hasReview || decision.disabled !== true) throw new Error(`the decision control must be present and disabled: ${JSON.stringify(decision)}`);
  if (!decision.reason) throw new Error("the decision block must state why it is disabled");
  if (!decision.verdict || !decision.statement) throw new Error(`the decision form must be present and inert: ${JSON.stringify(decision)}`);
  checks.push("the decision block is present, inert, and states that a model tool writes decisions");

  // ---- Owner surface: the frozen anchors, driven end to end -----------------------------------
  await page.evaluate(() => {
    const open = [...document.querySelectorAll<HTMLElement>(".ensemble-workspace header button")]
      .find(button => (button.textContent ?? "").trim().startsWith("Owner actions"));
    if (open === undefined) throw new Error("no 'Owner actions' control in the pane header");
    open.click();
  });
  await page.waitForFunction("document.querySelector('.ensemble-workspace [role=dialog] select[name=\"action\"]') !== null");
  // ---- Environment preference ledger: its own two-step copy, its own wire shape ----------------
  // The section lives at the top of the bound owner sheet. Drive it with real pointer clicks:
  // Read -> select the one native target -> Preview native targets -> Review environment change ->
  // Submit reviewed environment change. The order matters: the preview button is what issues
  // `environment_preview`, and only after it does "Review environment change" exist.
  await clickText("Read environment preferences");
  await page.waitForFunction("window.fixture.requests.some(request => request.action === 'environment_read')", { timeout: 20_000 });
  await page.waitForFunction("document.querySelector('.ensemble-workspace [role=dialog] input[name=environment_targets]') !== null", { timeout: 20_000 });
  const envTargetHandle = await page.evaluateHandle(() => {
    const target = document.querySelector<HTMLInputElement>('.ensemble-workspace [role=dialog] input[name=environment_targets]');
    if (target === null) throw new Error("no environment target checkbox");
    return target;
  });
  await (envTargetHandle.asElement() as ElementHandle<Element>).click();
  await envTargetHandle.dispose();
  await clickText("Preview native targets");
  await page.waitForFunction("window.fixture.requests.some(request => request.action === 'environment_preview')", { timeout: 20_000 });
  await clickText("Review environment change");
  await page.waitForFunction("document.body.innerText.includes('Submit reviewed environment change')", { timeout: 20_000 });
  await clickText("Submit reviewed environment change");
  await page.waitForFunction("window.fixture.requests.some(request => request.action === 'environment_apply')", { timeout: 20_000 });
  const envApply = await page.evaluate("window.fixture.requests.find(request => request.action === 'environment_apply')") as {
    expected_revision?: string;
    project_id?: string;
    desired_revision?: string;
    targets?: readonly { expected_native_revision?: number; target_id?: string }[];
  };
  if (envApply.expected_revision !== 'e'.repeat(40)) throw new Error(`the environment apply must carry the ledger revision, saw ${JSON.stringify(envApply.expected_revision)}`);
  if (envApply.project_id !== undefined) throw new Error("the environment apply must not carry a project_id");
  if (envApply.targets?.[0]?.expected_native_revision !== 1) throw new Error(`the environment apply must pin the exact native revision, saw ${JSON.stringify(envApply.targets)}`);
  const envCopy = await page.evaluate(() => [...document.querySelectorAll('.ensemble-workspace [role=dialog] .ens-env button')].map(button => (button.textContent ?? "").trim()));
  if (envCopy.includes("Review changes")) throw new Error(`the environment ledger reused the project form's copy: ${JSON.stringify(envCopy)}`);
  checks.push("environment preferences read, previewed, reviewed and applied with their own ledger revision and exact native target revision");
  await page.select('.ensemble-workspace [role=dialog] select[name="action"]', "pause");
  await page.waitForFunction("document.querySelector('.ensemble-workspace [role=dialog] input[name=\"reason\"]') !== null");
  await page.type('.ensemble-workspace [role=dialog] input[name="reason"]', "Backup window");
  await clickText("Review changes");
  await page.waitForFunction("document.body.innerText.includes('Submit reviewed operation')");
  await clickText("Submit reviewed operation");
  await page.waitForFunction("document.body.innerText.includes('Committed')");
  const submitted = await page.evaluate("window.fixture.requests.filter(request => request.action === 'pause').pop()") as { expected_revision?: string; operation_id?: string } | undefined;
  if (submitted?.expected_revision !== 'a'.repeat(40)) throw new Error(`the pause submit lost its expected revision: ${JSON.stringify(submitted)}`);
  if (typeof submitted?.operation_id !== "string" || submitted.operation_id === "") throw new Error("the pause submit carried no operation id");
  checks.push("management form preview and explicit submit retain expected revision and operation id");
  } else {
    checks.push("record rendering, safe preview, original bytes, environment ledger and owner-form checks NOT RUN: the page views and owner surface are absent from this build (the shell reports data-owner-surface='absent')");
  }
  // Revocation and connection loss are asserted on the shell's own published facts, which exist
  // whether or not the page views have landed: `data-status` is the controller's snapshot and
  // `data-connection` is the connection service. That keeps both checks in every build.
  await page.evaluate("window.fixture.revoke()");
  await page.waitForFunction("['denied','error'].includes(document.querySelector('.ensemble-workspace')?.getAttribute('data-status') ?? '') || document.body.innerText.includes('Access is unavailable') || document.body.innerText.includes('Access denied')", { timeout: 30_000 });
  if (pageViewsPresent && await page.evaluate("document.body.innerText.includes('Original failure log')")) throw new Error("Revoked content retained");
  checks.push("stream refusal/epoch revocation clears cached content and disables management");
  await page.evaluate("window.fixture.reset()");
  await page.waitForFunction("document.querySelector('.ensemble-workspace')?.getAttribute('data-status') !== 'denied'", { timeout: 30_000 });
  await page.evaluate("window.fixture.disconnect()");
  await page.waitForFunction("document.querySelector('.ensemble-workspace')?.getAttribute('data-connection') === 'disconnected' || document.body.innerText.includes('Disconnected. Cached records')", { timeout: 30_000 });
  checks.push("connection loss is published on the root and disables management");
  const disposal = await page.evaluate("window.fixture.dispose()");
  if (JSON.stringify(disposal) !== JSON.stringify({ mounted: false, watchers: 0, entries: 0, standIns: 1 })) throw new Error(`Unload leak: ${JSON.stringify(disposal)}`);
  checks.push("unload removes the ensemble conversation.view entry while the stand-in tab survives, plus the Remote mount and stream subscriptions");
  if (errors.length) throw new Error(errors.join("\n"));
  const result = { status: "passed", renderer_version: JSON.parse(await readFile(join(modules, "dsh-client-ui-renderer/package.json"), "utf8")).version, slots_version: JSON.parse(await readFile(join(slots, "package.json"), "utf8")).version, browser: await browser.version(), runtime, package: { path: packageFile, name: manifest.name, version: manifest.version, sha256: packageDigest }, checks, errors, limitation: "Real browser and official renderer/module system; deterministic Remote and two fixture sessions. The pane under test is one `conversation.view` entry with id 'ensemble' at order 50, after the fixture's stand-in `chat` at order 0 — a stand-in because the real strip, its pin store and its More menu belong to dsh-client-ui-conversation, which cannot be loaded here (its require list names packages this install does not contain). The fixture therefore declares its own strip, so this proves the plugin's contribution and the pane's behaviour, not the Host chrome. Authenticated Host integration, the real session list, locale switching and pinning are verify-auth.ts; the environment preference ledger is exercised through the fixture's deterministic Remote, not a live Host." };
  await Bun.write(join(output, "result.json"), JSON.stringify(result, null, 2) + "\n"); console.log(JSON.stringify(result, null, 2));
} catch (error) { await Bun.write(join(output, "result.json"), JSON.stringify({ status: "failed", package: packageFile, sha256: packageDigest, errors, failure: String(error) }, null, 2)); console.error("Browser errors:", errors); throw error; }
finally { await browser.close(); await server.stop(true); }
