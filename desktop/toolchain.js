const fs=require("node:fs/promises");
const path=require("node:path");
const {spawn}=require("node:child_process");

function toolRoot(app){
  return app.isPackaged ? path.join(process.resourcesPath,"toolchain") : path.join(__dirname,"..","toolchain");
}
function candidates(app,name){
  const ext=process.platform==="win32"?".exe":"";
  const root=toolRoot(app);
  return [path.join(root,"bin",name+ext),path.join(root,name+ext)];
}
async function resolveTool(app,name){
  for(const p of candidates(app,name)) if((await fs.stat(p).catch(()=>null))?.isFile()) return p;
  return name;
}
function run(file,args,options={}){
  return new Promise((resolve,reject)=>{
    const child=spawn(file,args,{cwd:options.cwd,windowsHide:true,shell:false});
    let stdout="",stderr="",settled=false;
    const timer=setTimeout(()=>{child.kill();if(!settled){settled=true;reject(new Error("Tool timed out after "+(options.timeout||120000)/1000+" seconds."))}},options.timeout||120000);
    child.stdout.on("data",d=>{stdout+=d.toString();if(stdout.length>2e6)stdout=stdout.slice(-2e6)});
    child.stderr.on("data",d=>{stderr+=d.toString();if(stderr.length>2e6)stderr=stderr.slice(-2e6)});
    child.on("error",e=>{clearTimeout(timer);if(!settled){settled=true;reject(e)}});
    child.on("close",code=>{clearTimeout(timer);if(!settled){settled=true;resolve({code,stdout,stderr})}});
  });
}
async function version(app,name,args=["--version"]){
  const exe=await resolveTool(app,name);
  try{
    const r=await run(exe,args,{timeout:15000});
    const output=(r.stdout+"\n"+r.stderr).trim().split(/\r?\n/).find(Boolean)||"Found";
    return {name,available:r.code===0||!!output,version:output,executable:exe};
  }catch(e){return{name,available:false,version:e.code==="ENOENT"?"Not found":e.message,executable:exe}}
}
async function getToolchainStatus(app){
  const [nasm,qemu,gcc,clang,ld]=await Promise.all([
    version(app,"nasm"),version(app,"qemu-system-i386",["--version"]),
    version(app,"i686-elf-gcc",["--version"]),version(app,"clang",["--version"]),version(app,"i686-elf-ld",["--version"])
  ]);
  return {tools:[nasm,qemu,gcc,clang,ld],toolDirectory:toolRoot(app),platform:process.platform};
}
function projectPath(root,relative){
  const p=path.resolve(root,String(relative||""));
  if(p!==root&&!p.startsWith(root+path.sep))throw new Error("Build paths must stay inside the active project.");
  return p;
}
async function buildProject(app,root,profile="debug"){
  if(!root)throw new Error("Open a project first.");
  const configPath=projectPath(root,"flux.project.json");
  let config;
  try{config=JSON.parse(await fs.readFile(configPath,"utf8"))}
  catch{throw new Error("This project has no valid flux.project.json. Add a build configuration before building.")}
  const build=config.build||{};
  const type=build.type||"nasm-flat";
  const release=profile==="release";
  const outRel=build.output||(type==="nasm-flat"?"build/boot.bin":"build/kernel.elf");
  const output=projectPath(root,outRel);
  await fs.mkdir(path.dirname(output),{recursive:true});
  const log=[];
  const execute=async(name,args)=>{
    const exe=await resolveTool(app,name);
    log.push("> "+path.basename(exe)+" "+args.join(" "));
    const r=await run(exe,args,{cwd:root,timeout:build.timeoutMs||120000});
    if(r.stdout)log.push(r.stdout.trimEnd());
    if(r.stderr)log.push(r.stderr.trimEnd());
    if(r.code!==0)throw new Error(log.join("\n")+"\n\nBuild failed with exit code "+r.code+".");
  };
  try{
    if(type==="nasm-flat"){
      const source=projectPath(root,build.source||"boot.asm");
      if(!(await fs.stat(source).catch(()=>null))?.isFile())throw new Error("Assembly source not found: "+(build.source||"boot.asm"));
      const nasm=await resolveTool(app,"nasm");
      await execute("nasm",["-f",build.format||"bin",...(release?[]:["-g"]),source,"-o",output]);
    }else if(type==="c-kernel"){
      const sources=Array.isArray(build.sources)?build.sources:[build.source||"kernel.c"];
      if(!sources.length)throw new Error("Add at least one C source in flux.project.json.");
      const compiler=build.compiler||"i686-elf-gcc";
      const args=["-ffreestanding","-fno-stack-protector","-fno-pic","-m32","-nostdlib"];
      if(!release)args.push("-g","-O0");else args.push("-O2");
      if(Array.isArray(build.flags))args.push(...build.flags.map(String));
      if(build.linkerScript)args.push("-Wl,-T,"+projectPath(root,build.linkerScript));
      for(const src of sources){const full=projectPath(root,src);if(!(await fs.stat(full).catch(()=>null))?.isFile())throw new Error("C source not found: "+src);args.push(full)}
      args.push("-o",output);
      await execute(compiler,args);
    }else{
      throw new Error("Unknown build type: "+type+". Supported types: nasm-flat and c-kernel.");
    }
    const stat=await fs.stat(output);
    return {success:true,profile,type,output:outRel,size:stat.size,log:log.join("\n")+"\n\nBuild completed successfully."};
  }catch(e){
    return {success:false,profile,type,output:outRel,log:(e.message||String(e)),error:e.message||String(e)};
  }
}
module.exports={getToolchainStatus,buildProject,toolRoot};
