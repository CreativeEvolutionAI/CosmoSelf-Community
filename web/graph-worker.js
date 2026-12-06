// A dedicated worker keeps large imports and layout calculations off the navigation thread.
importScripts('/vendor/d3.min.js');
self.onmessage=async ({data})=>{
  try{
    const {preparedGraph}=await import('./graph-layout.js');
    self.postMessage(preparedGraph(data.graph,data.focus));
  }catch(error){self.postMessage({error:String(error)});}
};
