// A locally signed distribution is reproducible without a developer certificate.
module.exports=async function({appOutDir,electronPlatformName}){
  if(electronPlatformName!=='darwin')return;
  const path=require('node:path');
  const {execFileSync}=require('node:child_process');
  const app=path.join(appOutDir,'CosmoSelf.app');
  execFileSync('/usr/bin/codesign',['--force','--deep','--sign','-',app],{stdio:'inherit'});
  execFileSync('/usr/bin/codesign',['--verify','--deep','--strict',app],{stdio:'inherit'});
};
