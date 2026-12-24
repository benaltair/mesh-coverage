import {readFileSync as read, readdirSync, lstatSync, existsSync} from 'node:fs'
import assert from 'node:assert/strict'
const target=JSON.parse(read('private/cloudflare.json','utf8'))
assert.match(target.accountId,/^[a-f0-9]{32}$/)
assert.match(target.kvId,/^[a-f0-9]{32}$/)
const build=process.argv[2]??'.cloudflare/output/v1'
const root=build+'/workers/default/'
const deploy=JSON.parse(read(root+'worker.config.json','utf8'))
assert.equal(deploy.name,'cowichan-mesh-coverage')
assert.deepEqual(deploy.exports,{DirectoryRefresh:{type:'durable-object',storage:'sqlite'}})
assert.deepEqual(deploy.triggers,[{type:'fetch',pattern:'mesh.cowichan.org/coverage*',zone:'cowichan.org'},{type:'scheduled',schedule:'*/15 * * * *'}])
assert.equal(deploy.assets.basePath,'/coverage')
assert.equal(deploy.workersDev,false)
assert.equal(deploy.previewUrls,false)
assert.equal(deploy.env.CACHE.id,target.kvId)
assert.equal(deploy.env.HEIGHTS.id,target.heightDb)
assert.equal(deploy.env.TURNSTILE_SECRET.type,'secret')
assert.equal(deploy.env.TURNSTILE_HOSTNAMES.value,'mesh.cowichan.org')
assert.equal(deploy.env.TURNSTILE_SITEKEY.value,target.sitekey)
assert.equal(deploy.env.MESHMAPPER_KEY,undefined)
assert.equal(JSON.parse(read(build+'/config.json','utf8')).settings.accountId,target.accountId)
const code=read(root+'bundle/index.js','utf8')
assert.ok(!code.includes('1x000000')&&!code.includes('CREATE TABLE'),'Unexpected development-only code')
assert.ok(code.includes('antenna_height')&&code.includes('turnstile/v0/siteverify'))
const output=root+'assets/'
const rules=read(output+'.assetsignore','utf8')
assert.equal(rules,read('public/.assetsignore','utf8'))
assert.deepEqual(rules.split('\n').filter(s=>s&&!s.startsWith('#')),[
  '/terrain/v1/**/* [0-9]*.webp','/terrain/v1/**/* [0-9]*.bin'
])
const catalog=JSON.parse(read('src/model/catalog.json','utf8'))
let files=0,bytes=0
const assets=new Set()
for(const key of readdirSync(output,{recursive:true})){
  const item=lstatSync(output+key)
  assert.ok(!item.isSymbolicLink(),key)
  if(!item.isFile()||key==='.assetsignore')continue
  // Only tolerate a numbered output copy when the deployment excludes
  // it and the matching, canonical source and output files both exist.
  const copy=/^(terrain\/v1\/\d+\/\d+-\d+(?:\.shade)?) \d+(\.(?:webp|bin))$/.exec(key)
  if(copy){
    const source=copy[1]+copy[2]
    assert.ok(!existsSync('public/'+key)&&existsSync('public/'+source),key)
    assert.equal(lstatSync(output+source).size,item.size,key)
    continue
  }
  files++;bytes+=item.size
  assert.ok(item.size<25*1024*1024,key)
  assert.ok(/^(?:audio\/(?:electric|rosewood|retrospect)\.wav|assets\/(?:links|settlements)-[\w-]+\.bin|_headers|icon-(?:180|192|512)\.png|manifest\.webmanifest|index\.html|radio\.svg|places\.json|assets\/(?:radio|predict\.worker|profile\.worker|links\.worker|index|maplibre|rolldown-runtime)-[\w-]+\.(?:js|css|wasm)|obstacles\/v1\/(?:[789]|10)\/\d+-\d+\.bin|terrain\/v1\/(?:[4-9]|1[01])\/\d+-\d+(?:\.shade)?\.(?:webp|bin)|paths\/[a-f0-9]+\/(?:[789]|10)\/\d+-\d+\.bin)$/.test(key),'Unexpected public file '+key)
  if(key.startsWith('assets/settlements-')&&key.endsWith('.bin'))assert.ok(read(output+key).equals(read('src/model/settlements.bin')))
  if(key.startsWith('assets/links-')&&key.endsWith('.bin'))assert.ok(read(output+key).equals(read('src/model/links.bin')))
  if(key.endsWith('.wasm'))assert.ok(read(output+key).equals(read('src/model/radio.wasm')))
  if(key.startsWith('paths/'))assert.ok(key.startsWith('paths/'+catalog.id+'/'))
  if(/\.(?:html|js|json|css)$/.test(key)){
    assert.doesNotMatch(read(output+key,'utf8'),/verify-height|Check verification without editing|Cowichan measurements\.json|\.work\/(updated|nodes)\.json|codex-resource-edit|\/Users\/ben\/|\.har\b|node_access_token|oauth_token/)
  }
  assets.add(key)
}
for(const [z,level] of Object.entries(catalog.levels))for(const page of level.pages){
  const key='paths/'+catalog.id+'/'+z+'/'+(page>>>16)+'-'+(page&65535)+'.bin'
  assert.ok(assets.has(key),key)
}
for(let z=4;z<=11;z++){
  const ratio=2**(z-10)
  for(let x=z===11?310:Math.floor(146*ratio);x<(z===11?331:168*ratio);x++){
    for(let y=z===11?695:Math.floor(340*ratio);y<(z===11?711:360*ratio);y++){
      if(z>=7&&z<=10)assert.ok(assets.has('obstacles/v1/'+z+'/'+x+'-'+y+'.bin'))
      for(const suffix of z===11||z<7?['webp','shade.webp']:['bin','webp','shade.webp']){
        const key='terrain/v1/'+z+'/'+x+'-'+y+'.'+suffix
        assert.ok(assets.has(key),key)
      }
    }
  }
}
assert.match(read(output+'index.html','utf8'),/<title>Predicted mesh coverage<\/title>/)
const home=read(output+'index.html','utf8')
for(const [,key] of home.matchAll(/(?:href|src)="\/coverage\/([^"]+)"/g))assert.ok(assets.has(key),key)
for(const name of ['radio.svg','manifest.webmanifest','icon-180.png']){
  assert.ok(home.includes('href="/coverage/'+name+'"')&&assets.has(name),'Check the '+name+' path')
}
assert.ok(!home.includes('/coverage/coverage/'))
assert.ok(assets.has('_headers'))
assert.ok([...assets].some(key=>/^assets\/settlements-[\w-]+\.bin$/.test(key)))
assert.ok([...assets].some(key=>/^assets\/links-[\w-]+\.bin$/.test(key)))
for(const voice of ['rosewood','electric','retrospect'])assert.ok(assets.has('audio/'+voice+'.wav'))
console.log('Verified coverage-only build, private import excluded.',{files,bytes})
