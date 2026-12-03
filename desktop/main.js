const { app, BrowserWindow, dialog, ipcMain } = require("electron");
const fs = require("node:fs/promises");
const path = require("node:path");
let mainWindow;
const stateFile=()=>path.join(app.getPath("userData"),"flux-state.json");
async function readState(){try{const s=JSON.parse(await fs.readFile(stateFile(),"utf8"));return{recentProjects:Array.isArray(s.recentProjects)?s.recentProjects:[],lastProjectPath:typeof s.lastProjectPath==="string"?s.lastProjectPath:null}}catch{return{recentProjects:[],lastProjectPath:null}}}
async function writeState(s){await fs.mkdir(path.dirname(stateFile()),{recursive:true});await fs.writeFile(stateFile(),JSON.stringify(s,null,2),"utf8")}
async function activateProject(p){const full=path.resolve(p),stat=await fs.stat(full).catch(()=>null);if(!stat||!stat.isDirectory())throw new Error("That project folder could not be found.");const s=await readState(),project={name:path.basename(full),path:full};const recentProjects=[{...project,lastOpened:new Date().toISOString()},...s.recentProjects.filter(x=>x.path!==full)].slice(0,8);await writeState({recentProjects,lastProjectPath:full});return project}
function projectName(v){const n=String(v||"").trim().replace(/[<>:"/\\|?*\x00-\x1F]/g,"-").replace(/[. ]+$/g,"");if(!n||n==="."||n==="..")throw new Error("Enter a valid project name.");return n.slice(0,64)}
function registerHandlers(){
ipcMain.handle("flux:get-state",async()=>{const s=await readState();let activeProject=null;if(s.lastProjectPath){try{activeProject=await activateProject(s.lastProjectPath)}catch{await writeState({...s,lastProjectPath:null})}}const fresh=await readState();return{recentProjects:fresh.recentProjects,activeProject}});
ipcMain.handle("flux:open-project",async()=>{const r=await dialog.showOpenDialog(mainWindow,{title:"Open Flux Project",properties:["openDirectory"]});return r.canceled||!r.filePaths[0]?null:activateProject(r.filePaths[0])});
ipcMain.handle("flux:create-project",async(_e,raw)=>{const name=projectName(raw),r=await dialog.showOpenDialog(mainWindow,{title:"Choose a location for your new project",buttonLabel:"Create Project Here",properties:["openDirectory","createDirectory"]});if(r.canceled||!r.filePaths[0])return null;const p=path.join(r.filePaths[0],name);try{await fs.mkdir(p)}catch(e){if(e.code==="EEXIST")throw new Error("A folder with that project name already exists there.");throw e}const data={name,formatVersion:1,createdWith:"Flux",createdAt:new Date().toISOString()};await fs.writeFile(path.join(p,"flux.project.json"),JSON.stringify(data,null,2),"utf8");await fs.writeFile(path.join(p,"README.md"),"# "+name+"\n\nCreated with Flux. Your operating system project starts here.\n","utf8");return activateProject(p)});
ipcMain.handle("flux:open-recent",async(_e,p)=>{const s=await readState();if(!s.recentProjects.some(x=>x.path===p))throw new Error("That folder is not in your recent project list.");return activateProject(p)});
ipcMain.handle("flux:remove-recent",async(_e,p)=>{const s=await readState(),recentProjects=s.recentProjects.filter(x=>x.path!==p);await writeState({...s,recentProjects});return recentProjects});
ipcMain.handle("flux:close-workspace",async()=>{const s=await readState();await writeState({...s,lastProjectPath:null});return true});
}
function createWindow(){mainWindow=new BrowserWindow({width:1280,height:820,minWidth:900,minHeight:600,backgroundColor:"#090b16",title:"Flux — Operating System Development Studio",autoHideMenuBar:true,webPreferences:{preload:path.join(__dirname,"preload.js"),contextIsolation:true,nodeIntegration:false,sandbox:true}});mainWindow.loadFile(path.join(__dirname,"..","index.html"))}
app.whenReady().then(()=>{app.setAppUserModelId("com.pickles315.flux");registerHandlers();createWindow();app.on("activate",()=>{if(!BrowserWindow.getAllWindows().length)createWindow()})});
app.on("window-all-closed",()=>{if(process.platform!=="darwin")app.quit()});
