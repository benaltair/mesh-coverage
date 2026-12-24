import {useCallback,useEffect,useRef,useState} from 'react'

import {appleTouch,enterFullscreen,leaveFullscreen,fullscreenElement,standalone} from './fullscreen'

export function usePresentation(panelOpen:boolean){
  const [full,setFull]=useState(false)
  const [hidden,setHidden]=useState(false)
  const [hint,setHint]=useState('')
  const ignorePick=useRef(0)
  const toggle=useCallback(()=>{
    if(full){
      setFull(false);setHidden(false)
      setHint('');leaveFullscreen()
    }else{
      setFull(true);setHidden(false)
      if(standalone())return
      const target=document.querySelector<HTMLElement>('main.app')??document.documentElement
      void enterFullscreen(target)
    }
  },[full])
  useEffect(()=>{
    if(!full||standalone()||fullscreenElement())return
    // Some WebKit versions accept the call without ever entering fullscreen.
    const timer=setTimeout(()=>{
      if(!fullscreenElement())setHint(appleTouch()?
        'For a full screen in Safari, tap Share → Add to Home Screen and turn on Open as Web App.':
        'Browser fullscreen is unavailable. Presentation mode will hide the controls.')
    },620)
    return ()=>clearTimeout(timer)
  },[full])
  useEffect(()=>{
    function change(){
      setFull(!!fullscreenElement());setHint('')
      setHidden(false)
    }
    document.addEventListener('fullscreenchange',change)
    document.addEventListener('webkitfullscreenchange',change)
    return ()=>{
      document.removeEventListener('fullscreenchange',change)
      document.removeEventListener('webkitfullscreenchange',change)
    }
  },[])
  useEffect(()=>{
    if(!full||panelOpen){setHidden(false);return}
    let timer=0,asleep=false,pressed=false
    const initialTip=appleTouch()&&!standalone()&&!fullscreenElement()
    const hide=()=>{
      if(pressed)return
      asleep=true
      setHint('');setHidden(true)
    }
    const wake=(e?:Event)=>{
      if(e?.type==='pointerdown'){
        if(asleep)ignorePick.current=performance.now()+540
        pressed=true
      }
      if(e?.type==='pointerup'||e?.type==='pointercancel')pressed=false
      if(asleep){asleep=false;setHidden(false)}
      clearTimeout(timer)
      timer=window.setTimeout(hide,initialTip&&!e?6900:3300)
    }
    const listen=['pointermove','pointerdown','pointerup','pointercancel','wheel','keydown','focusin']
    for(const name of listen)window.addEventListener(name,wake,{capture:true,passive:true})
    wake()
    return ()=>{
      clearTimeout(timer)
      for(const name of listen)window.removeEventListener(name,wake,true)
    }
  },[full,panelOpen])
  return {full,hidden,toggle,ignorePick,hint:full?hint:''}
}
