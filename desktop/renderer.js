const $=id=>document.getElementById(id);let recents=[],project=null,editor=null,active=null,tabs=[],dirty=new Set(),models=new Map(),theme="flux-dark";
const lang=p=>({asm:"asm",s:"asm",c:"c",h:"c",cpp:"cpp",hpp:"cpp",json:"json",md:"markdown",html:"html",css:"css",js:"javascript",inc:"asm",yml:"yaml",yaml:"yaml"}[p.split(".").pop().toLowerCase()]||"plaintext");
function status(s){$("status").textContent=s.toUpperCase()}function welcome(){$("welcome").classList.remove("hidden");$("workspace").classList.add("hidden");document.title="Flux — OS Development Studio";status("Ready")}function panel(p){document.querySelectorAll(".panel-view").forEach(x=>x.classList.toggle("hidden",x.id!==p+"-panel"));document.querySelectorAll("[data-panel]").forEach(x=>x.classList.toggle("selected",x.dataset.panel===p))}function fail(e){$("output-text").textContent=e.message||String(e);panel("output");status("Error")}
function workspace(p){if(!p)return;project=p;$("welcome").classList.add("hidden");$("workspace").classList.remove("hidden");$("project-title").textContent=p.name;document.title=p.name+" — Flux";status("Project open");refresh()}
function recentRender(){const host=$("recent-list");host.replaceChildren();$("count").textContent=recents.length+" PROJECTS";$("empty").classList.toggle("hidden",!!recents.length);for(const p of recents){const row=document.createElement("div"),b=document.createElement("button"),s=document.createElement("span"),n=document.createElement("strong"),loc=document.createElement("small"),x=document.createElement("button");row.className="recent-item";b.className="recent-open";n.textContent=p.name;loc.textContent=p.path;s.append(n,loc);b.textContent="▰ ";b.append(s);b.onclick=async()=>{try{workspace(await window.flux.openRecentProject(p.path))}catch(e){fail(e)}};x.textContent="×";x.className="remove";x.onclick=async()=>{recents=await window.flux.removeRecentProject(p.path);recentRender()};row.append(b,x);host.append(row)}}
$("create").onclick=()=>{$("name").value="";$("error").textContent="";$("modal").classList.remove("hidden")};function closeModal(){$("modal").classList.add("hidden")}$("close").onclick=$("cancel").onclick=closeModal;$("modal").onclick=e=>{if(e.target===$("modal"))closeModal()};$("name").onkeydown=e=>{if(e.key==="Enter")$("confirm").click()};
$("confirm").onclick=async()=>{try{const p=await window.flux.createProject($("name").value);if(p){closeModal();workspace(p);recents=(await window.flux.getState()).recentProjects;recentRender()}}catch(e){$("error").textContent=e.message}};$("open").onclick=async()=>{try{const p=await window.flux.openProject();if(p)workspace(p);recents=(await window.flux.getState()).recentProjects;recentRender()}catch(e){fail(e)}};
$("home").onclick=async()=>{if(dirty.size&&!confirm("Unsaved files will be discarded. Continue?"))return;await window.flux.closeWorkspace();models.forEach(m=>m.dispose());models.clear();tabs=[];active=null;dirty.clear();renderTabs();welcome()};
async function refresh(){const data=await window.flux.listFiles(),host=$("file-tree");host.replaceChildren();function draw(items,parent,depth){for(const item of items){const row=document.createElement("button"),ico=document.createElement("span"),label=document.createElement("span");row.className="tree-row";row.style.paddingLeft=(10+depth*14)+"px";ico.className="file-icon";ico.textContent=item.type==="directory"?"▸":({asm:"⚙",s:"⚙",c:"C",h:"H",json:"{}",md:"M"}[item.name.split(".").pop()]||"·");label.textContent=item.name;row.append(ico,label);if(item.type==="directory"){const sub=document.createElement("div");sub.className="tree-children";row.onclick=()=>{row.classList.toggle("expanded");sub.classList.toggle("hidden")};parent.append(row,sub);draw(item.children,sub,depth+1)}else{row.onclick=()=>openFile(item.path);row.oncontextmenu=e=>{e.preventDefault();removeFile(item.path)}}}}draw(data,host,0)}
async function addEntry(type){const p=prompt(type==="directory"?"New folder path (e.g. src):":"New file path (e.g. src/boot.asm):");if(!p)return;try{await window.flux.createEntry(p,type);await refresh();if(type==="file")openFile(p)}catch(e){fail(e)}}$("new-file").onclick=()=>addEntry("file");$("new-folder").onclick=()=>addEntry("directory");$("refresh").onclick=refresh;
async function removeFile(p){if(!confirm("Permanently delete "+p+"?"))return;try{await window.flux.deleteEntry(p);if(models.has(p))closeTab(p,true);refresh()}catch(e){fail(e)}}
async function openFile(p){try{if(tabs.includes(p)){activate(p);return}const model=monaco.editor.createModel(await window.flux.readFile(p),lang(p));model.onDidChangeContent(()=>{dirty.add(p);renderTabs();status("Unsaved changes")});models.set(p,model);tabs.push(p);renderTabs();activate(p)}catch(e){fail(e)}}
function activate(p){active=p;document.querySelectorAll(".tab-item").forEach(x=>x.classList.toggle("active",x.dataset.path===p));if(editor&&models.has(p)){editor.setModel(models.get(p));$("editor-empty").classList.add("hidden");$("monaco-host").classList.remove("hidden");status(dirty.has(p)?"Unsaved changes":"Editing")}}
function renderTabs(){const host=$("tabs");host.replaceChildren();for(const p of tabs){const b=document.createElement("button"),label=document.createElement("span"),x=document.createElement("i");b.className="tab-item"+(p===active?" active":"");b.dataset.path=p;label.textContent=p.split("/").pop();x.textContent=dirty.has(p)?"●":"×";b.append(label,x);b.onclick=e=>{if(e.target===x){if(dirty.has(p)&&!confirm("Discard unsaved changes?"))return;closeTab(p,true)}else activate(p)};host.append(b)}}
function closeTab(p,force){if(dirty.has(p)&&!force)return;models.get(p)?.dispose();models.delete(p);dirty.delete(p);tabs=tabs.filter(x=>x!==p);if(active===p){active=tabs.at(-1)||null;if(active)activate(active);else{$("monaco-host").classList.add("hidden");$("editor-empty").classList.remove("hidden")}}renderTabs()}
async function save(){if(!active||!models.has(active))return;try{await window.flux.saveFile(active,models.get(active).getValue());dirty.delete(active);renderTabs();status("Saved");$("output-text").textContent="Saved "+active;panel("output")}catch(e){fail(e)}}$("save").onclick=save;
$("panel-tabs").onclick=e=>{const b=e.target.closest("[data-panel]");if(b)panel(b.dataset.panel)};
$("search-button").onclick=async()=>{const q=$("search-input").value;if(!q)return;try{const results=await window.flux.searchFiles(q),host=$("search-results");host.replaceChildren();$("search-count").textContent=results.length+" matches";for(const r of results){const b=document.createElement("button"),a=document.createElement("strong"),d=document.createElement("small");b.className="search-result";a.textContent=r.path+":"+r.line;d.textContent=r.text;b.append(a,d);b.onclick=async()=>{await openFile(r.path);editor.revealLineInCenter(r.line);editor.setPosition({lineNumber:r.line,column:1})};host.append(b)}panel("search")}catch(e){fail(e)}};$("search-input").onkeydown=e=>{if(e.key==="Enter")$("search-button").click()};
$("terminal-run").onclick=async()=>{const cmd=$("terminal-input").value.trim();if(!cmd)return;$("terminal-input").value="";$("terminal-output").textContent+="\nPS> "+cmd+"\n";try{$("terminal-output").textContent+=await window.flux.runCommand(cmd)+"\n"}catch(e){$("terminal-output").textContent+=e.message+"\n"}};$("terminal-input").onkeydown=e=>{if(e.key==="Enter")$("terminal-run").click()};$("clear-terminal").onclick=()=>$("terminal-output").textContent="Flux PowerShell · project folder\n";
$("theme").onclick=()=>{theme=theme==="flux-dark"?"flux-light":"flux-dark";document.body.classList.toggle("light-theme",theme==="flux-light");if(editor)monaco.editor.setTheme(theme==="flux-light"?"vs":"flux-dark")};document.querySelectorAll(".command-search").forEach(b=>b.onclick=()=>$("search-input").focus());document.addEventListener("keydown",e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="s"){e.preventDefault();save()}if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="p"){e.preventDefault();$("search-input").focus();panel("search")}});
function init(){const vs="./node_modules/monaco-editor/min/vs";if(!window.require){$("editor-loading").textContent="Monaco failed to load.";return}window.MonacoEnvironment={getWorkerUrl:(_,label)=>{const base=window.location.href.substring(0,window.location.href.lastIndexOf("/")+1)+"node_modules/monaco-editor/min/";const code="self.MonacoEnvironment={baseUrl:'"+base+"'};importScripts('"+base+"vs/base/worker/workerMain.js')";return"data:text/javascript;charset=utf-8,"+encodeURIComponent(code)}};require.config({paths:{vs}});require(["vs/editor/editor.main"],()=>{monaco.editor.defineTheme("flux-dark",{base:"vs-dark",inherit:true,rules:[{token:"keyword",foreground:"62E6ED"},{token:"string",foreground:"A7E6B5"},{token:"comment",foreground:"7885A5",fontStyle:"italic"}],colors:{"editor.background":"#0b1020","editor.foreground":"#e8edff","editorLineNumber.activeForeground":"#62e6ed","editorCursor.foreground":"#62e6ed"}});editor=monaco.editor.create($("monaco-host"),{value:"",language:"plaintext",theme:"flux-dark",automaticLayout:true,minimap:{enabled:false},fontSize:14,fontFamily:"Cascadia Code, Consolas, monospace",tabSize:4,wordWrap:"off"});editor.addCommand(monaco.KeyMod.CtrlCmd|monaco.KeyCode.KeyS,save);$("editor-loading").classList.add("hidden");if(active)activate(active)},e=>$("editor-loading").textContent="Monaco error: "+e)}
(async()=>{try{const s=await window.flux.getState();recents=s.recentProjects;recentRender();s.activeProject?workspace(s.activeProject):welcome();init()}catch(e){fail(e);welcome()}})();
async function showToolchain(){
  panel("toolchain");
  const host=$("toolchain-status");host.textContent="Checking installed and bundled tools…";
  try{
    const data=await window.flux.getToolchainStatus();
    host.replaceChildren();
    for(const t of data.tools){
      const row=document.createElement("div"),name=document.createElement("strong"),version=document.createElement("span"),badge=document.createElement("b");
      row.className="tool-row";name.textContent=t.name;version.textContent=t.version;badge.textContent=t.available?"FOUND":"MISSING";badge.className=t.available?"tool-found":"tool-missing";row.append(name,version,badge);host.append(row);
    }
    status("Toolchain checked");
  }catch(e){host.textContent=e.message;status("Toolchain error")}
}
$("toolchain-check").onclick=showToolchain;
$("toolchain-refresh").onclick=showToolchain;
$("build-project").onclick=async()=>{
  const btn=$("build-project"),profile=$("build-profile").value;
  btn.disabled=true;btn.textContent="BUILDING…";panel("output");$("output-text").textContent="Starting "+profile+" build…";status("Building");
  try{
    const result=await window.flux.buildProject(profile);
    $("output-text").textContent=result.log;
    $("problems-panel").replaceChildren();
    if(result.problems&&result.problems.length){
      for(const problem of result.problems){
        const item=document.createElement("button");item.className="search-result";item.type="button";
        const title=document.createElement("strong"),detail=document.createElement("small");
        title.textContent=problem.severity.toUpperCase()+" · "+problem.file+":"+problem.line;
        detail.textContent=problem.message;item.append(title,detail);
        item.onclick=async()=>{const rel=problem.file.replaceAll("\\\\","/");await openFile(rel);if(editor)editor.revealLineInCenter(problem.line);if(editor)editor.setPosition({lineNumber:problem.line,column:problem.column||1});};
        $("problems-panel").append(item);
      }
    }else{
      const item=document.createElement("div");item.className="panel-empty";item.textContent=result.success?"No compiler warnings or errors.":"Build failed: "+(result.error||"See Output for details.");$("problems-panel").append(item);
    }
    if(!result.success){panel("problems");status("Build failed")}
    else{panel("output");status("Build succeeded")}
  }catch(e){$("output-text").textContent=e.message;status("Build failed")}
  finally{btn.disabled=false;btn.textContent="BUILD ↗"}
};

$("install-nasm").onclick=async()=>{const btn=$("install-nasm"),host=$("toolchain-status");btn.disabled=true;btn.textContent="DOWNLOADING…";host.textContent="Downloading NASM 3.02 from the official NASM distribution…";try{const r=await window.flux.installNasm();host.textContent=r.name+" "+r.version+" installed.";await showToolchain()}catch(e){host.textContent="NASM installation failed: "+e.message;status("Install failed")}finally{btn.disabled=false;btn.textContent="INSTALL NASM"}};
