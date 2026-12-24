// Keep one checked copy stable between verification and upload. Desktop
// sync providers may change files inside a project's generated output.
import {execFileSync} from 'node:child_process'
import {cpSync,existsSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {parseArgs} from 'node:util'
import assert from 'node:assert/strict'

const {values:{publish,message}}=parseArgs({options:{
  publish:{type:'boolean',default:false},message:{type:'string'}
}})
const stage=mkdtempSync(join(tmpdir(),'mesh-coverage-'))
const output='.cloudflare/output/v1'
const worker='workers/default/'
const options={recursive:true,force:false,errorOnExist:true}
try{
  // The build produces the script, client entry, bundled assets and
  // deployment configuration. Static map data comes straight from public/.
  const root=join(stage,output)
  const files=['config.json',...['worker.config.json','bundle/index.js',
    'assets/index.html','assets/assets'].map(name=>worker+name)]
  for(const path of files)cpSync(join(output,path),join(root,path),options)
  for(const name of ['index.html','assets'])assert.ok(!existsSync('public/'+name),'Reserved bundle path: '+name)
  cpSync('public',join(root,worker,'assets'),options)
  execFileSync(process.execPath,['scripts/check-release.mjs',root],{stdio:'inherit'})
  if(publish){
    const args=[resolve('node_modules/cf/bin/cf'),'deploy','--prebuilt']
    if(message)args.push('--message',message)
    execFileSync(process.execPath,args,{cwd:stage,stdio:'inherit'})
  }
}finally{
  rmSync(stage,{recursive:true,force:true})
}
