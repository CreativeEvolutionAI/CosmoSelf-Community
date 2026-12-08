const {contextBridge,ipcRenderer}=require('electron');
const api={};
for(const command of ['profiles','switch','create','components','install','installer','link','harness','welcomeDone','tourDone','credential','reveal','modelPort']){
  api[command]=(...args)=>ipcRenderer.invoke(command,...args);
}
api.onManage=fn=>ipcRenderer.on('manage',()=>fn());
contextBridge.exposeInMainWorld('cosmoDesktop',api);
