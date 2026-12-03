const {contextBridge,ipcRenderer}=require("electron");
contextBridge.exposeInMainWorld("flux",{
 getState:()=>ipcRenderer.invoke("flux:get-state"),
 openProject:()=>ipcRenderer.invoke("flux:open-project"),
 createProject:name=>ipcRenderer.invoke("flux:create-project",name),
 openRecentProject:p=>ipcRenderer.invoke("flux:open-recent",p),
 removeRecentProject:p=>ipcRenderer.invoke("flux:remove-recent",p),
 closeWorkspace:()=>ipcRenderer.invoke("flux:close-workspace")
});