import {renderBursts} from './render-audio.ts'
const out=document.querySelector('main')!
try {
  const results=await renderBursts(async name=>{
    out.textContent='Checking '+name+'…'
    return (await fetch('/coverage/audio/'+name+'.wav')).arrayBuffer()
  })
  out.textContent=JSON.stringify(results)
  out.dataset.ready=results.every(row=>row.pass)?'passed':'failed'
} catch(e){out.textContent=String(e);out.dataset.ready='failed'}
